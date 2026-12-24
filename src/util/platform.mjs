// 平台抽象（macOS 移植）：上游只支持 Windows，这里把平台差异收敛到一处。
// Windows 行为保持原样；darwin 分支只在 process.platform==='darwin' 时生效。
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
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

/**
 * 解析 macOS 代码签名身份（治本 TCC 反复弹窗）：
 *  - ad-hoc (`-`) 每次改字节重签都会生成新 CDHash，macOS TCC（录屏/辅助功能/自动化等）会把它当成陌生应用反复弹窗；
 *  - 使用钥匙串里一张固定的本地自签代码签名证书（如 AGARMOR_SIGN_IDENTITY / AMCU_SIGN_IDENTITY / SHELF_SIGN_IDENTITY
 *    或 cfg.macos.signIdentity），Designated Requirement 会稳定绑定到该证书叶哈希，跨重装/重签永久保留 TCC 授权。
 *  - 若钥匙串存在同名副本，直接解析出唯一 40 位 SHA-1 传给 codesign，避免 ambiguous 报错；找不到时回退 ad-hoc `-`。
 */
export function resolveSignIdentity(cfg = null, { env = process.env, listOutput = null } = {}) {
  if (!IS_MAC && listOutput === null) return { identity: '-', label: 'ad-hoc', isCert: false }
  const want = String(
    cfg?.macos?.signIdentity
    || env?.AGARMOR_SIGN_IDENTITY
    || env?.AMCU_SIGN_IDENTITY
    || env?.SHELF_SIGN_IDENTITY
    || ''
  ).trim()
  if (!want || want === '-') return { identity: '-', label: 'ad-hoc', isCert: false }

  let raw = listOutput
  if (raw === null) {
    try {
      raw = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
        encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch { return { identity: '-', label: 'ad-hoc', isCert: false } }
  }

  const lines = String(raw || '').split(/\r?\n/)
  const isSha1 = /^[0-9a-fA-F]{40}$/.test(want)
  for (const line of lines) {
    const m = line.match(/^\s*\d+\)\s+([0-9A-Fa-f]{40})\s+"([^"]+)"/)
    if (!m) continue
    const [, hash, name] = m
    if ((isSha1 && hash.toUpperCase() === want.toUpperCase()) || (!isSha1 && name === want)) {
      return { identity: hash.toUpperCase(), label: name, isCert: true }
    }
  }
  return { identity: '-', label: 'ad-hoc', isCert: false }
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

/** 单个 Mach-O 文件本地签名（优先固定本地证书，无证书回退 ad-hoc；arm64 上未签名可执行文件会被内核直接杀）。 */
export function adhocSignFile(file, { entitlementsPath = null, cfg = null, identity = null } = {}) {
  if (!IS_MAC || !file) return { ok: false, skipped: true }
  const id = identity ? { identity, label: identity, isCert: identity !== '-' } : resolveSignIdentity(cfg)
  const ent = entitlementsPath && existsSync(entitlementsPath)
    ? { path: entitlementsPath, cleanup: false }
    : resolveEntitlementsFile(file, null)
  const args = ['--force', '--sign', id.identity]
  if (ent.path) args.push('--entitlements', ent.path)
  args.push(file)
  try {
    execFileSync('codesign', args, { stdio: 'ignore', timeout: 120000 })
    return { ok: true, entitlements: Boolean(ent.path), identity: id.identity, identityLabel: id.label, isCert: id.isCert }
  } catch (e) {
    return { ok: false, err: e.message }
  } finally {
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
 * 所以必须先给它单独签名，再 --deep 签 bundle 把新签名封进去。
 */
export function signAppBundle(cfg) {
  if (!IS_MAC || !cfg?.hostRoot) return { ok: false, skipped: true }
  const bundle = appBundleOf(cfg.hostRoot)
  if (!bundle.endsWith('.app')) return { ok: false, skipped: true }
  if (!existsSync(join(bundle, 'Contents', 'MacOS'))) return { ok: false, skipped: true }
  const id = resolveSignIdentity(cfg)
  const entDir = cfg?.stateDir ? join(cfg.stateDir, 'entitlements') : null
  const lsEnt = cfg.binaryPath && existsSync(cfg.binaryPath)
    ? resolveEntitlementsFile(cfg.binaryPath, entDir ? join(entDir, 'language_server.plist') : null)
    : { path: null, cleanup: false }
  const appEnt = resolveEntitlementsFile(bundle, entDir ? join(entDir, 'app.plist') : null)
  try {
    if (cfg.binaryPath && existsSync(cfg.binaryPath)) {
      const ls = adhocSignFile(cfg.binaryPath, { entitlementsPath: lsEnt.path, identity: id.identity })
      if (!ls.ok) return { ok: false, bundle, err: 'language_server 单独签名失败：' + ls.err }
    }
    const args = ['--force', '--deep', '--sign', id.identity]
    if (appEnt.path) args.push('--entitlements', appEnt.path)
    args.push(bundle)
    execFileSync('codesign', args, { stdio: 'ignore', timeout: 300000 })
    return { ok: true, bundle, entitlements: Boolean(appEnt.path), identity: id.identity, identityLabel: id.label, isCert: id.isCert }
  } catch (e) {
    return { ok: false, bundle, err: e.message }
  } finally {
    if (lsEnt.cleanup && lsEnt.path) { try { rmSync(lsEnt.path, { force: true }) } catch {} }
    if (appEnt.cleanup && appEnt.path) { try { rmSync(appEnt.path, { force: true }) } catch {} }
  }
}
