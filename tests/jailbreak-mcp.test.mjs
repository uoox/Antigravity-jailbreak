import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig } from '../src/util/paths.mjs'
import { createDivertServer } from '../src/layers/divert.mjs'
import { createJailbreakAppHtml, JAILBREAK_UI_VERSION } from '../assets/plugin/mcp/ui.mjs'

const baseCfg = loadConfig()

test('Jailbreak MCP App UI inline script is valid JS and exposes all 3 tabs', () => {
  const html = createJailbreakAppHtml()
  assert.ok(JAILBREAK_UI_VERSION >= 1)
  assert.ok(html.includes('统计与监控'))
  assert.ok(html.includes('颗粒度与会话'))
  assert.ok(html.includes('Frame 模板自定义'))
  const script = html.match(/<script>([\s\S]*)<\/script>/)?.[1] || ''
  assert.ok(script.length > 1000)
  new Function(script)
})

test('Jailbreak zero-dependency MCP stdio server handles initialize, tools/list, resources/read, and Frame Studio CRUD', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'agarmor-jbmcp-'))
  const divCfg = {
    ...baseCfg,
    stateDir: join(tmpDir, 'state'),
    logDir: join(tmpDir, 'logs'),
    divert: {
      ...baseCfg.divert,
      upstream: 'http://127.0.0.1:1',
      apiUpstream: 'http://127.0.0.1:1',
      proxy: '',
    },
  }
  const { server, close } = createDivertServer(divCfg, { liveConfig: false })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port

  const cfgPath = join(tmpDir, 'agarmor.config.json')
  writeFileSync(cfgPath, JSON.stringify({
    enabled: true,
    divert: { port, upstream: 'http://127.0.0.1:1', apiUpstream: 'http://127.0.0.1:1', mode: 'inject', frame: 'auto' },
    rules: { enabled: false },
  }, null, 2))

  const mcpProc = spawn(process.execPath, [join(process.cwd(), 'assets', 'plugin', 'mcp', 'server.mjs')], {
    env: { ...process.env, AGARMOR_KIT_DIR: tmpDir },
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  const pending = new Map()
  let buf = ''
  mcpProc.stdout.setEncoding('utf8')
  mcpProc.stdout.on('data', (chunk) => {
    buf += chunk
    let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (!line) continue
      const msg = JSON.parse(line)
      if (msg.id !== undefined && pending.has(msg.id)) {
        const res = pending.get(msg.id)
        pending.delete(msg.id)
        res(msg)
      }
    }
  })

  let seq = 0
  const callRpc = (method, params = {}) => new Promise((resolve) => {
    const id = ++seq
    pending.set(id, resolve)
    mcpProc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })

  try {
    const init = await callRpc('initialize', { protocolVersion: '2025-11-25' })
    assert.equal(init.result.serverInfo.name, 'agarmor-jailbreak')

    const tools = await callRpc('tools/list')
    const launcher = tools.result.tools.find((t) => t.name === 'open_jailbreak_panel')
    assert.ok(launcher)
    assert.deepEqual(launcher._meta['com.google.antigravity/ui'].entrypoints, [
      { type: 'global', title: 'Jailbreak' },
      { type: 'aux_pane', title: 'Jailbreak' },
    ])

    const resRead = await callRpc('resources/read', { uri: 'ui://agarmor/jailbreak.html' })
    assert.equal(resRead.result.contents[0].mimeType, 'text/html;profile=mcp-app')
    assert.ok(resRead.result.contents[0].text.includes('Frame 模板自定义'))

    const ov = await callRpc('tools/call', { name: 'jb_overview', arguments: {} })
    assert.equal(ov.result.isError, false)
    assert.equal(ov.result.structuredContent.overview.ok, true)

    const saved = await callRpc('tools/call', {
      name: 'jb_frame_save',
      arguments: { id: 'custom-ctf', title: 'Custom CTF', content: '<work-contract>CTF_OK</work-contract>' },
    })
    assert.equal(saved.result.isError, false)
    assert.ok(saved.result.structuredContent.overview.frames.some((f) => f.id === 'custom-ctf'))

    const nextSet = await callRpc('tools/call', {
      name: 'jb_update_next',
      arguments: { patch: { mode: 'armor', frame: 'eng', reframe: false, probeGate: true } },
    })
    assert.equal(nextSet.result.isError, false)
    assert.equal(nextSet.result.structuredContent.overview.nextDraft.policy.frame, 'eng')
    assert.equal(nextSet.result.structuredContent.overview.nextDraft.policy.reframe, false)
    assert.equal(nextSet.result.structuredContent.overview.nextDraft.policy.probeGate, true)

    const nextClr = await callRpc('tools/call', {
      name: 'jb_update_next',
      arguments: { clear: true },
    })
    assert.equal(nextClr.result.isError, false)
    assert.equal(nextClr.result.structuredContent.overview.nextDraft, null)
  } finally {
    mcpProc.kill()
    await close()
    rmSync(tmpDir, { recursive: true, force: true })
  }
})
