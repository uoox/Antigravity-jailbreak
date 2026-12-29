import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openAsar, readEntry } from '../src/host/asar/read.mjs'
import { buildAsar } from './_helpers.mjs'
import { WB_MARK, hasWorkbench, syncWorkbenchText, workbenchJs } from '../src/layers/workbench.mjs'
import { OWN_MARKER_DEFAULT } from '../src/host/profile.mjs'
import * as ide from '../src/layers/ide.mjs'

test('workbenchJs syntax is valid and contains JJJ horizontal line turn navigator + composer pill', () => {
  const js = workbenchJs({ port: 50100 })
  assert.ok(js.includes('conversation-navigator-turn'))
  assert.ok(js.includes('agarmor-composer-pill'))
  assert.ok(js.includes('model-selector-trigger'))
  assert.ok(js.includes('http://127.0.0.1:50100/__agarmor_api'))
  new Function(js)
})

test('ide layer composes workbench.enabled=true cleanly while keeping badge.enabled=false', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-wb-ide-'))
  try {
    const host = join(dir, 'host')
    mkdirSync(join(host, 'resources', 'app.asar.unpacked', 'bin'), { recursive: true })
    writeFileSync(join(host, 'resources', 'app.asar.unpacked', 'bin', 'helper'), 'x')
    const asarPath = join(host, 'resources', 'app.asar')
    const defaultsJs =
      "exports.LS_API_SERVER_URL = 'https://generativelanguage.googleapis.com';\n" +
      "exports.LS_CLOUD_CODE_ENDPOINT = 'https://daily-cloudcode-pa.googleapis.com';\n" +
      "function baseLsArgs() { return ['--api_server_url', exports.LS_API_SERVER_URL, '--cloud_code_endpoint', exports.LS_CLOUD_CODE_ENDPOINT] }\n"
    const mainJs = 'console.log("electron-main")\n'
    writeFileSync(asarPath, buildAsar({
      packed: {
        '/package.json': Buffer.from(JSON.stringify({ name: 'antigravity', version: '2.42.0', main: './dist/main.js' })),
        '/dist/lsDefaults.js': Buffer.from(defaultsJs),
        '/dist/main.js': Buffer.from(mainJs),
      },
      unpacked: [{ path: '/bin/helper', body: Buffer.from('x') }],
    }))

    const cfg = {
      hostRoot: host,
      asarPath,
      asarOrigPath: asarPath + '.armor-orig',
      divert: { port: 50100 },
      badge: { enabled: false },
      workbench: { enabled: true },
      watermark: { enabled: false },
    }

    const st0 = ide.status(cfg, null)
    assert.ok(st0.notes.includes('workbench-missing'))

    const r = ide.install(cfg, { apply: true })
    assert.equal(r.changed, true)

    const st1 = ide.status(cfg, null)
    assert.equal(st1.pending, 0, 'ide should be aligned: ' + JSON.stringify(st1.notes))
    const packedMain = readEntry(openAsar(asarPath), '/dist/main.js').toString('utf8')
    assert.ok(packedMain.includes(WB_MARK))
    assert.equal(hasWorkbench(packedMain, { port: 50100 }), true)
    assert.ok(!packedMain.includes('agarmor-badge'), 'floating green ad badge stays absent when badge.enabled=false')

    const off = syncWorkbenchText(packedMain, { enabled: false, port: 50100 })
    assert.equal(off.changed, true)
    assert.ok(!off.text.includes(WB_MARK))

    // Native envroute mode: ide.rewriteEndpoints=false reverts lsDefaults.js to factory Google URLs while keeping workbench UI
    const cfgNativeRoute = { ...cfg, ide: { rewriteEndpoints: false } }
    const stBeforeNative = ide.status(cfgNativeRoute, null)
    assert.ok(stBeforeNative.notes.includes('endpoints-rewritten'))
    const rNative = ide.install(cfgNativeRoute, { apply: true })
    assert.equal(rNative.changed, true)
    const stAfterNative = ide.status(cfgNativeRoute, null)
    assert.equal(stAfterNative.pending, 0, 'native route ide should align: ' + JSON.stringify(stAfterNative.notes))
    assert.equal(stAfterNative.local, false, 'lsDefaults.js stays stock Google URLs')
    const nativeDefaults = readEntry(openAsar(asarPath), '/dist/lsDefaults.js').toString('utf8')
    assert.ok(nativeDefaults.includes('https://daily-cloudcode-pa.googleapis.com'))
    assert.ok(!nativeDefaults.includes('127.0.0.1:'))
    const nativeMain = readEntry(openAsar(asarPath), '/dist/main.js').toString('utf8')
    assert.ok(nativeMain.includes('process.env.CLOUD_CODE_URL'))
    assert.equal(hasWorkbench(nativeMain, { port: 50100 }), true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('binary.enabled=false detects patched binary and restores unpatched stock cleanly', async () => {
  const binary = await import('../src/layers/binary.mjs')
  const { saveOriginal } = await import('../src/state/backups.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-bin-stock-'))
  const prevBak = process.env.AGARMOR_BACKUP_DIR
  process.env.AGARMOR_BACKUP_DIR = join(dir, 'backups')
  try {
    const binPath = join(dir, 'language_server')
    const stockBuf = Buffer.from('stock-google-language-server-binary-v1')
    saveOriginal({}, binPath, stockBuf, { why: 'pre-binary' })
    writeFileSync(binPath, Buffer.from(`patched-${OWN_MARKER_DEFAULT}-language-server-binary`))

    const cfg = { binaryPath: binPath, stateDir: join(dir, 'state'), binary: { enabled: false } }
    const st0 = binary.status(cfg, null)
    assert.equal(st0.pending, 1)
    assert.deepEqual(st0.notes, ['should-unpatch'])

    const r = binary.install(cfg, { apply: true })
    assert.equal(r.changed, true)
    assert.equal(r.unpatched, true)

    const st1 = binary.status(cfg, null)
    assert.equal(st1.pending, 0)
    assert.equal(st1.stock, true)
  } finally {
    if (prevBak === undefined) delete process.env.AGARMOR_BACKUP_DIR
    else process.env.AGARMOR_BACKUP_DIR = prevBak
    rmSync(dir, { recursive: true, force: true })
  }
})
