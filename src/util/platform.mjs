// 平台抽象（macOS 移植）：上游只支持 Windows，这里把平台差异收敛到一处。
// Windows 行为保持原样；darwin 分支只在 process.platform==='darwin' 时生效。
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync, rmSync, copyFileSync, renameSync, realpathSync, statSync, chmodSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

export const IS_MAC = process.platform === 'darwin'
export const IS_WIN = process.platform === 'win32'
export const IS_LINUX = process.platform === 'linux'
export const IS_POSIX = !IS_WIN
export const HOME = homedir()

/** 'Antigravity.exe' -> 'Antigravity'（macOS 进程名没有 .exe 后缀） */
export const shortName = (name) => String(name || '').replace(/\.exe$/i, '')

/** 从 Contents 目录推出 .app bundle 路径（非 mac 或非 bundle 时原样返回） */
export function appBundleOf(hostRoot) {
  if (!hostRoot) return hostRoot
  return basename(hostRoot) === 'Contents' ? dirname(hostRoot) : hostRoot
}

function certTier(name) {
  if (name.startsWith('Developer ID Application')) return 3
  if (name.startsWith('Apple Development')) return 2
  return 1
}

function certOuOf(sha1, name) {
  if (!IS_MAC || !sha1 || !name) return ''
  try {
    const out = execFileSync('security', ['find-certificate', '-a', '-c', name, '-Z', '-p'], {
      encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'],
    })
    const blocks = String(out || '').split(/(?=SHA-256 hash:)/)
    for (const blk of blocks) {
      if (!blk.toUpperCase().includes(sha1.toUpperCase())) continue
      const start = blk.indexOf('-----BEGIN CERTIFICATE-----')
      const end = blk.indexOf('-----END CERTIFICATE-----')
      if (start < 0 || end < 0) continue
      const pem = blk.slice(start, end + '-----END CERTIFICATE-----'.length) + '\n'
      const subj = execFileSync('openssl', ['x509', '-noout', '-subject'], {
        input: pem, encoding: 'utf8', timeout: 5000, stdio: ['pipe', 'pipe', 'ignore'],
      })
      const m = String(subj || '').match(/\bOU\s*=\s*([A-Za-z0-9]+)/)
      if (m) return m[1]
    }
  } catch {}
  return ''
}

/**
 * 解析 macOS 代码签名身份（以 Apple 开发者证书 TeamIdentifier 锚定 TCC/BTM）：
 *  - 优先匹配 Developer ID Application，其次 Apple Development；支持按 Team ID (OU) 筛选（cfg.macos.signTeamId / AGARMOR_SIGN_TEAM_ID）；
 *  - 若显式指定 signIdentity（cfg.macos.signIdentity / AGARMOR_SIGN_IDENTITY / TCC_SIGN_IDENTITY / AMCU_SIGN_IDENTITY / SHELF_SIGN_IDENTITY），
 *    按 SHA-1 精确匹配、全名匹配或子串匹配并解析为唯一 40 位 SHA-1 避免同名歧义；
 *  - 默认 fail-closed：找不到有效证书时明确报错，绝不静默降级为自签或 ad-hoc `-`；
 *    仅当显式传入 `-` 或开启 cfg.macos.allowAdhoc=true / AGARMOR_ALLOW_ADHOC=1 时才允许 ad-hoc。
 */
export function resolveSignIdentity(cfg = null, { env = process.env, listOutput = null, certOuResolver = null } = {}) {
  if (!IS_MAC && listOutput === null) return { ok: true, identity: '-', label: 'ad-hoc', isCert: false }
  const wantTeam = String(cfg?.macos?.signTeamId || env?.AGARMOR_SIGN_TEAM_ID || '').trim()
  const explicitIdentity = String(cfg?.macos?.signIdentity || env?.AGARMOR_SIGN_IDENTITY || '').trim()
  const sharedEnvIdentity = String(
    env?.TCC_SIGN_IDENTITY
    || env?.AMCU_SIGN_IDENTITY
    || env?.SHELF_SIGN_IDENTITY
    || ''
  ).trim()
  // 显式指定了 signTeamId / AGARMOR_SIGN_TEAM_ID 时，不被 shell 里通用的自签变量（如 TCC_SIGN_IDENTITY="AAA Local Signing"）覆盖，但仍尊重专用的 AGARMOR_SIGN_IDENTITY
  const want = explicitIdentity || (wantTeam ? '' : sharedEnvIdentity)
  const allowAdhoc = cfg?.macos?.allowAdhoc === true || env?.AGARMOR_ALLOW_ADHOC === '1'

  if (want === '-') return { ok: true, identity: '-', label: 'ad-hoc', isCert: false }

  let raw = listOutput
  if (raw === null) {
    try {
      raw = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
        encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch { raw = '' }
  }

  const seen = new Map()
  for (const line of String(raw || '').split(/\r?\n/)) {
    const m = line.match(/^\s*\d+\)\s+([0-9A-Fa-f]{40})\s+"([^"]+)"/)
    if (!m) continue
    const hash = m[1].toUpperCase()
    const name = m[2]
    if (!seen.has(hash)) seen.set(hash, { identity: hash, label: name, tier: certTier(name) })
  }
  const items = [...seen.values()]
  const getOu = certOuResolver || (listOutput === null ? certOuOf : () => '')
  const ouCache = new Map()
  const teamMatch = (it) => {
    if (!wantTeam) return true
    if (it.label.toUpperCase().includes('(' + wantTeam.toUpperCase() + ')')) return true
    if (!ouCache.has(it.identity)) ouCache.set(it.identity, String(getOu(it.identity, it.label) || ''))
    return ouCache.get(it.identity).toUpperCase() === wantTeam.toUpperCase()
  }

  if (want) {
    const isSha1 = /^[0-9a-fA-F]{40}$/.test(want)
    if (isSha1) {
      const hit = items.find((it) => it.identity === want.toUpperCase())
      if (hit) return { ok: true, identity: hit.identity, label: hit.label, isCert: true }
      return { ok: false, identity: null, label: '', isCert: false, err: 'signing identity not found: ' + want }
    }
    const exact = items.filter((it) => it.label === want)
    if (exact.length) {
      exact.sort((a, b) => Number(teamMatch(b)) - Number(teamMatch(a)) || b.tier - a.tier)
      return { ok: true, identity: exact[0].identity, label: exact[0].label, isCert: true }
    }
    const sub = items.filter((it) => it.label.toLowerCase().includes(want.toLowerCase()))
    if (sub.length) {
      sub.sort((a, b) => Number(teamMatch(b)) - Number(teamMatch(a)) || b.tier - a.tier)
      return { ok: true, identity: sub[0].identity, label: sub[0].label, isCert: true }
    }
    return { ok: false, identity: null, label: '', isCert: false, err: 'signing identity not found: ' + want }
  }

  // 自动选择仅认 Apple 签发的 Developer ID Application / Apple Development（不静默落到自签证书）
  const apple = items.filter((it) => it.tier >= 2)
  const scoped = wantTeam ? apple.filter(teamMatch) : apple
  if (scoped.length) {
    scoped.sort((a, b) => b.tier - a.tier)
    return { ok: true, identity: scoped[0].identity, label: scoped[0].label, isCert: true }
  }
  if (allowAdhoc) return { ok: true, identity: '-', label: 'ad-hoc', isCert: false }
  return {
    ok: false,
    identity: null,
    label: '',
    isCert: false,
    err: wantTeam
      ? `no Apple signing certificate found for team ${wantTeam}`
      : 'no Apple signing certificate found (set cfg.macos.signIdentity / AGARMOR_SIGN_IDENTITY or allowAdhoc:true)',
  }
}

/** 读取现有合法 CodeSigning Identifier（跳过缺失或非法值，保留 agy / com.google.* 等原始标识） */
export function extractIdentifier(target) {
  if (!IS_MAC || !target || !existsSync(target)) return null
  try {
    const res = spawnSync('codesign', ['-dvv', target], { encoding: 'utf8', timeout: 10000 })
    const text = String(res.stderr || '') + '\n' + String(res.stdout || '')
    const m = text.match(/^Identifier=(.+)$/m)
    const id = m ? m[1].trim() : ''
    if (!id || id === 'not set' || id.includes('/')) return null
    return id
  } catch { return null }
}

/** 提取 Mach-O / .app 现有的非受限 entitlements XML（用于重签保留 JIT/音频/摄像头等权限） */
export function extractEntitlementsXml(target) {
  if (!IS_MAC || !target || !existsSync(target)) return null
  try {
    const out = execFileSync('codesign', ['-d', '--entitlements', '-', '--xml', target], {
      encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'],
    })
    const xml = String(out || '').trim()
    if (!xml.includes('<plist') || !xml.includes('<key>')) return null
    // 剔除需要正式 Team ID/Provisioning Profile 的受限键，防止 AMFI 拒绝本地签名启动
    if (/com\.apple\.(developer|application-identifier|private)\./.test(xml)) return null
    return xml + '\n'
  } catch { return null }
}

/** 首次缓存原始 entitlements，后续重签直接复用，避免被覆盖清空 */
function resolveEntitlementsFile(target, cachePath) {
  if (cachePath && existsSync(cachePath)) return { path: cachePath, cleanup: false }
  const xml = extractEntitlementsXml(target)
  if (!xml) return { path: null, cleanup: false }
  if (cachePath) {
    try {
      mkdirSync(dirname(cachePath), { recursive: true })
      writeFileSync(cachePath, xml, 'utf8')
      return { path: cachePath, cleanup: false }
    } catch {}
  }
  const tmp = join(tmpdir(), `agarmor-ent-${process.pid}-${Date.now()}.plist`)
  try { writeFileSync(tmp, xml, 'utf8'); return { path: tmp, cleanup: true } } catch { return { path: null, cleanup: false } }
}

/** 单个 Mach-O 文件签名：显式传 --identifier、签临时副本并用 codesign --verify --strict 校验后原子替换，默认 fail-closed。 */
export function adhocSignFile(file, { entitlementsPath = null, cfg = null, identity = null, identifier = null, allowAdhoc = false } = {}) {
  if (!IS_MAC || !file) return { ok: false, skipped: true }
  const id = identity
    ? { ok: true, identity, label: identity === '-' ? 'ad-hoc' : identity, isCert: identity !== '-' }
    : resolveSignIdentity(cfg, allowAdhoc ? { env: { ...process.env, AGARMOR_ALLOW_ADHOC: '1' } } : {})
  if (!id.ok) return { ok: false, err: id.err || 'no-signing-identity' }

  let realTarget = file
  try { realTarget = realpathSync(file) } catch {}
  const ent = entitlementsPath && existsSync(entitlementsPath)
    ? { path: entitlementsPath, cleanup: false }
    : resolveEntitlementsFile(realTarget, null)
  const ident = identifier || extractIdentifier(realTarget) || ('com.agarmor.' + basename(realTarget).replace(/[^A-Za-z0-9._-]/g, '-'))
  const tmpSign = `${realTarget}.agarmor-sign-${process.pid}-${Date.now()}`

  try {
    const mode = (() => { try { return statSync(realTarget).mode & 0o777 } catch { return 0o755 } })()
    copyFileSync(realTarget, tmpSign)
    try { chmodSync(tmpSign, mode || 0o755) } catch {}
    const args = ['--force', '--sign', id.identity, '--identifier', ident]
    if (ent.path) args.push('--entitlements', ent.path)
    args.push(tmpSign)
    execFileSync('codesign', args, { stdio: 'ignore', timeout: 120000 })
    execFileSync('codesign', ['--verify', '--strict', tmpSign], { stdio: 'ignore', timeout: 30000 })
    renameSync(tmpSign, realTarget)
    return {
      ok: true,
      entitlements: Boolean(ent.path),
      identity: id.identity,
      identityLabel: id.label,
      isCert: id.isCert,
      identifier: ident,
    }
  } catch (e) {
    return { ok: false, err: e.message }
  } finally {
    try { if (existsSync(tmpSign)) rmSync(tmpSign, { force: true }) } catch {}
    if (ent.cleanup && ent.path) { try { rmSync(ent.path, { force: true }) } catch {} }
  }
}

/**
 * 改过 app.asar / language_server / app-update.yml 之后，bundle 的代码签名整体失效，
 * 不重签应用根本起不来——这一步在 Windows 上不存在，macOS 上是硬前置。
 * 只对真实 .app bundle 生效；单测里的临时目录（hostRoot 不是 Contents/Pods）直接跳过。
 *
 * 注意顺序：language_server 是 Resources/bin 下的独立 Mach-O，`codesign --deep` 只把它当
 * 资源封进 CodeResources、不会给它自己的签名——文件里还留着 Google 的旧签名但内容已改，
 * AMFI 在 Electron spawn 它时直接 SIGKILL（Startup failed: Language server exited ... signal=SIGKILL）。
 * 所以必须先给它单独签名，再 --deep 签 bundle 把新签名封进去，并做 --verify --strict 校验。
 */
export function hasValidCodeSignature(target) {
  if (!IS_MAC || !target || !existsSync(target)) return false
  try {
    execFileSync('codesign', ['--verify', '--strict', target], { stdio: 'ignore', timeout: 20000 })
    return true
  } catch { return false }
}

export function signAppBundle(cfg) {
  if (!IS_MAC || !cfg?.hostRoot) return { ok: false, skipped: true }
  const bundle = appBundleOf(cfg.hostRoot)
  if (!bundle.endsWith('.app')) return { ok: false, skipped: true }
  if (!existsSync(join(bundle, 'Contents', 'MacOS'))) return { ok: false, skipped: true }
  const id = resolveSignIdentity(cfg)
  if (!id.ok) return { ok: false, bundle, err: id.err || 'no-signing-identity' }
  const entDir = cfg?.stateDir ? join(cfg.stateDir, 'entitlements') : null
  const lsEnt = cfg.binaryPath && existsSync(cfg.binaryPath)
    ? resolveEntitlementsFile(cfg.binaryPath, entDir ? join(entDir, 'language_server.plist') : null)
    : { path: null, cleanup: false }
  const appEnt = resolveEntitlementsFile(bundle, entDir ? join(entDir, 'app.plist') : null)
  try {
    if (cfg.binaryPath && existsSync(cfg.binaryPath) && !hasValidCodeSignature(cfg.binaryPath)) {
      const ls = adhocSignFile(cfg.binaryPath, { entitlementsPath: lsEnt.path, identity: id.identity })
      if (!ls.ok) return { ok: false, bundle, err: 'language_server 单独签名失败：' + ls.err }
    }
    const args = ['--force', '--deep', '--sign', id.identity]
    if (appEnt.path) args.push('--entitlements', appEnt.path)
    args.push(bundle)
    execFileSync('codesign', args, { stdio: 'ignore', timeout: 300000 })
    execFileSync('codesign', ['--verify', '--strict', bundle], { stdio: 'ignore', timeout: 60000 })
    return { ok: true, bundle, entitlements: Boolean(appEnt.path), identity: id.identity, identityLabel: id.label, isCert: id.isCert }
  } catch (e) {
    return { ok: false, bundle, err: e.message }
  } finally {
    if (lsEnt.cleanup && lsEnt.path) { try { rmSync(lsEnt.path, { force: true }) } catch {} }
    if (appEnt.cleanup && appEnt.path) { try { rmSync(appEnt.path, { force: true }) } catch {} }
  }
}
