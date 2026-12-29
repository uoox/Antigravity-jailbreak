// agy CLI 层：env 块纯函数测试（不碰真实 HOME / 真实二进制）
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, truncateSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { envBlock, wrapperBlock, ensureFileOAuthToken, oauthTokenPath, replaceBlock, consolidateSplitCli, MIN_CLI_BYTES, CLI_ENV_BEGIN, CLI_ENV_END, WRAPPER_ENV_BEGIN, WRAPPER_ENV_END } from '../src/layers/cli.mjs'
import { saveOriginal, originalKeyFor } from '../src/state/backups.mjs'
import { shapeGate, OWN_MARKER_DEFAULT } from '../src/host/profile.mjs'
import { sha256 } from '../src/util/fs.mjs'

test('envBlock & wrapperBlock：端口进 URL，五项导出齐全（含本地文本 OAuth 强制存储），带起止标记', () => {
  const b = envBlock(51234)
  assert.ok(b.startsWith(CLI_ENV_BEGIN))
  assert.ok(b.endsWith(CLI_ENV_END))
  assert.match(b, /export CLOUD_CODE_URL="http:\/\/127\.0\.0\.1:51234"/)
  assert.match(b, /export GOOGLE_GEMINI_BASE_URL="http:\/\/127\.0\.0\.1:51234"/)
  assert.match(b, /export AGY_CLI_DISABLE_AUTO_UPDATE=1/)
  assert.match(b, /export AGY_CLI_DISABLE_SAFETY_FILTERING=1/)
  assert.match(b, /export AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1/)

  const wb = wrapperBlock(51234)
  assert.ok(wb.startsWith(WRAPPER_ENV_BEGIN))
  assert.ok(wb.endsWith(WRAPPER_ENV_END))
  assert.match(wb, /AGY_CLI_FORCE_FILE_TOKEN_STORAGE="\$\{AGY_CLI_FORCE_FILE_TOKEN_STORAGE:-1\}"/)
})

test('ensureFileOAuthToken：校验并收敛本地文本 OAuth 文件 0600 权限', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-oauth-'))
  try {
    const p = oauthTokenPath(dir)
    mkdirSync(join(dir, '.gemini', 'antigravity-cli'), { recursive: true })
    writeFileSync(p, '{"access_token":"test"}\n', { mode: 0o644 })
    const r = ensureFileOAuthToken({ home: dir, apply: true, skipKeychain: true })
    assert.equal(r.ok, true)
    assert.equal(r.exists, true)
    assert.equal(r.modeOk, true)
    if (process.platform !== 'win32') {
      assert.equal(statSync(p).mode & 0o777, 0o600)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('replaceBlock：无块时追加，有块时原地替换，重复调用幂等', () => {
  const b1 = envBlock(50100)
  const once = replaceBlock('export PATH="$HOME/.local/bin:$PATH"\n', b1)
  assert.equal(once.match(new RegExp(CLI_ENV_BEGIN, 'g')).length, 1)
  assert.equal(replaceBlock(once, b1), once)

  const b2 = envBlock(50101)
  const twice = replaceBlock(once, b2)
  assert.equal(twice.match(new RegExp(CLI_ENV_BEGIN, 'g')).length, 1)
  assert.ok(twice.includes('127.0.0.1:50101'))
  assert.ok(!twice.includes('127.0.0.1:50100'))
  assert.ok(twice.startsWith('export PATH="$HOME/.local/bin:$PATH"\n'))
})

test('replaceBlock：块后原有内容不被吃掉', () => {
  const text = envBlock(50100) + '\n# user tail\nexport FOO=1\n'
  const out = replaceBlock(text, envBlock(50101))
  assert.ok(out.includes('# user tail\nexport FOO=1'))
})

test('shapeGate：binary.platforms 支持 Windows / macOS 双平台同时 exact 命中', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-plat-'))
  try {
    const winBuf = Buffer.from('win-2.42.0-binary-content')
    const macBuf = Buffer.from('mac-2.42.0-binary-content-different-len')
    const winPath = join(dir, 'ls.exe')
    const macPath = join(dir, 'ls')
    writeFileSync(winPath, winBuf)
    writeFileSync(macPath, macBuf)
    const profile = {
      binary: {
        size: winBuf.length,
        sha256: sha256(winBuf),
        platforms: {
          win32: { size: winBuf.length, sha256: sha256(winBuf) },
          darwin: { size: macBuf.length, sha256: sha256(macBuf) },
        },
      },
      anchors: { sentences: [], fixed: [], lines: [] },
    }
    assert.equal(shapeGate({ binaryPath: winPath }, profile, winBuf).shape, 'exact')
    assert.equal(shapeGate({ binaryPath: macPath }, profile, macBuf).shape, 'exact')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('consolidateSplitCli & originalKeyFor：将 agy 薄脚本 + agy.real 收敛回单文件原厂 agy，并优先命中 Google LLC 原厂签名备份', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-consolidate-'))
  const prevBak = process.env.AGARMOR_BACKUP_DIR
  process.env.AGARMOR_BACKUP_DIR = join(dir, 'backups')
  try {
    const binDir = join(dir, '.local', 'bin')
    mkdirSync(binDir, { recursive: true })
    const wrapPath = join(binDir, 'agy')
    const realPath = join(binDir, 'agy.real')

    const googleSignedTail = Buffer.from('stock-agy-1.6.4-Developer ID Application: Google LLC (EQHXZ8M8AV)')
    const localSignedTail = Buffer.from('stock-agy-1.6.4-AAA Local Signing')
    saveOriginal({}, realPath, googleSignedTail, { why: 'pre-cli-binary', at: '2026-12-24T11:00:00.000Z' })
    saveOriginal({}, realPath, localSignedTail, { why: 'pre-cli-binary', at: '2026-12-24T15:00:00.000Z' })

    const chosenKey = originalKeyFor({}, wrapPath)
    assert.ok(chosenKey, 'agy 应能跨别名匹配 agy.real 的原件备份')
    if (process.platform === 'darwin') {
      assert.equal(chosenKey, sha256(googleSignedTail).slice(0, 16), '同版本多份备份应优先选 Google LLC 原厂签名原件')
    }

    writeFileSync(wrapPath, '#!/bin/sh\nexec "' + realPath + '" "$@"\n', { mode: 0o755 })
    writeFileSync(realPath, `patched-${OWN_MARKER_DEFAULT}-cli-binary`)
    truncateSync(realPath, MIN_CLI_BYTES + 128)

    const dry = consolidateSplitCli({ macos: { allowAdhoc: true } }, { apply: false, home: dir, pathEnv: '' })
    assert.equal(dry.length, 1)
    assert.equal(existsSync(realPath), true)

    const applied = consolidateSplitCli({ macos: { allowAdhoc: true } }, { apply: true, home: dir, pathEnv: '' })
    assert.equal(applied.length, 1)
    assert.equal(existsSync(realPath), false, 'agy.real 应被移除并合并回单文件 agy')
    assert.equal(existsSync(wrapPath), true)
    const restored = readFileSync(wrapPath, 'utf8')
    assert.ok(!restored.includes('agarmor'), '收敛后的单文件 agy 应恢复原厂未补丁内容')
    if (process.platform === 'darwin') {
      assert.ok(restored.includes('Developer ID Application: Google LLC'))
    }
  } finally {
    if (prevBak === undefined) delete process.env.AGARMOR_BACKUP_DIR
    else process.env.AGARMOR_BACKUP_DIR = prevBak
    rmSync(dir, { recursive: true, force: true })
  }
})
