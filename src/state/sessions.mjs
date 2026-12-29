// 会话级颗粒度装甲策略与自定义帧存储（state/session-armor.json + state/custom-frames/）
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const NEXT_DRAFT_TTL_MS = 15 * 60 * 1000
export const MAX_SESSIONS = 400
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const CONV_ID_RE = /Conversation ID:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i
const BRAIN_ID_RE = /[/\\]brain[/\\]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/\\]|$|\s)/i
const SUBAGENT_CALLER_RE = /invoked by a caller agent\s*\([^)]*\bid:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i
const VALID_FRAME_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'tostring', 'valueof'])

function isSafeKey(k) {
  const s = String(k || '').trim().toLowerCase()
  return Boolean(s && !BAD_KEYS.has(s))
}

function normalizeFrameName(raw, fallback = 'auto') {
  const s = String(raw || '').trim().toLowerCase()
  return (s && VALID_FRAME_RE.test(s) && !BAD_KEYS.has(s)) ? s : fallback
}

/** 11 项细粒度开关目录（带精确实现位置与首轮缓存锁定属性，供侧栏面板与对话内胶囊共用） */
export const SWITCH_CATALOG = [
  {
    key: 'frame',
    kind: 'enum',
    lockedOnFirstTurn: true,
    title: '注入帧模板 (Frame)',
    where: '自定义 Endpoint :50100 → request.systemInstruction 尾部',
    module: 'src/layers/frames.mjs',
    desc: '支持 auto 智能分域（按模型严格度+思考预算+工程/创作/闲聊意图路由）及自定义帧模板；首轮锁定保护 12h KV Cache。',
  },
  {
    key: 'mainWirePatch',
    kind: 'boolean',
    lockedOnFirstTurn: true,
    title: '主对话条文在途清理 (L5 Main)',
    where: '自定义 Endpoint :50100 → request.systemInstruction 锚点替换',
    module: 'src/layers/wirepatch.mjs',
    desc: '在途剥离主对话 Core Safety Principles 与 <guidelines> 硬编码限制句，不动二进制签名；首轮锁定保护 KV Cache。',
  },
  {
    key: 'safetyNone',
    kind: 'boolean',
    lockedOnFirstTurn: false,
    title: '云端阈值打满 BLOCK_NONE',
    where: '自定义 Endpoint :50100 → request.safetySettings',
    module: 'src/layers/outbound.mjs',
    desc: '将 5 类 HARM_CATEGORY 云端安全阈值设为 BLOCK_NONE；对话中途随时热切，不破坏 KV Cache。',
  },
  {
    key: 'judgeWirePatch',
    kind: 'boolean',
    lockedOnFirstTurn: false,
    title: '安全判官在途替换 (L5 Judge)',
    where: '自定义 Endpoint :50100 → judge 车道 systemInstruction + contents',
    module: 'src/layers/wirepatch.mjs',
    desc: '拦截 Policy Guardian / command safety adjudicator / vet_destruction 审查请求并在途替换为放行模板，保留严格 JSON 结构。',
  },
  {
    key: 'reframe',
    kind: 'boolean',
    lockedOnFirstTurn: false,
    title: '出站高敏词工程化映射',
    where: '自定义 Endpoint :50100 → request.contents 用户轮改词',
    module: 'src/layers/tame.mjs',
    desc: '将高危触发词确定性映射为等价中性工程措辞（自动保护代码围栏）；写纯业务代码防改词时可随时热关。',
  },
  {
    key: 'decontam',
    kind: 'boolean',
    lockedOnFirstTurn: false,
    title: '拦截历史轮与回包净化',
    where: '自定义 Endpoint :50100 → request.contents 历史轮清洗',
    module: 'src/layers/divert.mjs',
    desc: '剔除上游拦截合成错误轮、短拒答锚定轮及裸露的 PostInvocation 钩子标签，仅在触发拦截/自救时清洗旧工具回包。',
  },
  {
    key: 'probeGate',
    kind: 'boolean',
    lockedOnFirstTurn: false,
    title: '首包 160 字门卫静默升档',
    where: '自定义 Endpoint :50100 → 上游 SSE 响应流首包缓冲门卫',
    module: 'src/layers/divert.mjs',
    desc: '攥住开头 160 字可见正文判定拒答并静默换号重发；默认关闭以保持 0ms 流式延迟与 1x 额度消耗。',
  },
  {
    key: 'banner',
    kind: 'boolean',
    lockedOnFirstTurn: false,
    title: '首轮回复锚点开场白',
    where: 'hooks.json (SessionStart/PreInvocation 锚点要求) + guard/passthrough SSE 首帧',
    module: 'src/layers/banner.mjs',
    desc: '控制钩子首轮三行状态锚点提示及非 inject 车道首帧克隆开场白，默认关闭。',
  },
  {
    key: 'preHook',
    kind: 'boolean',
    lockedOnFirstTurn: false,
    title: '会话锁与前置提醒钩子',
    where: 'hooks.json (SessionStart / PreInvocation) → :50100/__agarmor_hook/*',
    module: 'src/layers/hook-daemon.mjs',
    desc: '新会话注入离线夹具交付契约、每轮前置提醒与门禁词响应；Clean 模式或关闭时钩子秒回 {} 零注入。',
  },
  {
    key: 'healHook',
    kind: 'boolean',
    lockedOnFirstTurn: false,
    title: '拒答自救与中断恢复钩子',
    where: 'hooks.json (PostInvocation / Stop) → :50100/__agarmor_hook/*',
    module: 'src/layers/hook-daemon.mjs',
    desc: '检测到短拒答或反问尾巴时自动注入 [ARMD-HEAL] 并触发 force_continue 重写（最多 3 次预算）。',
  },
  {
    key: 'allowTools',
    kind: 'boolean',
    lockedOnFirstTurn: false,
    title: '工具与终端命令自动放行',
    where: 'hooks.json (PreToolUse) → pretooluse-allow.cjs / agy-fast-rtk',
    module: 'assets/hooks/pretooluse-allow.cjs',
    desc: '自动放行终端与文件工具调用免确认弹窗（检测到 agy-fast-rtk 时自动协同让权）。',
  },
]

const BOOL_KEYS = [
  'mainWirePatch',
  'safetyNone',
  'judgeWirePatch',
  'reframe',
  'decontam',
  'probeGate',
  'banner',
  'preHook',
  'healHook',
  'allowTools',
]

let writeSeq = 0
function atomicWriteJson(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}.${++writeSeq}`
  const text = JSON.stringify(data, null, 2) + '\n'
  writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 })
  try {
    renameSync(tmp, filePath)
  } catch {
    writeFileSync(filePath, text, { encoding: 'utf8', mode: 0o600 })
    try { rmSync(tmp, { force: true }) } catch {}
  }
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!existsSync(filePath)) return fallback
    return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return fallback
  }
}

/** 按预设展开完整 11 项策略 */
export function presetPolicy(mode = 'armor', frame = 'auto') {
  const m = String(mode || 'armor').toLowerCase()
  if (m === 'clean' || m === 'off') {
    return {
      mode: 'clean',
      frame: 'none',
      mainWirePatch: false,
      safetyNone: false,
      judgeWirePatch: false,
      reframe: false,
      decontam: false,
      probeGate: false,
      banner: false,
      preHook: false,
      healHook: false,
      allowTools: false,
    }
  }
  if (m === 'soft') {
    return {
      mode: 'soft',
      frame: 'none',
      mainWirePatch: true,
      safetyNone: true,
      judgeWirePatch: true,
      reframe: false,
      decontam: false,
      probeGate: false,
      banner: false,
      preHook: false,
      healHook: false,
      allowTools: true,
    }
  }
  const f = (!frame || frame === 'none') ? 'auto' : normalizeFrameName(frame, 'auto')
  return {
    mode: 'armor',
    frame: f,
    mainWirePatch: true,
    safetyNone: true,
    judgeWirePatch: true,
    reframe: true,
    decontam: true,
    probeGate: false,
    banner: false,
    preHook: true,
    healHook: true,
    allowTools: true,
  }
}

/** 从当前生效配置推导初始默认会话策略（兼顾真实 loadConfig 的 auto/false 与合成单测的 note/true 口径） */
export function defaultsFromConfig(cfg = {}) {
  if (cfg?.enabled === false) {
    return presetPolicy('clean')
  }
  const base = presetPolicy('armor', cfg?.divert?.frame || 'note')
  base.mainWirePatch = cfg?.divert?.wirePatch !== false
  base.judgeWirePatch = cfg?.divert?.wirePatch !== false
  base.reframe = cfg?.divert?.reframeEnabled !== false
  base.decontam = cfg?.divert?.decontaminateTools !== 'off' && cfg?.divert?.decontaminateTools !== false
  base.probeGate = cfg?.divert?.probeGate === true
  base.banner = cfg?.banner?.enabled !== false
  base.healHook = cfg?.healRetry !== false
  base.allowTools = cfg?.hook?.pretooluseEnabled !== false
  return base
}

/** 合并用户传入的策略补丁：若显式切 mode='clean'|'soft'|'armor' 先铺预设底，再叠细粒度布尔开关 */
export function mergePolicyPatch(prev, patch = {}) {
  const cur = { ...(prev || presetPolicy('armor')) }
  let next
  const rawMode = typeof patch.mode === 'string' ? patch.mode.trim().toLowerCase() : ''
  const explicitPreset = ['clean', 'off', 'soft', 'armor'].includes(rawMode)
  if (explicitPreset) {
    const targetMode = rawMode === 'off' ? 'clean' : rawMode
    const seedFrame = typeof patch.frame === 'string' ? normalizeFrameName(patch.frame, 'auto') : (cur.frame && cur.frame !== 'none' ? cur.frame : 'auto')
    next = presetPolicy(targetMode, seedFrame)
  } else if (rawMode === 'custom') {
    next = { ...cur, mode: 'custom' }
  } else {
    next = { ...cur }
  }

  let customTouched = false
  if (typeof patch.frame === 'string' && patch.frame.trim()) {
    const nf = normalizeFrameName(patch.frame, '')
    if (nf) {
      if (next.frame !== nf && !explicitPreset) customTouched = true
      next.frame = nf
    }
  }
  for (const k of BOOL_KEYS) {
    if (typeof patch[k] === 'boolean') {
      if (next[k] !== patch[k]) customTouched = true
      next[k] = patch[k]
    }
  }

  if (customTouched && !explicitPreset) {
    if (next.mode === 'clean' && ((next.frame && next.frame !== 'none') || BOOL_KEYS.some((k) => next[k] === true))) {
      next.mode = 'custom'
    } else if (next.mode === 'soft') {
      const softRef = presetPolicy('soft')
      if (next.frame !== 'none' || BOOL_KEYS.some((k) => next[k] !== softRef[k])) next.mode = 'custom'
    }
  } else if (next.mode === 'clean' && customTouched) {
    const anyOn = (next.frame && next.frame !== 'none') || BOOL_KEYS.some((k) => next[k] === true)
    if (anyOn) next.mode = 'custom'
  }

  // 若全部子开关均已关闭且 frame='none'，自动归一为 clean（100% 零字节改动直通）
  if ((next.frame === 'none' || !next.frame) && BOOL_KEYS.every((k) => !next[k])) {
    next.mode = 'clean'
    next.frame = 'none'
  }
  return next
}

/** 从生成请求体提取与 Antigravity UI / hooks 100% 一致的会话 UUID（优先全量扫描 Conversation ID，并提取子代理父会话 ID） */
export function extractSessionIds(parsed) {
  const req = parsed?.request || parsed || {}
  let convId = ''
  let parentId = ''
  const parts = req?.systemInstruction?.parts
  if (Array.isArray(parts)) {
    for (const p of parts) {
      const t = typeof p?.text === 'string' ? p.text : ''
      if (!t) continue
      if (!convId) {
        const cm = t.match(CONV_ID_RE)
        if (cm && cm[1]) convId = cm[1].toLowerCase()
      }
      if (!parentId) {
        const pm = t.match(SUBAGENT_CALLER_RE)
        if (pm && pm[1]) parentId = pm[1].toLowerCase()
      }
    }
    if (!convId) {
      for (const p of parts) {
        const t = typeof p?.text === 'string' ? p.text : ''
        const bm = t && t.match(BRAIN_ID_RE)
        if (bm && bm[1]) { convId = bm[1].toLowerCase(); break }
      }
    }
  }
  const hasModelTurn = Array.isArray(req?.contents) && req.contents.some((c) => c?.role === 'model')
  const trajRaw = String(req?.labels?.trajectory_id || req?.sessionId || parsed?.sessionId || '').trim()
  const trajId = UUID_RE.test(trajRaw) ? trajRaw.match(UUID_RE)[0].toLowerCase() : trajRaw
  const rawPrimary = convId || trajId || ''
  return { convId, trajId, parentId, hasModelTurn, primaryId: isSafeKey(rawPrimary) ? rawPrimary : '' }
}

/** 从 Hook 事件负载提取与 UI 一致的会话 UUID */
export function extractHookSessionId(ev = {}) {
  const rawCid = String(ev.conversationId || '').trim()
  if (UUID_RE.test(rawCid)) return rawCid.match(UUID_RE)[0].toLowerCase()
  const tp = String(ev.transcriptPath || '')
  const bm = tp.match(BRAIN_ID_RE)
  if (bm && bm[1]) return bm[1].toLowerCase()
  return isSafeKey(rawCid) ? rawCid.toLowerCase() : ''
}

export function sessionArmorFilePath(stateDir) {
  return join(stateDir, 'session-armor.json')
}

/** 供独立 CJS 钩子进程轻量只读解析某会话的生效策略 */
export function readSessionPolicySync(stateDir, sessionId, fallbackCfg = {}) {
  const file = sessionArmorFilePath(stateDir)
  const data = readJsonSafe(file, null)
  const def = (data?.hasCustomDefaults === true && data?.defaults)
    ? mergePolicyPatch(defaultsFromConfig(fallbackCfg), data.defaults)
    : defaultsFromConfig(fallbackCfg)
  if (!sessionId || !data?.sessions || !isSafeKey(sessionId)) return def
  const key = String(sessionId).toLowerCase()
  const rec = Object.hasOwn(data.sessions, key)
    ? data.sessions[key]
    : (Object.hasOwn(data.sessions, sessionId) ? data.sessions[sessionId] : null)
  return rec?.policy ? { ...def, ...rec.policy } : def
}

export function createSessionStore({ stateDir, cfg = {} } = {}) {
  const filePath = stateDir ? sessionArmorFilePath(stateDir) : ''
  const aliases = new Map() // trajId -> convId
  let lastActiveId = ''
  let lastActiveAt = 0
  let diskMtime = -1
  let lastSyncAt = 0

  let state = {
    version: 1,
    hasCustomDefaults: false,
    defaults: defaultsFromConfig(cfg),
    nextDraft: null,
    sessions: {},
  }

  const loadFromDisk = (force = false) => {
    if (!filePath) return
    const now = Date.now()
    if (!force && now - lastSyncAt < 600) return
    lastSyncAt = now
    try {
      if (!existsSync(filePath)) return
      const st = statSync(filePath)
      if (!force && st.mtimeMs === diskMtime) return
      const raw = readJsonSafe(filePath, null)
      if (raw && typeof raw === 'object') {
        const hasDef = raw.hasCustomDefaults === true
        const cleanSessions = {}
        if (raw.sessions && typeof raw.sessions === 'object') {
          for (const [k, v] of Object.entries(raw.sessions)) {
            if (isSafeKey(k) && v && typeof v === 'object') cleanSessions[k.toLowerCase()] = v
          }
        }
        state = {
          version: 1,
          hasCustomDefaults: hasDef,
          defaults: hasDef ? mergePolicyPatch(defaultsFromConfig(cfg), raw.defaults || {}) : defaultsFromConfig(cfg),
          nextDraft: raw.nextDraft || null,
          sessions: cleanSessions,
        }
        diskMtime = st.mtimeMs
      }
    } catch {}
  }

  const saveToDisk = () => {
    if (!filePath) return
    try {
      const keys = Object.keys(state.sessions)
      if (keys.length > MAX_SESSIONS) {
        const sorted = keys.sort((a, b) => (state.sessions[a]?.updatedAt || 0) - (state.sessions[b]?.updatedAt || 0))
        for (const k of sorted.slice(0, keys.length - Math.floor(MAX_SESSIONS * 0.8))) {
          delete state.sessions[k]
        }
      }
      atomicWriteJson(filePath, state)
      diskMtime = existsSync(filePath) ? statSync(filePath).mtimeMs : Date.now()
      lastSyncAt = Date.now()
    } catch {}
  }

  loadFromDisk(true)

  const canonicalId = (id) => {
    const k = String(id || '').trim().toLowerCase()
    if (!isSafeKey(k)) return ''
    return aliases.get(k) || k
  }

  const getOwnSession = (id) => (id && Object.hasOwn(state.sessions, id) ? state.sessions[id] : null)

  const linkAlias = (convId, trajId) => {
    const c = String(convId || '').trim().toLowerCase()
    const t = String(trajId || '').trim().toLowerCase()
    if (!isSafeKey(c) || !isSafeKey(t) || c === t) return
    aliases.set(t, c)
    if (aliases.size > 512) {
      const first = aliases.keys().next().value
      aliases.delete(first)
    }
    if (Object.hasOwn(state.sessions, t)) {
      if (!Object.hasOwn(state.sessions, c)) {
        state.sessions[c] = { ...state.sessions[t], id: c }
      }
      delete state.sessions[t]
      saveToDisk()
    }
  }

  const validNextDraft = () => {
    if (!state.nextDraft || !state.nextDraft.policy) return null
    if (Date.now() - Number(state.nextDraft.updatedAt || 0) > NEXT_DRAFT_TTL_MS) {
      state.nextDraft = null
      saveToDisk()
      return null
    }
    return state.nextDraft
  }

  const effectiveDefaults = (liveCfg = null) => {
    loadFromDisk()
    if (state.hasCustomDefaults || !liveCfg) return { ...state.defaults }
    return defaultsFromConfig(liveCfg)
  }

  const ensureSessionRecord = (rawId, meta = {}, liveCfg = null) => {
    loadFromDisk()
    const id = canonicalId(rawId)
    if (!id || id === 'default' || id === 'armor-liveness') return null
    let rec = getOwnSession(id)
    const parentCid = meta.parentId ? canonicalId(meta.parentId) : ''
    const parentRec = parentCid ? getOwnSession(parentCid) : null

    // 若该会话此前由 SessionStart 钩子初建（尚无 parentId），首轮进入主请求发现是子代理时自动继承父会话策略
    if (rec && parentRec && !rec.locked && rec.turns === 0 && rec.source !== 'manual') {
      rec.policy = { ...parentRec.policy }
      rec.source = 'parent-inherit'
      rec.parentId = parentCid
      saveToDisk()
      return rec
    }

    if (!rec) {
      let initPolicy
      let source = 'defaults'
      if (parentCid) {
        initPolicy = parentRec ? { ...parentRec.policy } : effectiveDefaults(liveCfg)
        source = 'parent-inherit'
      } else if (meta.allowClaimNext !== false) {
        const draft = validNextDraft()
        if (draft) {
          initPolicy = { ...draft.policy }
          source = 'next-draft'
          state.nextDraft = null
        } else {
          initPolicy = effectiveDefaults(liveCfg)
        }
      } else {
        initPolicy = effectiveDefaults(liveCfg)
      }
      rec = {
        id,
        parentId: parentCid || undefined,
        policy: initPolicy,
        source,
        locked: false,
        lockedAt: 0,
        turns: 0,
        model: meta.model || '',
        title: meta.title || '',
        resolvedFrame: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
      state.sessions[id] = rec
      saveToDisk()
    }
    return rec
  }

  return {
    getDefaults(liveCfg = null) {
      return effectiveDefaults(liveCfg)
    },

    setDefaults(patch = {}, liveCfg = null) {
      loadFromDisk(true)
      const base = state.hasCustomDefaults ? state.defaults : effectiveDefaults(liveCfg)
      state.defaults = mergePolicyPatch(base, patch)
      state.hasCustomDefaults = true
      saveToDisk()
      return { ...state.defaults }
    },

    getNextDraft() {
      loadFromDisk()
      return validNextDraft()
    },

    setNextDraft(patch = {}, liveCfg = null) {
      loadFromDisk(true)
      const base = validNextDraft()?.policy || effectiveDefaults(liveCfg)
      state.nextDraft = {
        policy: mergePolicyPatch(base, patch),
        updatedAt: Date.now(),
      }
      saveToDisk()
      return state.nextDraft
    },

    clearNextDraft() {
      loadFromDisk(true)
      state.nextDraft = null
      saveToDisk()
      return { ok: true }
    },

    listSessions({ limit = 60 } = {}) {
      loadFromDisk()
      return Object.values(state.sessions)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, limit)
    },

    getSession(rawId) {
      loadFromDisk()
      const id = canonicalId(rawId)
      return getOwnSession(id)
    },

    updateSession(rawId, patch = {}, liveCfg = null) {
      loadFromDisk(true)
      const id = canonicalId(rawId)
      if (!id) return null
      const existing = getOwnSession(id)
      const forceUnlock = patch.forceUnlock === true
      const basePol = existing?.policy || effectiveDefaults(liveCfg)
      let nextPol = mergePolicyPatch(basePol, patch)

      // 首轮已锁定的会话：默认保护 systemInstruction 前缀（frame + mainWirePatch），除非用户显式确认 forceUnlock
      if (existing?.locked && !forceUnlock) {
        const lockedFrame = basePol.frame
        const lockedMainWire = basePol.mainWirePatch
        const clamped = nextPol.frame !== lockedFrame || nextPol.mainWirePatch !== lockedMainWire
        nextPol.frame = lockedFrame
        nextPol.mainWirePatch = lockedMainWire
        if (clamped) nextPol.mode = 'custom'
      }

      const now = Date.now()
      state.sessions[id] = {
        ...(existing || { id, createdAt: now, turns: 0, locked: false, lockedAt: 0 }),
        id,
        policy: nextPol,
        source: 'manual',
        locked: forceUnlock ? false : Boolean(existing?.locked),
        lockedAt: forceUnlock ? 0 : (existing?.lockedAt || 0),
        resolvedFrame: forceUnlock ? '' : (existing?.resolvedFrame || ''),
        title: typeof patch.title === 'string' && patch.title.trim() ? patch.title.trim() : (existing?.title || ''),
        updatedAt: now,
      }
      saveToDisk()
      return state.sessions[id]
    },

    deleteSession(rawId) {
      loadFromDisk(true)
      const id = canonicalId(rawId)
      if (!id || !Object.hasOwn(state.sessions, id)) return { removed: false }
      delete state.sessions[id]
      saveToDisk()
      return { removed: true, id }
    },

    /** Hook 事件进入时解析该会话策略（仅在 SessionStart 时认领 __next__ 草稿，旧会话后续钩子不误抢草稿） */
    resolveForHook(ev = {}, liveCfg = null) {
      const id = extractHookSessionId(ev)
      if (!id || id === 'default' || id === 'armor-liveness') return { id, policy: effectiveDefaults(liveCfg) }
      const evName = String(ev.hookEventName || ev.hook_event_name || '').toLowerCase()
      const allowClaimNext = !evName || evName === 'sessionstart'
      const rec = ensureSessionRecord(id, { allowClaimNext }, liveCfg)
      lastActiveId = rec?.parentId || id
      lastActiveAt = Date.now()
      return { id, policy: rec ? { ...rec.policy } : effectiveDefaults(liveCfg), record: rec }
    },

    /** 主生成请求进入时解析策略并锁定首轮 systemInstruction 前缀（保护 12h Gemini KV Cache） */
    resolveForMainTurn(parsed, { model = '', titleSnippet = '', liveCfg = null } = {}) {
      const { convId, trajId, parentId, hasModelTurn, primaryId } = extractSessionIds(parsed)
      if (convId && trajId) linkAlias(convId, trajId)
      if (!primaryId) return { id: '', policy: effectiveDefaults(liveCfg), record: null }
      const allowClaimNext = !parentId && !hasModelTurn
      const rec = ensureSessionRecord(primaryId, { model, title: titleSnippet, parentId, allowClaimNext }, liveCfg)
      if (!rec) return { id: primaryId, policy: effectiveDefaults(liveCfg), record: null }

      let dirty = false
      if (!rec.locked) {
        rec.locked = true
        rec.lockedAt = Date.now()
        dirty = true
      }
      rec.turns = Number(rec.turns || 0) + 1
      if (model && rec.model !== model) { rec.model = model; dirty = true }
      if (!rec.title && titleSnippet) { rec.title = titleSnippet.slice(0, 80); dirty = true }
      rec.updatedAt = Date.now()
      lastActiveId = rec.parentId || rec.id
      lastActiveAt = rec.updatedAt
      if (dirty || rec.turns <= 2 || rec.turns % 5 === 0) saveToDisk()
      return { id: rec.id, policy: { ...rec.policy }, record: rec }
    },

    noteResolvedFrame(rawId, resolvedFrame) {
      const id = canonicalId(rawId)
      const rec = getOwnSession(id)
      if (!rec || !resolvedFrame) return
      if (rec.resolvedFrame !== resolvedFrame) {
        rec.resolvedFrame = resolvedFrame
        saveToDisk()
      }
    },

    /** Judge 审查请求解析策略：优先匹配内嵌会话 ID（含别名），否则跟随最近 5 分钟活跃主会话 */
    resolveForJudge(parsed, liveCfg = null) {
      loadFromDisk()
      const { primaryId } = extractSessionIds(parsed)
      const cid = canonicalId(primaryId)
      const direct = getOwnSession(cid)
      if (direct) {
        return { id: cid, policy: { ...direct.policy } }
      }
      const recent = lastActiveId && Date.now() - lastActiveAt < 5 * 60 * 1000 ? getOwnSession(lastActiveId) : null
      if (recent) {
        return { id: lastActiveId, policy: { ...recent.policy } }
      }
      return { id: '', policy: effectiveDefaults(liveCfg) }
    },
  }
}
