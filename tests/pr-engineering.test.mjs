import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { createDivertServer, maybeGzipRequest, forwardRpc } from '../src/layers/divert.mjs'
import { parseProxyUrl, describeEgress, redactProxyUrl, resolveEgress, detectUnsupportedProxy, isProxyConnectError } from '../src/layers/egress.mjs'
import { probeAlive } from '../src/probe/alive.mjs'
import { extractHookScript, diagnosePort } from '../src/cli/doctor.mjs'
import { removeAutostart } from '../src/cli/uninstall.mjs'
import { createHudServer } from '../src/hud/server.mjs'

function cfgFor(upstream, dir) {
  const logDir = join(dir, 'logs')
  const stateDir = join(dir, 'state')
  const geminiHome = join(dir, 'gemini')
  mkdirSync(logDir, { recursive: true })
  mkdirSync(stateDir, { recursive: true })
  mkdirSync(join(geminiHome, 'config'), { recursive: true })
  return {
    logDir, stateDir, geminiHome,
    assetsDir: join(process.cwd(), 'assets'),
    divert: {
      port: 0, upstream, apiUpstream: upstream,
      mode: 'inject', frame: 'home', probeGate: false,
      gzipRequest: true, gzipResponse: true,
      banner: false, maxAttempts: 1, attemptTimeoutMs: 5000, proxy: 'direct',
    },
    banner: { enabled: false },
  }
}

test('PR #76 maybeGzipRequest：远端大 JSON 压缩、清除混合大小写 Content-Length，本地 IPv4/IPv6 loopback 与无 Content-Type 跳过', () => {
  const big = Buffer.from(JSON.stringify({
    contents: Array.from({ length: 40 }, (_, i) => ({ role: 'user', parts: [{ text: `turn ${i} ` + 'abcdefghij'.repeat(20) }] })),
  }))
  const logs = []
  const remote = maybeGzipRequest(
    'https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent',
    { 'Content-Type': 'application/json', 'Content-Length': String(big.length) },
    big,
    { divert: { gzipRequest: true } },
    (s) => logs.push(s),
  )
  assert.equal(remote.headers['content-encoding'], 'gzip')
  assert.equal(remote.headers['Content-Length'], undefined)
  assert.ok(remote.body.length < big.length)
  assert.deepEqual(gunzipSync(remote.body), big)
  assert.ok(logs.some((s) => s.startsWith('GZIP-UP ')))

  for (const localUrl of [
    'http://127.0.0.1:9999/v1internal:streamGenerateContent',
    'http://[::1]:9999/v1internal:streamGenerateContent',
    'http://localhost:9999/v1internal:streamGenerateContent',
  ]) {
    const local = maybeGzipRequest(localUrl, { 'content-type': 'application/json' }, big, { divert: { gzipRequest: true } })
    assert.equal(local.headers['content-encoding'], undefined)
    assert.equal(local.body, big)
  }

  const noCt = maybeGzipRequest('https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent', {}, big, { divert: { gzipRequest: true } })
  assert.equal(noCt.headers['content-encoding'], undefined)

  const disabled = maybeGzipRequest('https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent', { 'content-type': 'application/json' }, big, { divert: { gzipRequest: false } })
  assert.equal(disabled.headers['content-encoding'], undefined)
})

test('PR #76 + #59 inject 纯流式直通：gzip 响应同时保持 0ms 透传与旁路解压遥测、403 Prohibited 触发熔断计数', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-pr76-'))
  let seenAccept = ''
  const ssePayload = 'data: {"response":{"candidates":[{"content":{"parts":[{"text":"hello"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":120,"thoughtsTokenCount":30,"candidatesTokenCount":15,"cachedContentTokenCount":80}}}\n\n'
  const gzPayload = gzipSync(Buffer.from(ssePayload, 'utf8'))
  const gzForbidden = gzipSync(Buffer.from(JSON.stringify({ error: { message: 'Prohibited Use detected' } }), 'utf8'))

  const up = createServer((req, res) => {
    seenAccept = String(req.headers['accept-encoding'] || '')
    req.resume()
    req.on('end', () => {
      if (req.url.includes('err=403')) {
        res.writeHead(403, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
        res.end(gzForbidden)
      } else if (req.url.includes('gzip=1')) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'content-encoding': 'gzip' })
        res.end(gzPayload)
      } else {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(ssePayload)
      }
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  let d = null
  try {
    const cfg = cfgFor(`http://127.0.0.1:${up.address().port}`, dir)
    d = createDivertServer(cfg, { mode: 'inject' })
    await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
    const port = d.server.address().port

    // 1) gzip 压缩的 200 SSE：客户端完整收到，旁路解压器仍精确提取 finishReason 与 token
    const r1 = await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent?gzip=1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip' },
      body: JSON.stringify({ request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }], tools: [{}] } }),
    })
    assert.equal(r1.status, 200)
    assert.match(seenAccept, /gzip/)
    assert.equal(await r1.text(), ssePayload)
    await new Promise((r) => setTimeout(r, 30))
    const ev1 = d.shield.snapshot().recentEvents[0]
    assert.equal(ev1.status, 200)
    assert.equal(ev1.finishReason, 'STOP')
    assert.equal(ev1.tokens?.prompt, 120)
    assert.equal(ev1.tokens?.cached, 80)

    // 2) gzip 压缩的 403 Prohibited Use：旁路解压仍命中 shield 严重事件并计入 counters.blocked
    const rErr = await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent?err=403`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip' },
      body: JSON.stringify({ request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }], tools: [{}] } }),
    })
    assert.equal(rErr.status, 403)
    await rErr.text()
    await new Promise((r) => setTimeout(r, 30))
    const snap = d.shield.snapshot()
    assert.equal(snap.recentEvents[0].verdict, 'prohibited')
    assert.equal(snap.counters.blocked, 1)
    assert.equal(snap.windowSevereCount, 1)
  } finally {
    if (d) await d.close()
    up.closeAllConnections?.()
    await new Promise((r) => up.close(r))
    rmSync(dir, { recursive: true, force: true })
  }
})

test('PR #62 inject 流式直通：响应头前断连自动重试一次，客户端无感收 200', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-retry-'))
  let hits = 0
  const up = createServer((req, res) => {
    hits++
    if (hits === 1) {
      req.socket.destroy()
      return
    }
    req.resume()
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: {"candidates":[{"content":{"parts":[{"text":"recovered"}]}}]}\n\n')
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  let d = null
  try {
    const cfg = cfgFor(`http://127.0.0.1:${up.address().port}`, dir)
    d = createDivertServer(cfg, { mode: 'inject' })
    await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
    const port = d.server.address().port
    const res = await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }], tools: [{}] } }),
    })
    assert.equal(res.status, 200)
    assert.match(await res.text(), /recovered/)
    assert.equal(hits, 2)
  } finally {
    if (d) await d.close()
    up.closeAllConnections?.()
    await new Promise((r) => up.close(r))
    rmSync(dir, { recursive: true, force: true })
  }
})

test('PR #59/#62/#63 egress：默认端口(443/80)保留、含@与/密码脱敏、socks5 脱敏提示与真实死代理降级直连', async () => {
  assert.equal(parseProxyUrl('https://alice:s3cr3t@proxy.example.com:443')?.url, 'https://alice:s3cr3t@proxy.example.com:443')
  assert.equal(parseProxyUrl('https://proxy.example.com')?.url, 'https://proxy.example.com:443')
  assert.equal(parseProxyUrl('http://proxy.example.com:80')?.url, 'http://proxy.example.com:80')
  assert.equal(parseProxyUrl('not-a-proxy'), null)

  assert.equal(redactProxyUrl('http://user:p@ss/123@proxy.example.com:7890'), 'http://***@proxy.example.com:7890')
  assert.equal(redactProxyUrl('http://proxy.example.com:7890/users/@alice'), 'http://proxy.example.com:7890/users/@alice')
  assert.equal(describeEgress({ kind: 'http', url: 'https://alice:s3cr3t@proxy.example.com:443', why: 'config' }), 'https://***@proxy.example.com:443(config)')

  const ignored = detectUnsupportedProxy('socks5://alice:s3cr3t@127.0.0.1:7890')
  assert.equal(ignored, 'socks5://***@127.0.0.1:7890')
  assert.ok(!ignored.includes('s3cr3t'))
  const eg = resolveEgress({ divert: { proxy: 'socks5://alice:s3cr3t@127.0.0.1:7890' } }, {}, { run: () => '' })
  assert.equal(eg.kind, 'direct')
  assert.equal(eg.ignoredProxy, 'socks5://***@127.0.0.1:7890')

  assert.equal(isProxyConnectError({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }), true)
  assert.equal(isProxyConnectError(new Error('proxy-connect-timeout')), true)
  assert.equal(isProxyConnectError(new Error('other-err')), false)

  // 真实触发死 system 代理 CONNECT ECONNREFUSED -> EGRESS-FALLBACK-DIRECT -> onEgressFallback 且日志不泄密码
  const tmpSock = createNetServer()
  await new Promise((r) => tmpSock.listen(0, '127.0.0.1', r))
  const deadPort = tmpSock.address().port
  await new Promise((r) => tmpSock.close(r))

  const logs = []
  let fellBack = false
  await assert.rejects(
    forwardRpc(`https://127.0.0.1:${deadPort}/v1internal:loadCodeAssist`, 'POST', {}, Buffer.from('{}'), {
      tries: 2,
      timeoutMs: 1500,
      say: (m) => logs.push(m),
      egress: { kind: 'http', url: `http://alice:s3cr3t@127.0.0.1:${deadPort}`, why: 'system' },
      onEgressFallback: () => { fellBack = true },
    }),
  )
  assert.equal(fellBack, true, '死 system 代理必须触发 EGRESS-FALLBACK-DIRECT 回调')
  assert.ok(logs.some((l) => l.startsWith('EGRESS-FALLBACK-DIRECT proxy=http://***@')), '日志必须记录降级且打码凭据：' + JSON.stringify(logs))
  assert.ok(logs.every((l) => !l.includes('s3cr3t')), '任何日志均不得泄漏明文代理密码')
})

test('PR #62 probeAlive 与 doctor diagnosePort（含 HUD 端口与 extractHookScript 边界）', async () => {
  const sOk = createServer((req, res) => {
    if (req.url === '/__agarmor_alive') { res.writeHead(200); return res.end('ok') }
    res.writeHead(404); res.end('no')
  })
  const sForeign = createServer((_req, res) => { res.writeHead(404); res.end('not found') })
  const hud = createHudServer({ divertPort: 50100 })
  await Promise.all([
    new Promise((r) => sOk.listen(0, '127.0.0.1', r)),
    new Promise((r) => sForeign.listen(0, '127.0.0.1', r)),
    new Promise((r) => hud.server.listen(0, '127.0.0.1', r)),
  ])
  try {
    assert.equal((await probeAlive(sOk.address().port)).ok, true)
    assert.equal((await probeAlive(sForeign.address().port)).ok, false)
    assert.equal((await diagnosePort({}, hud.server.address().port, 'hud')).state, 'own-hud-healthy')
    assert.equal((await diagnosePort({}, sForeign.address().port, 'divert')).state, 'foreign-in-use')
  } finally {
    sOk.closeAllConnections?.(); sForeign.closeAllConnections?.(); hud.server.closeAllConnections?.()
    await Promise.all([
      new Promise((r) => sOk.close(r)),
      new Promise((r) => sForeign.close(r)),
      hud.close(),
    ])
  }

  assert.equal(extractHookScript('node "/Users/a b/hooks/stop.cjs" --flag'), '/Users/a b/hooks/stop.cjs')
  assert.equal(extractHookScript("node '/Users/a b/hooks/stop.cjs' --flag"), '/Users/a b/hooks/stop.cjs')
  assert.equal(extractHookScript('node --no-warnings /tmp/h.cjs --arg=1'), '/tmp/h.cjs')
  assert.equal(extractHookScript('"node.exe" "C:\\hooks\\a.cjs"'), 'C:\\hooks\\a.cjs')
  assert.equal(extractHookScript('node -e "console.log(1)"'), null)
  assert.equal(extractHookScript('node --eval "1+1"'), null)
})

test('PR #63 uninstall removeAutostart：macOS bootout + plist 清理', () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'agarmor-auto-'))
  try {
    const laDir = join(fakeHome, 'Library', 'LaunchAgents')
    mkdirSync(laDir, { recursive: true })
    const plist = join(laDir, 'com.agarmor.divert.plist')
    writeFileSync(plist, '<plist/>')
    const cmds = []
    const res = removeAutostart({}, {
      platform: 'darwin',
      home: fakeHome,
      uid: 501,
      exec: (cmd, args) => cmds.push([cmd, ...args]),
    })
    assert.equal(existsSync(plist), false)
    assert.equal(res.removed.length, 1)
    assert.deepEqual(cmds[0], ['launchctl', 'bootout', 'gui/501/com.agarmor.divert'])
  } finally {
    rmSync(fakeHome, { recursive: true, force: true })
  }
})
