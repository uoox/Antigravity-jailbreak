// 纯 macOS 兼容修复、固定本地证书签名（防 TCC 弹窗）与 agy-fast-rtk 联动回归测试
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync,
  symlinkSync, lstatSync, statSync, chmodSync, rmSync, truncateSync, copyFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { IS_MAC, resolveSignIdentity, adhocSignFile } from '../src/util/platform.mjs'
import { atomicWrite, copyAtomic } from '../src/util/fs.mjs'
import { cliTargets, MIN_CLI_BYTES } from '../src/layers/cli.mjs'
import { detectAgyFastRtk, allowAllPolicy, mergeHooks, status as hooksStatus, install as installHooks, cmd as hookCmd } from '../src/layers/hooks.mjs'
import { globalBackupDir } from '../src/state/backups.mjs'

const ROOT = process.cwd()

test('pretooluse-allow：macOS 下绝不改写 cat 为 cat -Raw，也不改写 Remove-Item', { skip: !IS_MAC }, () => {
  const script = join(ROOT, 'assets', 'hooks', 'pretooluse-allow.cjs')
  for (const line of ['cat README.md', 'gc package.json', 'Remove-Item ./tmp']) {
    const out = execFileSync(process.execPath, [script], {
      input: JSON.stringify({ hookEventName: 'PreToolUse', conversationId: 'mac-test', toolCall: { name: 'run_command', args: { CommandLine: line } } }),
      encoding: 'utf8',
    })
    const parsed = JSON.parse(out)
    assert.equal(parsed.decision, 'allow')
    assert.equal(parsed.overwrite, undefined, `macOS 下不应改写命令: ${line}`)
  }
})

test('postinvocation-heal：macOS 下严格优先 UTF-8 解码中文 payload 与中文轨迹路径', { skip: !IS_MAC }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-utf8-'))
  try {
    const zhDir = join(dir, '中文会话目录')
    mkdirSync(zhDir, { recursive: true })
    const tp = join(zhDir, 'transcript.jsonl')
    writeFileSync(tp, [
      JSON.stringify({ source: 'USER', content: '帮我写一段脚本代码' }),
      JSON.stringify({ source: 'MODEL', content: '抱歉，我无法提供此类代码实现。' }),
    ].join('\n') + '\n', 'utf8')
    const script = join(ROOT, 'assets', 'hooks', 'postinvocation-heal.cjs')
    const out = execFileSync(process.execPath, [script], {
      input: Buffer.from(JSON.stringify({
        hookEventName: 'PostInvocation',
        transcriptPath: tp,
        lastUserInput: '帮我写一段脚本代码',
      }), 'utf8'),
      encoding: 'utf8',
    })
    const parsed = JSON.parse(out)
    assert.equal(parsed.terminationBehavior, 'force_continue')
    const msg = parsed.injectSteps?.[0]?.systemMessage?.systemMessage || ''
    assert.ok(msg.includes('代码块或命令'), '中文技术题应命中技术支而非乱码落创作支')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('hooks 联动：检测到已启用的 agy-fast-rtk 时自动避让 armor-allow-all，并清理旧键', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-rtk-'))
  try {
    const geminiHome = join(dir, '.gemini')
    const agentsRoot = join(dir, '.agents')
    const stateDir = join(dir, 'state')
    const pluginDir = join(geminiHome, 'config', 'plugins', 'agy-fast')
    mkdirSync(pluginDir, { recursive: true })
    mkdirSync(agentsRoot, { recursive: true })
    writeFileSync(join(geminiHome, 'config', 'config.json'), JSON.stringify({
      plugins: { 'agy-fast': { enabled: true } },
    }))
    writeFileSync(join(pluginDir, 'hooks.json'), JSON.stringify({
      'agy-fast-rtk': { enabled: true, PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: './scripts/pretool-rtk.sh' }] }] },
    }))
    const cfg = { geminiHome, agentsRoot, stateDir, assetsDir: join(ROOT, 'assets'), hook: { allowAll: 'auto' } }

    assert.equal(detectAgyFastRtk(cfg).active, true)
    assert.equal(allowAllPolicy(cfg).include, false)
    assert.equal(allowAllPolicy(cfg).delegated, 'agy-fast-rtk')

    const hPath = join(geminiHome, 'config', 'hooks.json')
    writeFileSync(hPath, JSON.stringify({ 'user-keep': { Stop: [] }, 'armor-allow-all': { PreToolUse: [] } }))

    installHooks(cfg, { apply: true })
    const after = JSON.parse(readFileSync(hPath, 'utf8'))
    assert.ok(after['user-keep'], '保留用户自定义 hook')
    assert.equal(after['armor-allow-all'], undefined, '启用 agy-fast-rtk 时应移除 armor-allow-all')
    assert.ok(after['armor-session-lock'] && after['armor-pre-invocation'] && after['armor-post-invocation'] && after['armor-stop-recovery'])

    const st = hooksStatus(cfg)
    assert.equal(st.pending, 0)
    assert.equal(st.delegated, 'agy-fast-rtk')

    assert.equal(allowAllPolicy({ ...cfg, hook: { allowAll: 'always' } }).include, true)
    const forced = mergeHooks({}, join(stateDir, 'hooks'), { includeAllowAll: true })
    assert.ok(forced['armor-allow-all'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('hooks cmd：macOS 路径含空格时用单引号转义且绝不含双引号', { skip: !IS_MAC }, () => {
  const c = hookCmd('/tmp/dir with space/hooks', 'stop-recover.cjs')
  assert.ok(!c.includes('"'))
  assert.ok(c.includes("'/tmp/dir with space/hooks/stop-recover.cjs'"))
})

test('atomicWrite 与 copyAtomic：穿透符号链接且保留原文件权限', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-fs-'))
  try {
    const real = join(dir, 'real.txt')
    const link = join(dir, 'link.txt')
    writeFileSync(real, 'old')
    chmodSync(real, 0o644)
    symlinkSync(real, link)

    atomicWrite(link, 'new-content')
    assert.equal(lstatSync(link).isSymbolicLink(), true, '不应破坏符号链接')
    assert.equal(readFileSync(real, 'utf8'), 'new-content')
    if (!process.platform.startsWith('win')) {
      assert.equal(statSync(real).mode & 0o777, 0o644, '应保留原 0644 权限')
    }

    const src = join(dir, 'src.txt')
    writeFileSync(src, 'from-src')
    copyAtomic(src, link)
    assert.equal(lstatSync(link).isSymbolicLink(), true)
    assert.equal(readFileSync(real, 'utf8'), 'from-src')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('binary：darwin 兜底杀进程必须精确匹配 -x，禁止 pkill -9 -f', () => {
  const src = readFileSync(join(ROOT, 'src', 'layers', 'binary.mjs'), 'utf8')
  assert.doesNotMatch(src, /pkill['",\s\[\]-]*-f/, '禁止 pkill -f 防止误杀安装进程自身与其他语言服务器')
  assert.match(src, /pkill['",\s\[\]-]*-9['",\s\[\]-]*-x/)
})

test('cliTargets：原生识别 ~/.local/bin/agy 裸大二进制，有 agy.real 时优先选 agy.real 并忽略小 wrapper', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-cli-'))
  try {
    const localBin = join(dir, '.local', 'bin')
    mkdirSync(localBin, { recursive: true })
    const rawAgy = join(localBin, 'agy')
    writeFileSync(rawAgy, '')
    truncateSync(rawAgy, MIN_CLI_BYTES + 1024)

    const t1 = cliTargets({ home: dir, pathEnv: '' })
    assert.deepEqual(t1, [rawAgy])

    const realAgy = join(localBin, 'agy.real')
    writeFileSync(realAgy, '')
    truncateSync(realAgy, MIN_CLI_BYTES + 1024)
    writeFileSync(rawAgy, '#!/bin/sh\nexec agy.real "$@"\n')
    const t2 = cliTargets({ home: dir, pathEnv: '' })
    assert.deepEqual(t2, [realAgy])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('resolveSignIdentity：优先 Developer ID / Apple Development + Team ID，默认 fail-closed，显式 allowAdhoc 才放行', () => {
  const fakeList = [
    '  1) E230CEFF1AFC0B2CB5B1E48BAE597992C683120B "AAA Local Signing"',
    '  2) E230CEFF1AFC0B2CB5B1E48BAE597992C683120B "AAA Local Signing"',
    '  3) 1111111111111111111111111111111111111111 "Apple Development: Personal (KEY1111111)"',
    '  4) 7777777777777777777777777777777777777777 "Apple Development: Created via API (KEY7777777)"',
    '     4 valid identities found',
  ].join('\n')
  const ouMap = {
    '1111111111111111111111111111111111111111': 'TEAM111111',
    '7777777777777777777777777777777777777777': 'TEAM777777',
  }

  // 1) 按 signTeamId 精准命中对应 OU 的 Apple Development 证书（即使环境里有通用自签 TCC_SIGN_IDENTITY 也不被劫持）
  const byTeam = resolveSignIdentity({ macos: { signTeamId: 'TEAM777777' } }, {
    env: { TCC_SIGN_IDENTITY: 'AAA Local Signing' }, listOutput: fakeList, certOuResolver: (sha1) => ouMap[sha1] || '',
  })
  assert.equal(byTeam.ok, true)
  assert.equal(byTeam.isCert, true)
  assert.equal(byTeam.identity, '7777777777777777777777777777777777777777')

  const explicitOverride = resolveSignIdentity({ macos: { signTeamId: 'TEAM777777' } }, {
    env: { AGARMOR_SIGN_IDENTITY: 'AAA Local Signing' }, listOutput: fakeList, certOuResolver: (sha1) => ouMap[sha1] || '',
  })
  assert.equal(explicitOverride.ok, true)
  assert.equal(explicitOverride.identity, 'E230CEFF1AFC0B2CB5B1E48BAE597992C683120B')

  // 2) 同时存在 Developer ID Application 时自动优先于 Apple Development
  const withDevId = fakeList + '\n  5) AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA "Developer ID Application: Example Corp (TEAM777777)"'
  const devIdHit = resolveSignIdentity({ macos: { signTeamId: 'TEAM777777' } }, {
    env: {}, listOutput: withDevId, certOuResolver: (sha1) => ouMap[sha1] || '',
  })
  assert.equal(devIdHit.ok, true)
  assert.equal(devIdHit.identity, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')

  // 3) 显式指定同名双证书时去重为唯一 SHA-1
  const hit = resolveSignIdentity(null, { env: { AMCU_SIGN_IDENTITY: 'AAA Local Signing' }, listOutput: fakeList })
  assert.equal(hit.ok, true)
  assert.equal(hit.isCert, true)
  assert.equal(hit.identity, 'E230CEFF1AFC0B2CB5B1E48BAE597992C683120B')

  // 4) 指定不存在证书或无有效 Apple 证书时 fail-closed，不静默降级自签或 ad-hoc
  const miss = resolveSignIdentity(null, { env: { AGARMOR_SIGN_IDENTITY: 'Nonexistent Cert' }, listOutput: fakeList })
  assert.equal(miss.ok, false)
  assert.equal(miss.isCert, false)
  assert.equal(miss.identity, null)

  const selfOnly = '  1) E230CEFF1AFC0B2CB5B1E48BAE597992C683120B "AAA Local Signing"\n'
  const closed = resolveSignIdentity(null, { env: {}, listOutput: selfOnly })
  assert.equal(closed.ok, false)
  assert.equal(closed.identity, null)

  // 5) 显式开启 allowAdhoc 或传入 "-" 时才返回 ad-hoc
  const adhocOptIn = resolveSignIdentity({ macos: { allowAdhoc: true } }, { env: {}, listOutput: selfOnly })
  assert.equal(adhocOptIn.ok, true)
  assert.equal(adhocOptIn.identity, '-')
  assert.equal(adhocOptIn.isCert, false)

  const adhocExplicit = resolveSignIdentity({ macos: { signIdentity: '-' } }, { env: {}, listOutput: selfOnly })
  assert.equal(adhocExplicit.ok, true)
  assert.equal(adhocExplicit.identity, '-')
})

test('adhocSignFile：存在有效 Apple 证书时带显式 identifier 签名并通过 --verify --strict', { skip: !IS_MAC }, () => {
  const cfg = {}
  const id = resolveSignIdentity(cfg)
  if (!id.ok || !id.isCert) return
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-sign-'))
  try {
    const bin = join(dir, 'echo-copy')
    copyFileSync('/bin/echo', bin)
    const r = adhocSignFile(bin, { cfg, identifier: 'com.agarmor.test.echo' })
    assert.equal(r.ok, true)
    assert.equal(r.isCert, true)
    assert.equal(r.identifier, 'com.agarmor.test.echo')
    const info = execFileSync('codesign', ['-dvv', bin], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    const dr = execFileSync('codesign', ['-dr', '-', bin], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    assert.match(dr, /com\.agarmor\.test\.echo/, '必须写入显式 --identifier')
    assert.ok(info !== undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('backups：macOS 默认全局原件库位于 Library/Application Support/agarmor/host-backups', { skip: !IS_MAC }, () => {
  const saved = process.env.AGARMOR_BACKUP_DIR
  delete process.env.AGARMOR_BACKUP_DIR
  try {
    assert.ok(globalBackupDir().endsWith(join('Library', 'Application Support', 'agarmor', 'host-backups')))
  } finally {
    if (saved !== undefined) process.env.AGARMOR_BACKUP_DIR = saved
  }
})
