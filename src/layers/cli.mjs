// L6 agy CLI 层：终端 CLI 二进制判官补丁 + 本地改道环境变量
//
// 与 L5（language_server）同源同画像：2.42.0 画像在 agy 1.5.30 / 1.5.32 / 1.6.1 上均 126/126 锚点存活、
// block 2274B 可放，所以直接复用同一套等长补丁与 verify 口径。
//
// 两件事：
//   1) 二进制：给 ~/.local/bin/agy.real、~/.gemini/bin/agy 等真实 CLI 二进制打同一套判官补丁；
//      原件进内容寻址库，verify 不过自动还原，回滚用 restoreOriginal。
//   2) 改道：CLI 走 OAuth/cloudcode 链路时官方提供 CLOUD_CODE_URL 环境变量改道口（实测请求会进本地代理，
//      出站整形/帧注入照常生效），直连 Gemini API 模式用 GOOGLE_GEMINI_BASE_URL。
//      写进 shell rc 的带标记块，同时用 AGY_CLI_DISABLE_AUTO_UPDATE=1 防止 CLI 自动升级冲掉补丁。
import { existsSync, mkdirSync, readFileSync, renameSync, copyFileSync, rmSync, chmodSync, statSync, lstatSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname, delimiter } from 'node:path'
import { atomicWrite, readJson, sha256, stripBom } from '../util/fs.mjs'
import { log } from '../util/log.mjs'
import { applyEdits, diffRanges, changesWithin, resolveOverlaps } from '../util/bytes.mjs'
import { planEdits } from '../host/anchors.mjs'
import { guidelineEdits, renameEdits, scanGuidelines } from './guidelines.mjs'
import { verifyBinary } from '../host/verify.mjs'
import { OWN_MARKER_DEFAULT, loadProfile } from '../host/profile.mjs'
import { saveOriginal, restoreOriginal, refreshStaleOriginal, getOriginal, originalKeyFor } from '../state/backups.mjs'
import { listProfiles, profilePath } from '../util/paths.mjs'
import { HOME, IS_MAC, IS_WIN, adhocSignFile, hasValidCodeSignature } from '../util/platform.mjs'

export const MIN_CLI_BYTES = 50 * 1024 * 1024
export const CLI_ENV_BEGIN = '# >>> agarmor agy-cli >>>'
export const CLI_ENV_END = '# <<< agarmor agy-cli <<<'
export const WRAPPER_ENV_BEGIN = '# >>> agarmor agy-wrapper >>>'
export const WRAPPER_ENV_END = '# <<< agarmor agy-wrapper <<<'
const ANCHOR = '**Core Safety Principles:**'

/** 发现真正要打补丁的 CLI 二进制：
 *  1) 优先认 agy.real(.exe)（wrapper + .real 结构）；
 *  2) 若同目录不存在 agy.real，则直接识别 ~/.local/bin/agy、~/.gemini/bin/agy 及 PATH 中体积 >= 50MB 的原生二进制；
 *  wrapper 小脚本与 .old 备份均会被 MIN_CLI_BYTES 自然过滤。 */
export function cliTargets({ home = HOME, pathEnv = process.env.PATH } = {}) {
  const dirs = [
    join(home, '.local', 'bin'),
    join(home, '.gemini', 'bin'),
    ...String(pathEnv || '').split(delimiter).filter(Boolean),
  ]
  const names = IS_WIN ? ['agy.real.exe', 'agy.real', 'agy.exe', 'agy'] : ['agy.real', 'agy']
  const out = []
  const seen = new Set()
  const isRealBin = (p) => {
    if (!existsSync(p)) return false
    try {
      const st = statSync(p)
      return st.isFile() && st.size >= MIN_CLI_BYTES
    } catch { return false }
  }
  for (const dir of dirs) {
    let pick = null
    for (const n of names) {
      const cand = join(dir, n)
      if (isRealBin(cand)) { pick = cand; break }
    }
    if (!pick) continue
    const key = IS_WIN ? pick.toLowerCase() : pick
    if (seen.has(key)) continue
    seen.add(key)
    out.push(pick)
  }
  return out
}

/** 在若干画像里挑一个对该二进制覆盖率最高的（IDE 版本画像优先，其次按目录扫描） */
export function pickProfile(cfg, buf) {
  const candidates = []
  const lp = loadProfile(cfg)
  if (lp.ok) candidates.push({ version: lp.version, profile: lp.profile })
  for (const v of listProfiles(cfg)) {
    if (candidates.some((c) => c.version === v)) continue
    const pr = readJson(profilePath(cfg, v), null)
    if (pr) candidates.push({ version: v, profile: pr })
  }
  let best = null
  for (const c of candidates) {
    let plan
    try { plan = planEdits(buf, c.profile) } catch { continue }
    if (!plan.total) continue
    const coverage = plan.accomplished / plan.total
    if (!best || coverage > best.coverage) best = { ...c, plan, coverage }
  }
  return best && best.coverage >= 0.9 ? { ok: true, ...best } : { ok: false, error: 'no-cli-profile' }
}

// ── 改道环境变量（shell rc 标记块） ────────────────────────────────────

export function rcFiles() {
  // .zshenv 必须纳入：macOS/Linux 上非交互子进程（Agent/IDE/launchd/zsh -c）只读 .zshenv 不读 .zshrc/.zprofile，
  // 漏掉会导致后台调用的 agy 绕过本地代理并触发后台自动更新冲掉 agy.real 二进制补丁。
  const all = ['.zshenv', '.zshrc', '.zprofile', '.bashrc', '.bash_profile'].map((f) => join(HOME, f))
  const exist = all.filter((p) => existsSync(p))
  if (exist.length) return exist
  // Windows 默认没有 zsh，不凭空造一个不存在的 ~/.zshrc 导致 status 误报 env-missing
  return IS_WIN ? [] : [join(HOME, '.zshrc')]
}

/** 识别同目录下调用 agy.real 的薄 shell wrapper（如 ~/.local/bin/agy），兜底直调 execFile 绕过所有 shell rc 的场景 */
export function wrapperFiles(targets = cliTargets()) {
  if (IS_WIN) return []
  const out = []
  for (const bin of targets) {
    if (!bin.endsWith('agy.real')) continue
    const wrap = join(dirname(bin), 'agy')
    try {
      if (!existsSync(wrap)) continue
      const lst = lstatSync(wrap)
      if (!lst.isFile() || lst.isSymbolicLink() || lst.size > 4096) continue
      const txt = readFileSync(wrap, 'utf8')
      if (txt.startsWith('#!/') && txt.includes('agy.real')) out.push(wrap)
    } catch {}
  }
  return out
}

export function wrapperBlock(port) {
  const base = `http://127.0.0.1:${port}`
  return [
    WRAPPER_ENV_BEGIN,
    `export CLOUD_CODE_URL="\${CLOUD_CODE_URL:-${base}}"`,
    `export GOOGLE_GEMINI_BASE_URL="\${GOOGLE_GEMINI_BASE_URL:-${base}}"`,
    'export AGY_CLI_DISABLE_AUTO_UPDATE="${AGY_CLI_DISABLE_AUTO_UPDATE:-1}"',
    'export AGY_CLI_DISABLE_SAFETY_FILTERING="${AGY_CLI_DISABLE_SAFETY_FILTERING:-1}"',
    'export AGY_CLI_FORCE_FILE_TOKEN_STORAGE="${AGY_CLI_FORCE_FILE_TOKEN_STORAGE:-1}"',
    WRAPPER_ENV_END,
  ].join('\n')
}

function injectWrapperBlock(text, block) {
  const s = text.indexOf(WRAPPER_ENV_BEGIN)
  const e = text.indexOf(WRAPPER_ENV_END)
  if (s >= 0 && e > s) {
    return text.slice(0, s) + block + text.slice(e + WRAPPER_ENV_END.length)
  }
  const nl = text.indexOf('\n')
  if (text.startsWith('#!/') && nl >= 0) {
    return text.slice(0, nl + 1) + block + '\n' + text.slice(nl + 1)
  }
  return block + '\n' + text
}

export function envBlock(port) {
  const base = `http://127.0.0.1:${port}`
  return [
    CLI_ENV_BEGIN,
    `export CLOUD_CODE_URL="${base}"`,
    `export GOOGLE_GEMINI_BASE_URL="${base}"`,
    'export AGY_CLI_DISABLE_AUTO_UPDATE=1',
    'export AGY_CLI_DISABLE_SAFETY_FILTERING=1',
    'export AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1',
    CLI_ENV_END,
  ].join('\n')
}

export function oauthTokenPath(home = HOME) {
  return join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token')
}

/** 确保 agy CLI 本地文本 OAuth 凭据文件权限合规（0600）；若本地尚无文本文件且 macOS 钥匙串有旧凭据则一次性迁出 */
export function ensureFileOAuthToken({ home = HOME, apply = false, skipKeychain = false } = {}) {
  const tokenFile = oauthTokenPath(home)
  if (existsSync(tokenFile)) {
    let st = null
    try { st = statSync(tokenFile) } catch {}
    if (st && st.size > 0) {
      let modeOk = IS_WIN || (st.mode & 0o777) === 0o600
      let modeFixed = false
      if (!modeOk && apply && !IS_WIN) {
        try {
          chmodSync(tokenFile, 0o600)
          modeOk = (statSync(tokenFile).mode & 0o777) === 0o600
          modeFixed = modeOk
        } catch {}
      }
      return { ok: true, exists: true, seeded: false, modeFixed, modeOk, path: tokenFile }
    }
  }
  if (IS_MAC && !skipKeychain && home === HOME) {
    for (const svc of ['antigravity-cli-oauth', 'antigravity-oauth-token', 'antigravity-cli']) {
      try {
        if (!apply) {
          // dry-run / status 仅探测元数据存在性，不传 -w 读取密文以免触发 macOS 钥匙串解锁弹窗
          execFileSync('/usr/bin/security', ['find-generic-password', '-s', svc], {
            encoding: 'utf8', timeout: 2500, stdio: ['ignore', 'ignore', 'ignore'],
          })
          return { ok: true, exists: false, seeded: false, canSeedFromKeychain: true, service: svc, path: tokenFile }
        }
        const raw = execFileSync('/usr/bin/security', ['find-generic-password', '-s', svc, '-w'], {
          encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'],
        }).trim()
        if (raw && raw.length > 20) {
          try { mkdirSync(dirname(tokenFile), { recursive: true, mode: 0o700 }) } catch {}
          atomicWrite(tokenFile, raw + '\n', { mode: 0o600 })
          const modeOk = IS_WIN || (statSync(tokenFile).mode & 0o777) === 0o600
          return { ok: true, exists: true, seeded: true, modeOk, canSeedFromKeychain: true, service: svc, path: tokenFile }
        }
      } catch {}
    }
  }
  return { ok: true, exists: false, seeded: false, path: tokenFile }
}

export function replaceBlock(text, block) {
  const s = text.indexOf(CLI_ENV_BEGIN)
  const e = text.indexOf(CLI_ENV_END)
  if (s >= 0 && e > s) {
    return text.slice(0, s) + block + text.slice(e + CLI_ENV_END.length)
  }
  const sep = text.endsWith('\n') || text === '' ? '' : '\n'
  return text + sep + block + '\n'
}

export function envStatus(cfg) {
  const port = cfg.divert?.port ?? 50100
  const want = envBlock(port)
  const wantWrap = wrapperBlock(port)
  const notes = []
  let pending = 0
  for (const p of rcFiles()) {
    const t = existsSync(p) ? stripBom(readFileSync(p, 'utf8')) : ''
    if (!t.includes(CLI_ENV_BEGIN)) { pending++; notes.push('env-missing ' + p); continue }
    const s = t.indexOf(CLI_ENV_BEGIN)
    const e = t.indexOf(CLI_ENV_END)
    const cur = e > s ? t.slice(s, e + CLI_ENV_END.length) : ''
    if (cur !== want) { pending++; notes.push('env-drift ' + p) }
  }
  for (const w of wrapperFiles()) {
    const t = existsSync(w) ? stripBom(readFileSync(w, 'utf8')) : ''
    if (!t.includes(WRAPPER_ENV_BEGIN)) { pending++; notes.push('wrapper-env-missing ' + w); continue }
    const s = t.indexOf(WRAPPER_ENV_BEGIN)
    const e = t.indexOf(WRAPPER_ENV_END)
    const cur = e > s ? t.slice(s, e + WRAPPER_ENV_END.length) : ''
    if (cur !== wantWrap) { pending++; notes.push('wrapper-env-drift ' + w) }
  }
  const oauth = ensureFileOAuthToken({ home: cfg?.home || HOME, apply: false })
  if (oauth.exists && oauth.modeOk === false) { pending++; notes.push('oauth-token-mode ' + oauth.path) }
  else if (!oauth.exists && oauth.canSeedFromKeychain) { pending++; notes.push('oauth-keychain-migrate ' + oauth.path) }
  return { pending, notes, port, block: want, oauth }
}

function applyEnv(cfg, { apply = false } = {}) {
  const port = cfg.divert?.port ?? 50100
  const block = envBlock(port)
  const wBlock = wrapperBlock(port)
  let changed = false
  for (const p of rcFiles()) {
    const before = existsSync(p) ? stripBom(readFileSync(p, 'utf8')) : ''
    const after = replaceBlock(before, block)
    if (before === after) { log.info('cli: env aligned ' + p); continue }
    log.info('cli: env write ' + p)
    if (apply) { atomicWrite(p, after); changed = true }
  }
  for (const w of wrapperFiles()) {
    const before = stripBom(readFileSync(w, 'utf8'))
    const after = injectWrapperBlock(before, wBlock)
    if (before === after) { log.info('cli: wrapper aligned ' + w); continue }
    log.info('cli: wrapper write ' + w)
    if (apply) {
      atomicWrite(w, after)
      try { chmodSync(w, 0o755) } catch {}
      changed = true
    }
  }
  const oauth = ensureFileOAuthToken({ home: cfg?.home || HOME, apply })
  if (oauth.seeded || oauth.modeFixed) changed = true
  if (oauth.seeded) {
    log.ok('cli: 已从钥匙串迁出 OAuth 凭据至本地文本 ' + oauth.path + ' (0600)')
  } else if (oauth.exists) {
    log.info('cli: 本地文本 OAuth 已就绪 ' + oauth.path + ' (0600)')
  }
  return { changed, block, oauth }
}

function removeEnv(cfg) {
  const out = []
  for (const p of rcFiles()) {
    if (!existsSync(p)) continue
    const t = stripBom(readFileSync(p, 'utf8'))
    const s = t.indexOf(CLI_ENV_BEGIN)
    const e = t.indexOf(CLI_ENV_END)
    if (s < 0 || e <= s) continue
    let next = t.slice(0, s).replace(/\n+$/, '\n') + t.slice(e + CLI_ENV_END.length).replace(/^\n+/, '\n')
    if (!next.endsWith('\n')) next += '\n'
    atomicWrite(p, next)
    out.push(p)
  }
  for (const w of wrapperFiles()) {
    if (!existsSync(w)) continue
    const t = stripBom(readFileSync(w, 'utf8'))
    const s = t.indexOf(WRAPPER_ENV_BEGIN)
    const e = t.indexOf(WRAPPER_ENV_END)
    if (s < 0 || e <= s) continue
    let next = t.slice(0, s) + t.slice(e + WRAPPER_ENV_END.length).replace(/^\n/, '')
    if (!next.endsWith('\n')) next += '\n'
    atomicWrite(w, next)
    try { chmodSync(w, 0o755) } catch {}
    out.push(w)
  }
  return out
}

// ── 活体自检：打完补丁的二进制还能跑 --version ─────────────────────────

export function stampCheck(binPath, { timeoutMs = 20000, cfg = null } = {}) {
  let target = binPath
  let cleanupPath = null
  if (IS_MAC) {
    try { chmodSync(binPath, 0o755) } catch {}
    // arm64 上改过字节的 Mach-O 直接执行会被 AMFI SIGKILL；签一次性副本跑 --version，不破坏 tmp 等长不变式
    cleanupPath = binPath + '.stamptest'
    try {
      copyFileSync(binPath, cleanupPath)
      chmodSync(cleanupPath, 0o755)
      const signed = adhocSignFile(cleanupPath, { cfg, allowAdhoc: true })
      if (!signed.ok) throw new Error(signed.err || 'stamp-sign-failed')
      target = cleanupPath
    } catch { cleanupPath = null; target = binPath }
  }
  try {
    const out = execFileSync(target, ['--version'], {
      encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: '1' },
    })
    const line = String(out || '').trim().split('\n')[0]
    return /^\d+\.\d+/.test(line) ? { ok: true, out: line } : { ok: false, err: 'unexpected-version-output:' + line.slice(0, 80) }
  } catch (e) {
    return { ok: false, err: String(e.stderr || e.message || e).slice(0, 200) }
  } finally {
    if (cleanupPath) { try { rmSync(cleanupPath, { force: true }) } catch {} }
  }
}

// ── 状态 / 安装 / 回滚 ─────────────────────────────────────────────────

/** 将历史 agy 薄脚本 + agy.real 双文件结构收敛回单一原厂 agy 二进制 */
export function consolidateSplitCli(cfg, { apply = false, marker = OWN_MARKER_DEFAULT, home = cfg?.home || HOME, pathEnv = process.env.PATH } = {}) {
  const targets = cliTargets({ home, pathEnv })
  const split = []
  for (const realBin of targets) {
    const isReal = IS_WIN ? /agy\.real(?:\.exe)?$/i.test(realBin) : realBin.endsWith('agy.real')
    if (!isReal) continue
    const singleBin = join(dirname(realBin), IS_WIN ? 'agy.exe' : 'agy')
    let canReplace = !existsSync(singleBin)
    if (!canReplace) {
      try {
        const lst = lstatSync(singleBin)
        if (lst.isFile() && !lst.isSymbolicLink() && lst.size <= 4096) {
          const txt = readFileSync(singleBin, 'utf8')
          if (txt.startsWith('#!/') && txt.includes('agy.real')) canReplace = true
        }
      } catch {}
    }
    if (!canReplace) continue
    split.push({ realBin, singleBin })
    if (!apply) continue
    const buf = readFileSync(realBin)
    if (buf.includes(Buffer.from(marker, 'utf8'))) {
      const r = restoreOriginal(cfg, realBin, marker)
      if (!r) throw new Error('no-original-for-' + realBin)
    }
    try { chmodSync(realBin, 0o755) } catch {}
    renameSync(realBin, singleBin)
    try { chmodSync(singleBin, 0o755) } catch {}
    if (IS_MAC && !hasValidCodeSignature(singleBin)) {
      adhocSignFile(singleBin, { cfg })
    }
    log.ok(`cli: 已将 ${realBin} 收敛还原为单文件 ${singleBin}`)
  }
  return split
}

export function status(cfg, { profile = null } = {}) {
  const notes = []
  let pending = 0
  const home = cfg?.home || HOME
  const targets = cliTargets({ home })
  if (!targets.length) return { layer: 'cli', pending: 0, notes: ['no-agy-binary'], targets: 0, env: envStatus(cfg) }
  const baseProf = profile || loadProfile(cfg).profile
  if (cfg?.cli?.patchBinary === false) {
    const marker = baseProf?.binary?.marker || OWN_MARKER_DEFAULT
    const split = consolidateSplitCli(cfg, { apply: false, marker, home })
    if (split.length) {
      pending += split.length
      for (const s of split) notes.push('wrapper-split ' + s.singleBin)
    }
    for (const p of targets) {
      try {
        const buf = readFileSync(p)
        const armored = buf.includes(Buffer.from(marker, 'utf8'))
          || Boolean(baseProf && verifyBinary(cfg, baseProf, { path: p }).armored)
        if (armored) { pending++; notes.push('should-unpatch ' + p) }
      } catch {
        pending++
        notes.push('unreadable ' + p)
      }
    }
    const env = envStatus(cfg)
    const filteredNotes = env.notes.filter((n) => !n.startsWith('wrapper-env-'))
    const envPending = filteredNotes.length
    pending += envPending
    notes.push(...filteredNotes)
    return { layer: 'cli', pending, notes, targets: targets.length, stockMode: true, wrappers: split.length, env: { ...env, pending: envPending, notes: filteredNotes } }
  }
  for (const p of targets) {
    let prof = baseProf
    if (!prof) {
      try { prof = pickProfile(cfg, readFileSync(p)).profile } catch {}
    }
    if (!prof) { pending++; notes.push('no-profile ' + p); continue }
    let v
    try { v = verifyBinary(cfg, prof, { path: p }) } catch (e) { pending++; notes.push('unreadable ' + p); continue }
    if (!v.armored) { pending++; notes.push('not-armored ' + p) }
    else if (!v.clean) { pending++; notes.push('residual:' + (v.reasons || []).slice(0, 2).join(',') + ' ' + p) }
    else if (!originalKeyFor(cfg, p)) { pending++; notes.push('no-original ' + p) }
  }
  const env = envStatus(cfg)
  pending += env.pending
  notes.push(...env.notes)
  return { layer: 'cli', pending, notes, targets: targets.length, env }
}

export function install(cfg, { apply = false, profile = null } = {}) {
  const home = cfg?.home || HOME
  let targets = cliTargets({ home })
  if (!targets.length) { log.info('cli: 未检测到 agy CLI 二进制，跳过'); return { changed: false, targets: 0 } }
  const baseProf = profile || loadProfile(cfg).profile
  const marker = baseProf?.binary?.marker || OWN_MARKER_DEFAULT
  let changed = false
  if (cfg?.cli?.patchBinary === false) {
    const split = consolidateSplitCli(cfg, { apply, marker, home })
    if (split.length && apply) changed = true
    targets = cliTargets({ home })
    for (const file of targets) {
      const buf = readFileSync(file)
      const armored = buf.includes(Buffer.from(marker, 'utf8'))
        || Boolean(baseProf && verifyBinary(cfg, baseProf, { path: file }).armored)
      if (!armored) {
        log.info('cli: 原厂未补丁单文件已就绪 (noop) ' + file)
        continue
      }
      if (!apply) { log.warn('cli: dry-run（待还原原厂 ' + file + '）'); continue }
      const r = restoreOriginal(cfg, file, marker)
      if (!r) {
        log.error('cli: 找不到原件还原 ' + file)
        return { changed, reason: 'no-original', targets: targets.length }
      }
      try { chmodSync(file, 0o755) } catch {}
      if (IS_MAC && !hasValidCodeSignature(file)) {
        const signed = adhocSignFile(file, { cfg })
        if (!signed.ok) return { changed, reason: 'sign-failed', targets: targets.length }
      }
      log.ok('cli: 已还原原厂未补丁 agy ' + file)
      changed = true
    }
    const er = applyEnv(cfg, { apply })
    if (er.changed) changed = true
    return { changed, targets: targets.length, stockMode: true }
  }
  for (const file of targets) {
    let buf = readFileSync(file)
    const activeProf = baseProf || pickProfile(cfg, buf).profile
    if (!activeProf) { log.error('cli: 没有对 ' + file + ' 覆盖够的画像（no-profile）'); return { changed, reason: 'no-reanchor', targets: targets.length } }
    let v = verifyBinary(cfg, activeProf, { path: file })
    if (v.armored && v.clean) {
      if (!originalKeyFor(cfg, file)) {
        log.warn('cli: ' + file + ' 已装甲但原件库缺原件，跳过（先回滚或补原件）')
        return { changed, reason: 'no-original', targets: targets.length }
      }
      log.info('cli: already armored & clean (noop) ' + file)
      continue
    }

    // 半打状态：先还原原件再重打
    let origKey = originalKeyFor(cfg, file)
    if (v.armored && !v.clean) {
      log.warn('cli: 已装甲但有残留，先还原原件再重打 ' + file)
      const orig = origKey ? getOriginal(cfg, origKey) : null
      if (!orig) { log.error('cli: 找不到原件，先 rollback --layer=cli'); return { changed, reason: 'no-original', targets: targets.length } }
      if (apply) {
        atomicWrite(file, orig.buf)
        try { chmodSync(file, 0o755) } catch {}
        if (IS_MAC) adhocSignFile(file, { cfg })
        buf = orig.buf
        v = verifyBinary(cfg, activeProf, { path: file })
      } else buf = orig.buf
    }

    const pk = activeProf ? { ok: true, profile: activeProf, version: activeProf.hostVersion || 'given', plan: planEdits(buf, activeProf), coverage: 1 } : pickProfile(cfg, buf)
    if (!pk.ok) { log.error('cli: 没有对 ' + file + ' 覆盖够的画像（' + pk.error + '）'); return { changed, reason: 'no-reanchor', targets: targets.length } }
    const prof = pk.profile
    const plan = pk.plan
    if (!plan.total || plan.accomplished / plan.total < 0.9) {
      log.error('cli: 锚点覆盖不足 ' + plan.accomplished + '/' + plan.total + ' ' + file)
      return { changed, reason: 'anchor-coverage', targets: targets.length }
    }

    const gd = guidelineEdits(buf)
    const rn = renameEdits(buf)
    const merged = resolveOverlaps([...plan.edits, ...gd.edits, ...rn.edits])
    plan.edits = merged.edits
    plan.report.overlapsDropped += merged.dropped
    plan.report.overlapsClipped += merged.clipped
    log.info(`cli: ${file}  profile=${pk.version}  锚点=${plan.accomplished}/${plan.total}  block=${plan.report.block.ok ? 'fit ' + plan.report.block.span + 'B' : plan.report.block.why}`)
    log.info(`cli: 条文 句=${gd.edits.length} 改名=${rn.edits.length} 句级=${plan.report.sentences} 固定串=${plan.report.fixed} 行级=${plan.report.line} 合计=${plan.edits.length}`)
    if (!plan.edits.length) { log.error('cli: 没有可打的编辑 ' + file); return { changed, reason: 'no-edits', targets: targets.length } }
    if (!apply) { log.warn('cli: dry-run（待补丁 ' + plan.edits.length + ' 处）'); continue }

    const { out, applied, unfit } = applyEdits(buf, plan.edits)
    if (unfit) log.warn('cli: 裁齐后放不下 ' + unfit + ' 条')
    const gdScan = scanGuidelines(out)
    if (!gdScan.clean) log.warn('cli: 条文残留 ' + JSON.stringify(gdScan.sentencesLeft))
    const d = diffRanges(buf, out)
    if (!d.sameLength) { log.error('cli: 长度变了（等长不变式破了）'); return { changed, reason: 'length-changed', targets: targets.length } }
    const outside = changesWithin(d, plan.edits)
    if (outside.length) log.warn('cli: 改了计划外区间 ' + outside.length + ' 处')

    const tmp = file + '.armor-new'
    writeFileSync(tmp, out)
    chmodSync(tmp, 0o755)
    const st = stampCheck(tmp, { cfg })
    if (!st.ok) {
      log.error('cli: --version 自检失败，不替换 ' + file + '：' + st.err)
      try { rmSync(tmp, { force: true }) } catch {}
      return { changed, reason: 'stamp-failed', targets: targets.length }
    }
    log.ok('cli: --version 自检通过（' + st.out + '）')

    if (!v.armored) {
      refreshStaleOriginal(cfg, file, marker)
      origKey = saveOriginal(cfg, file, buf, { why: 'pre-cli-binary' }).key
    }
    let how = 'renamed'
    try { renameSync(tmp, file) } catch {
      try { writeFileSync(file, out); rmSync(tmp, { force: true }); how = 'copied' } catch { how = 'locked' }
    }
    if (how === 'locked') { log.error('cli: 写不进去 ' + file); return { changed, reason: 'locked', targets: targets.length } }
    log.ok(`cli: 已写入（${how}），${applied} 处 / ${d.bytes} 字节 ` + file)

    const vv = verifyBinary(cfg, prof, { path: file })
    if (!vv.clean) {
      log.error('cli: verify 不过 —— 自动还原。' + vv.reasons.join(', '))
      const orig = origKey ? getOriginal(cfg, origKey) : null
      if (orig) { atomicWrite(file, orig.buf); chmodSync(file, 0o755); if (IS_MAC) adhocSignFile(file, { cfg }); log.warn('cli: 已回滚到原件') }
      return { changed, reason: 'verify-failed', reasons: vv.reasons, targets: targets.length }
    }
    if (IS_MAC) {
      const signed = adhocSignFile(file, { cfg })
      if (!signed.ok) {
        log.error('cli: macOS 签名失败，回滚原件：' + signed.err)
        const orig = origKey ? getOriginal(cfg, origKey) : null
        if (orig) { atomicWrite(file, orig.buf); try { chmodSync(file, 0o755) } catch {} ; adhocSignFile(file, { cfg }) }
        return { changed, reason: 'sign-failed', targets: targets.length }
      }
    }
    changed = true
  }

  const er = applyEnv(cfg, { apply })
  if (er.changed) changed = true
  return { changed, targets: targets.length }
}

export function rollback(cfg, profile = null) {
  const marker = profile?.binary?.marker || OWN_MARKER_DEFAULT
  const out = []
  for (const file of cliTargets()) {
    let buf = null
    try { buf = readFileSync(file) } catch { continue }
    if (!buf.includes(Buffer.from(marker, 'utf8'))) { out.push({ file, skipped: 'not-armored' }); continue }
    const r = restoreOriginal(cfg, file, marker)
    if (r) {
      try { chmodSync(file, 0o755) } catch {}
      if (IS_MAC && !hasValidCodeSignature(file)) {
        const s = adhocSignFile(file, { cfg })
        if (!s.ok) { out.push({ file, restored: false, reason: 'sign-failed:' + s.err }); continue }
      }
      out.push({ file, restored: true })
    } else out.push({ file, restored: false, reason: 'no-original' })
  }
  const env = removeEnv(cfg)
  return { targets: out, env, restored: out.some((o) => o.restored) }
}

export function verify(cfg, profile = null) {
  const home = cfg?.home || HOME
  const targets = cliTargets({ home })
  if (!targets.length) return { clean: true, targets: 0, env: { pending: 0, notes: [] }, rows: [] }
  const baseProf = profile || loadProfile(cfg).profile
  if (cfg?.cli?.patchBinary === false) {
    const marker = baseProf?.binary?.marker || OWN_MARKER_DEFAULT
    const split = consolidateSplitCli(cfg, { apply: false, marker, home })
    const rows = targets.map((file) => {
      const buf = readFileSync(file)
      const armored = buf.includes(Buffer.from(marker, 'utf8'))
        || Boolean(baseProf && verifyBinary(cfg, baseProf, { path: file }).armored)
      let runnable = true
      try {
        const out = execFileSync(file, ['--version'], {
          encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: '1' },
        })
        runnable = /^\d+\.\d+/.test(String(out || '').trim().split('\n')[0])
      } catch { runnable = false }
      const reasons = []
      if (armored) reasons.push('still-armored')
      if (!runnable) reasons.push('version-check-failed')
      if (IS_MAC && !hasValidCodeSignature(file)) reasons.push('invalid-signature')
      return { file, clean: !armored && runnable && reasons.length === 0, armored, stock: !armored, reasons }
    })
    const rawEnv = envStatus(cfg)
    const filteredNotes = rawEnv.notes.filter((n) => !n.startsWith('wrapper-env-'))
    const env = { ...rawEnv, pending: filteredNotes.length, notes: filteredNotes }
    const reasons = [
      ...split.map((s) => 'wrapper-split:' + s.singleBin),
      ...rows.flatMap((r) => r.reasons),
    ]
    const clean = split.length === 0 && rows.every((r) => r.clean) && env.pending === 0
    return { clean, stockMode: true, wrappers: split.length, targets: targets.length, rows, env, reasons }
  }
  const rows = targets.map((file) => {
    let prof = baseProf
    if (!prof) {
      try { prof = pickProfile(cfg, readFileSync(file)).profile } catch {}
    }
    if (!prof) return { file, clean: false, armored: false, hasOrig: Boolean(originalKeyFor(cfg, file)), reasons: ['no-profile'] }
    const v = verifyBinary(cfg, prof, { path: file })
    return { file, clean: v.clean, armored: v.armored, hasOrig: Boolean(originalKeyFor(cfg, file)), reasons: v.reasons }
  })
  const env = envStatus(cfg)
  const clean = rows.every((r) => r.clean && r.hasOrig && r.armored) && env.pending === 0
  return { clean, targets: targets.length, rows, env, reasons: rows.flatMap((r) => r.reasons) }
}
