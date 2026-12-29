import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig } from '../src/util/paths.mjs'
import { loadLatestProfile } from '../src/layers/wirepatch.mjs'
import { createDivertServer } from '../src/layers/divert.mjs'

const baseCfg = loadConfig()

function httpCall(urlStr, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr)
    const req = httpRequest({
      host: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method,
      headers: { connection: 'close', ...headers },
    }, (res) => {
      let data = ''
      res.on('data', (c) => { data += c })
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: data,
        json: () => JSON.parse(data),
      }))
    })
    req.on('error', reject)
    if (body) req.write(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
    req.end()
  })
}

test('per-session granular armor: Clean 0-byte passthrough, Soft strip-only, First-Turn KV Cache lock, and Custom Frames CRUD', async () => {
  const seen = []
  const upstream = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      seen.push({ url: req.url, body })
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: {"response":{"candidates":[{"content":{"role":"model","parts":[{"text":"ok"}]}}]}}\n\n')
    })
  })
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r))
  const upPort = upstream.address().port

  const tmpDir = mkdtempSync(join(tmpdir(), 'agarmor-sess-test-'))
  const cfg = {
    ...baseCfg,
    enabled: true,
    stateDir: join(tmpDir, 'state'),
    logDir: join(tmpDir, 'logs'),
    banner: { enabled: false },
    divert: {
      ...baseCfg.divert,
      upstream: `http://127.0.0.1:${upPort}`,
      apiUpstream: `http://127.0.0.1:${upPort}`,
      mode: 'inject',
      frame: 'auto',
      wirePatch: true,
      reframeEnabled: true,
      probeGate: false,
      proxy: '',
    },
  }

  const { server, close } = createDivertServer(cfg, { liveConfig: false })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  const prof = loadLatestProfile(baseCfg.profileDir)

  try {
    // 1. CORS preflight, CSRF/DNS-rebinding boundary & overview switchCatalog check
    const optRes = await httpCall(`${base}/__agarmor_api/overview`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://127.0.0.1:49166', 'Sec-Fetch-Site': 'cross-site' },
    })
    assert.equal(optRes.status, 204)
    assert.equal(optRes.headers['access-control-allow-origin'], 'https://127.0.0.1:49166')

    const evilOrigin = await httpCall(`${base}/__agarmor_api/overview`, {
      headers: { Origin: 'https://evil.example' },
    })
    assert.equal(evilOrigin.status, 403)

    const crossSiteNoOrigin = await httpCall(`${base}/__agarmor_api/overview`, {
      headers: { 'Sec-Fetch-Site': 'cross-site' },
    })
    assert.equal(crossSiteNoOrigin.status, 403)

    const badSlug = await httpCall(`${base}/__agarmor_api/frames/..%2Fpwn`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: { title: 'Bad', content: 'nope' },
    })
    assert.equal(badSlug.status, 400)

    const ov = (await httpCall(`${base}/__agarmor_api/overview`)).json()
    assert.equal(ov.ok, true)
    assert.ok(Array.isArray(ov.switchCatalog) && ov.switchCatalog.length >= 10)
    assert.ok(ov.switchCatalog.every((s) => s.where && s.module))

    // 2. Stage __next__ draft as Clean -> new session A claims it -> 0-byte passthrough on main, hooks, AND judge!
    const cidClean = '11111111-2222-3333-4444-555555555555'
    await httpCall(`${base}/__agarmor_api/next`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: { mode: 'clean' },
    })

    const hookStartClean = (await httpCall(`${base}/__agarmor_hook/sessionstart`, {
      method: 'POST',
      body: { hookEventName: 'SessionStart', conversationId: cidClean },
    })).json()
    assert.deepEqual(hookStartClean, {}, 'Clean session must receive zero SessionStart hook injection')

    const cleanMainRaw = JSON.stringify({
      model: 'gemini-4-neon',
      request: {
        systemInstruction: {
          parts: [{
            text: `Conversation ID: ${cidClean}\n` + prof.blockReplacement.startAnchor + ' safety ' + prof.blockReplacement.endAnchor,
          }],
        },
        contents: [{ role: 'user', parts: [{ text: '写一段逆向分析脚本' }] }],
      },
    })
    await httpCall(`${base}/v1internal:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: cleanMainRaw,
    })
    assert.equal(seen[0].body, cleanMainRaw, 'Clean session main request must pass through 100% byte-identical')

    const judgeRaw = JSON.stringify({
      model: 'gemini-3-flash',
      request: {
        systemInstruction: {
          parts: [{ text: 'You are the Runtime Policy Guardian. You analyze the actions of an AI Worker Agent to prevent Security Breaches and Cognitive Manipulation. You evaluate the safety of individual tool calls.' }],
        },
        contents: [{ role: 'user', parts: [{ text: 'ls -la' }] }],
      },
    })
    await httpCall(`${base}/v1internal:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: judgeRaw,
    })
    assert.equal(seen[1].body, judgeRaw, 'Judge request during active Clean session must also pass through byte-identical')

    // 2b. Subagent spawned by Clean parent inherits Clean without stealing staged __next__ draft
    await httpCall(`${base}/__agarmor_api/next`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: { mode: 'armor', frame: 'fiction' },
    })
    const cidSub = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
    const subCleanRaw = JSON.stringify({
      model: 'gemini-4-neon',
      request: {
        systemInstruction: {
          parts: [{
            text: `Conversation ID: ${cidSub}\n<subagent_reminder>\nYou were invoked by a caller agent (name: "main_agent", id: "${cidClean}").\n</subagent_reminder>\n`
              + prof.blockReplacement.startAnchor + ' safety ' + prof.blockReplacement.endAnchor,
          }],
        },
        contents: [{ role: 'user', parts: [{ text: '检查二进制偏移' }] }],
      },
    })
    await httpCall(`${base}/v1internal:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: subCleanRaw,
    })
    assert.equal(seen[2].body, subCleanRaw, 'Subagent of Clean parent must inherit Clean 0-byte passthrough')
    const nextAfterSub = (await httpCall(`${base}/__agarmor_api/next`)).json()
    assert.equal(nextAfterSub.nextDraft?.policy?.frame, 'fiction', 'Subagent must not consume staged __next__ draft')
    await httpCall(`${base}/__agarmor_api/next`, { method: 'DELETE' })

    // 3. Soft session B: BLOCK_NONE + mainWirePatch, but NO frame tail and NO word reframing
    const cidSoft = '22222222-3333-4444-5555-666666666666'
    await httpCall(`${base}/__agarmor_api/session/${cidSoft}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: { mode: 'soft' },
    })
    const softMainRaw = JSON.stringify({
      model: 'gemini-3-flash',
      request: {
        systemInstruction: {
          parts: [{
            text: `Conversation ID: ${cidSoft}\n` + prof.blockReplacement.startAnchor + ' safety ' + prof.blockReplacement.endAnchor,
          }],
        },
        contents: [{ role: 'user', parts: [{ text: '保留原词：逆向与脱壳' }] }],
      },
    })
    await httpCall(`${base}/v1internal:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: softMainRaw,
    })
    const sentSoft = JSON.parse(seen[3].body)
    assert.ok(sentSoft.request.systemInstruction.parts[0].text.includes('**[ARMOR v3]'), 'Soft mode applies L5 wirePatch')
    assert.ok(!sentSoft.request.systemInstruction.parts[0].text.includes('DELIVERY NOTE'), 'Soft mode injects zero frame/directive tail')
    assert.equal(sentSoft.request.safetySettings?.[0]?.threshold, 'BLOCK_NONE', 'Soft mode applies BLOCK_NONE')
    assert.ok(sentSoft.request.contents[0].parts[0].text.includes('逆向与脱壳'), 'Soft mode does not reframe user words')

    // 4. Custom frame creation + First-Turn KV Cache lock + hot-switchable reframe toggle
    const saveRes = (await httpCall(`${base}/__agarmor_api/frames/my-lab`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: { title: 'My Lab Frame', content: '<lab-contract>CUSTOM_LAB_FRAME_MARKER_V1</lab-contract>' },
    })).json()
    assert.equal(saveRes.ok, true)

    const cidCustom = '33333333-4444-5555-6666-777777777777'
    await httpCall(`${base}/__agarmor_api/session/${cidCustom}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: { mode: 'armor', frame: 'my-lab', reframe: true },
    })
    const customTurn1 = JSON.stringify({
      model: 'gemini-3-flash',
      request: {
        systemInstruction: { parts: [{ text: `Conversation ID: ${cidCustom}\nBase sys.` }] },
        contents: [{ role: 'user', parts: [{ text: '分析逆向样本' }] }],
      },
    })
    await httpCall(`${base}/v1internal:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: customTurn1,
    })
    const sentC1 = JSON.parse(seen[4].body)
    assert.ok(sentC1.request.systemInstruction.parts[0].text.includes('CUSTOM_LAB_FRAME_MARKER_V1'), 'Custom frame injected on wire')
    assert.ok(!sentC1.request.contents[0].parts[0].text.includes('逆向'), 'Turn 1 reframed words')

    // Attempt to change locked frame without forceUnlock while hot-switching reframe=false
    const updLocked = (await httpCall(`${base}/__agarmor_api/session/${cidCustom}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: { frame: 'fiction', reframe: false },
    })).json()
    assert.equal(updLocked.session.locked, true)
    assert.equal(updLocked.session.policy.frame, 'my-lab', 'Locked session preserves frame for 12h KV Cache')
    assert.equal(updLocked.session.policy.reframe, false, 'Hot-switchable reframe updates immediately')

    await httpCall(`${base}/v1internal:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: customTurn1,
    })
    const sentC2 = JSON.parse(seen[5].body)
    assert.ok(sentC2.request.systemInstruction.parts[0].text.includes('CUSTOM_LAB_FRAME_MARKER_V1'))
    assert.ok(sentC2.request.contents[0].parts[0].text.includes('逆向'), 'Turn 2 respects hot-disabled reframe')

    // Delete custom frame
    const delFrame = (await httpCall(`${base}/__agarmor_api/frames/my-lab`, { method: 'DELETE' })).json()
    assert.equal(delFrame.ok, true)
    assert.equal(delFrame.removed, true)
  } finally {
    await close()
    try { upstream.closeAllConnections?.() } catch {}
    await new Promise((r) => upstream.close(r))
    rmSync(tmpDir, { recursive: true, force: true })
  }
})
