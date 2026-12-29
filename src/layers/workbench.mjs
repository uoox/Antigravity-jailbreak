// 工作台原生 UI 增强层（app.asar /dist/main.js 渲染进程注入）：
//   1) JJJ 风格宽热区横线轮次导航（替换对话左侧极难点击的 6px 小圆点，完整保留原生悬停预览与滚动居中计算）
//   2) 输入框模型选择器旁原生 Armor / Frame 胶囊与 11 项颗粒度开关浮层（按会话实时同步 :50100/__agarmor_api/*）
import { readEntry } from '../host/asar/read.mjs'
import { sha16 } from '../util/fs.mjs'

export const WB_MARK = '/* agarmor-workbench v1 */'
export const OLD_WB_MARKS = [WB_MARK]
export const TARGET_ENTRY = '/dist/main.js'
export const HUB_RE = '^https?:\\/\\/127\\.0\\.0\\.1'

export function workbenchJs({ port = 50100 } = {}) {
  const apiBase = `http://127.0.0.1:${Number(port) || 50100}/__agarmor_api`
  return `(() => {
  const WB_VER = 2
  const API = ${JSON.stringify(apiBase)}

  const injectStyles = () => {
    try {
      let st = document.getElementById('agarmor-workbench-style')
      if (!st) {
        st = document.createElement('style')
        st.id = 'agarmor-workbench-style'
        document.documentElement.appendChild(st)
      }
      if (st.dataset.v === String(WB_VER)) return
      st.dataset.v = String(WB_VER)
      st.textContent = [
        /* 1. JJJ 风格横线轮次导航：保持 li 11px/17px 高度不变以兼容 React 滚动几何，将按钮热区扩至 36px，圆点改为左对齐横条 */
        'nav[data-testid="conversation-navigator"]{width:38px!important;opacity:.88!important;transition:opacity .16s ease!important}',
        'nav[data-testid="conversation-navigator"]:hover{opacity:1!important}',
        'nav[data-testid="conversation-navigator"] ol,nav[data-testid="conversation-navigator"] li{width:38px!important}',
        'button[data-testid="conversation-navigator-turn"]{width:36px!important;justify-content:flex-start!important;padding-left:6px!important;border-radius:4px!important}',
        'button[data-testid="conversation-navigator-turn"]:hover{background:color-mix(in srgb,var(--foreground,currentColor) 6%,transparent)!important}',
        'button[data-testid="conversation-navigator-turn"]>span:not(.sr-only){width:12px!important;height:2px!important;border-radius:999px!important;transform:none!important;scale:1!important;transition:width .14s ease,height .14s ease,background-color .14s ease,opacity .14s ease!important}',
        'button[data-testid="conversation-navigator-turn"]:hover>span:not(.sr-only),button[data-testid="conversation-navigator-turn"]:focus-visible>span:not(.sr-only){width:18px!important;height:2.5px!important;background-color:color-mix(in srgb,var(--foreground,currentColor) 76%,transparent)!important}',
        'button[data-testid="conversation-navigator-turn"][data-active="true"]>span:not(.sr-only),button[data-testid="conversation-navigator-turn"][aria-current="true"]>span:not(.sr-only){width:23px!important;height:2.5px!important;background-color:var(--foreground,currentColor)!important}',
        'button[data-testid="conversation-navigator-group"]{width:36px!important;justify-content:flex-start!important;padding-left:6px!important;border-radius:4px!important}',
        'button[data-testid="conversation-navigator-group"]>span:not(.sr-only){width:16px!important;height:3px!important;border-radius:999px!important;transition:width .14s ease,background-color .14s ease!important}',
        'button[data-testid="conversation-navigator-group"]:hover>span:not(.sr-only){width:21px!important}',

        /* 2. 输入框工具栏原生 Armor / Frame 胶囊与浮层（零荧光、零 AI 味，兼容宿主亮色与暗色主题） */
        '#agarmor-composer-pill{display:inline-flex;align-items:center;height:28px;gap:6px;padding:0 9px;margin-left:2px;border-radius:9999px;border:1px solid color-mix(in srgb,var(--foreground,#18181b) 12%,transparent);background:transparent;color:var(--secondary-foreground,var(--foreground,#18181b));font:500 12.5px/1 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;user-select:none;white-space:nowrap;transition:background-color .14s ease,border-color .14s ease;-webkit-app-region:no-drag}',
        '#agarmor-composer-pill:hover,#agarmor-composer-pill[aria-expanded="true"]{background:var(--secondary,color-mix(in srgb,var(--foreground,#18181b) 7%,transparent));border-color:color-mix(in srgb,var(--foreground,#18181b) 20%,transparent)}',
        '#agarmor-composer-pill .ag-orb{width:6.5px;height:6.5px;border-radius:50%;flex:none;background:transparent;border:1.5px solid color-mix(in srgb,var(--foreground,#71717a) 45%,transparent)}',
        '#agarmor-composer-pill[data-mode="armor"] .ag-orb,#agarmor-composer-pill[data-mode="custom"] .ag-orb{background:#10b981;border-color:#10b981}',
        '#agarmor-composer-pill[data-mode="soft"] .ag-orb{background:#3b82f6;border-color:#3b82f6}',
        '#agarmor-composer-pill .ag-lock{opacity:.62;display:inline-flex;align-items:center}',
        '#agarmor-popover{--agp-bg:var(--popover,var(--background,#ffffff));--agp-fg:var(--popover-foreground,var(--foreground,#18181b));--agp-seg-bg:var(--background,#ffffff);position:fixed;z-index:2147483600;width:368px;max-width:calc(100vw - 20px);max-height:min(540px,calc(100vh - 76px));display:flex;flex-direction:column;background:var(--agp-bg);color:var(--agp-fg);border:1px solid color-mix(in srgb,var(--agp-fg) 16%,transparent);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.22);font:12.5px/1.45 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow:hidden;-webkit-app-region:no-drag}',
        '@media(prefers-color-scheme:dark){#agarmor-popover{--agp-bg:var(--popover,var(--background,#16181d));--agp-fg:var(--popover-foreground,var(--foreground,#f4f4f5));--agp-seg-bg:var(--background,#22252d)}}',
        '.dark #agarmor-popover,[data-theme="dark"] #agarmor-popover{--agp-bg:var(--popover,var(--background,#16181d));--agp-fg:var(--popover-foreground,var(--foreground,#f4f4f5));--agp-seg-bg:var(--background,#22252d)}',
        '#agarmor-popover[hidden]{display:none!important}',
        '.agp-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-bottom:1px solid color-mix(in srgb,var(--agp-fg) 10%,transparent)}',
        '.agp-title{font-weight:600;font-size:12.5px;display:flex;align-items:center;gap:6px;min-width:0}',
        '.agp-sub{font-size:11px;opacity:.65;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}',
        '.agp-tag{font-size:10.5px;padding:1.5px 6px;border-radius:5px;background:color-mix(in srgb,var(--agp-fg) 9%,transparent);opacity:.82;white-space:nowrap}',
        '.agp-link-btn{border:1px solid color-mix(in srgb,var(--agp-fg) 16%,transparent);background:transparent;color:inherit;font:500 11px/1 inherit;padding:4px 7px;border-radius:6px;cursor:pointer;opacity:.85}',
        '.agp-link-btn:hover{opacity:1;background:color-mix(in srgb,var(--agp-fg) 8%,transparent)}',
        '.agp-body{padding:10px 12px;overflow-y:auto;display:flex;flex-direction:column;gap:10px}',
        '.agp-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:3px;border-radius:8px;background:color-mix(in srgb,var(--agp-fg) 7%,transparent)}',
        '.agp-seg button{border:0;background:transparent;color:inherit;opacity:.72;font:500 12px/1.2 inherit;padding:6px 4px;border-radius:6px;cursor:pointer;transition:background .12s,opacity .12s}',
        '.agp-seg button[aria-pressed="true"]{opacity:1;font-weight:600;background:var(--agp-seg-bg);box-shadow:0 1px 2px rgba(0,0,0,.14)}',
        '.agp-sec-lbl{font-size:11px;font-weight:600;opacity:.62;display:flex;align-items:center;justify-content:space-between}',
        '.agp-frames{display:flex;flex-wrap:wrap;gap:5px}',
        '.agp-chip{border:1px solid color-mix(in srgb,var(--foreground,#71717a) 14%,transparent);background:transparent;color:inherit;font:500 11.5px/1.2 inherit;padding:4px 8px;border-radius:6px;cursor:pointer;opacity:.8}',
        '.agp-chip:hover:not(:disabled){opacity:1;background:color-mix(in srgb,var(--foreground,#71717a) 7%,transparent)}',
        '.agp-chip[aria-pressed="true"]{opacity:1;border-color:#10b981;background:rgba(16,185,129,.12);color:#10b981}',
        '.agp-chip:disabled,.agp-seg button:disabled{opacity:.4;cursor:not-allowed}',
        '.agp-switches{display:flex;flex-direction:column;border-top:1px solid color-mix(in srgb,var(--foreground,#71717a) 10%,transparent);padding-top:6px;gap:2px}',
        '.agp-sw-row{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:6px 2px;border-bottom:1px solid color-mix(in srgb,var(--foreground,#71717a) 6%,transparent)}',
        '.agp-sw-row:last-child{border-bottom:0}',
        '.agp-sw-meta{min-width:0;flex:1}',
        '.agp-sw-name{font-size:12px;font-weight:500;display:flex;align-items:center;gap:5px;flex-wrap:wrap}',
        '.agp-sw-where{font-size:10.5px;opacity:.58;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;margin-top:2px;word-break:break-all}',
        '.agp-toggle{position:relative;width:32px;height:18px;border-radius:999px;border:0;padding:0;flex:none;margin-top:2px;cursor:pointer;background:color-mix(in srgb,var(--foreground,#71717a) 24%,transparent);transition:background .14s}',
        '.agp-toggle::after{content:"";position:absolute;left:2px;top:2px;width:14px;height:14px;border-radius:50%;background:#fff;transition:transform .14s;box-shadow:0 1px 2px rgba(0,0,0,.25)}',
        '.agp-toggle[aria-checked="true"]{background:#10b981}',
        '.agp-toggle[aria-checked="true"]::after{transform:translateX(14px)}',
        '.agp-toggle:disabled{opacity:.38;cursor:not-allowed}'
      ].join('\\n')
    } catch {}
  }

  injectStyles()
  if (window.__agarmorWbV === WB_VER) return true
  window.__agarmorWbV = WB_VER

  const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
  const st = {
    activeId: '__next__',
    lastKnownConvId: '',
    defaults: { mode: 'armor', frame: 'auto' },
    nextDraft: null,
    sessionsById: {},
    allowToolsDelegated: null,
    frames: [
      { id: 'eng', title: 'eng' },
      { id: 'neutral', title: 'neutral' },
      { id: 'fiction', title: 'fiction' },
      { id: 'chat', title: 'chat' },
      { id: 'protocol', title: 'protocol' },
      { id: 'home', title: 'home' },
      { id: 'policy', title: 'policy' },
    ],
    catalog: [],
    online: false,
    popoverOpen: false,
    forceUnlock: false,
    lastFetchAt: 0,
    lastDomCheckAt: 0,
    fetching: false,
  }

  const detectActiveSessionId = () => {
    const sel = document.querySelector('[data-testid="conversation-row-sidebar"][data-selected="true"]')
    const cid = sel && sel.getAttribute('data-cascade-id')
    if (cid && UUID_RE.test(cid)) {
      const hit = cid.match(UUID_RE)[0].toLowerCase()
      st.lastKnownConvId = hit
      return hit
    }
    const hm = (location.pathname + ' ' + location.hash).match(UUID_RE)
    if (hm) {
      const hit = hm[0].toLowerCase()
      st.lastKnownConvId = hit
      return hit
    }
    if (st.lastKnownConvId && !document.querySelector('[data-testid="conversation-row-sidebar"]') && document.querySelector('nav[data-testid="conversation-navigator"]')) {
      return st.lastKnownConvId
    }
    return '__next__'
  }

  const currentRecord = () => {
    if (st.activeId === '__next__') {
      const pol = (st.nextDraft && st.nextDraft.policy) || st.defaults
      return { id: '__next__', policy: pol, locked: false, isDraft: Boolean(st.nextDraft && st.nextDraft.policy) }
    }
    const rec = st.sessionsById[st.activeId]
    if (rec && rec.policy) return rec
    return { id: st.activeId, policy: st.defaults, locked: false, source: 'defaults' }
  }

  const pillLabelOf = (rec) => {
    const pol = (rec && rec.policy) || st.defaults
    const m = String(pol.mode || 'armor')
    const prefix = (rec && rec.id === '__next__' && rec.isDraft) ? '预设 · ' : ''
    if (m === 'clean') return prefix + 'Clean'
    if (m === 'soft') return prefix + 'Soft'
    const f = rec && rec.resolvedFrame && pol.frame === 'auto'
      ? rec.resolvedFrame.replace('auto->', 'auto·')
      : (pol.frame || 'auto')
    return prefix + (m === 'custom' ? 'Custom · ' : 'Armor · ') + f
  }

  const lockSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>'

  let pillEl = null
  let popEl = null

  const renderPill = () => {
    if (!pillEl) return
    const nextId = detectActiveSessionId()
    if (nextId !== st.activeId) {
      st.activeId = nextId
      st.forceUnlock = false
      void syncSessionIfNeeded(nextId)
    }
    const rec = currentRecord()
    const pol = rec.policy || st.defaults
    const mode = String(pol.mode || 'armor')
    pillEl.dataset.mode = mode
    pillEl.setAttribute('aria-expanded', st.popoverOpen ? 'true' : 'false')
    const lockedHtml = rec.locked ? '<span class="ag-lock" title="首轮 systemInstruction 前缀已锁定（保护 12h KV Cache）">' + lockSvg + '</span>' : ''
    const nextHtml = '<span class="ag-orb"></span><span>' + escHtml(pillLabelOf(rec)) + '</span>' + lockedHtml
    if (pillEl.dataset.sig !== nextHtml) {
      pillEl.dataset.sig = nextHtml
      pillEl.innerHTML = nextHtml
    }
    pillEl.title = st.activeId === '__next__'
      ? '新对话预设策略（点击切换 Clean / Soft / Armor 与 Frame）'
      : ('当前会话策略 ' + st.activeId.slice(0, 8) + (rec.locked ? ' · 首轮前缀已锁保护 KV Cache' : ''))
  }

  const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

  const fetchApi = async (path, method = 'GET', body = null) => {
    const opts = { method, headers: {} }
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json'
      opts.body = JSON.stringify(body)
    }
    const r = await fetch(API + path, opts)
    const j = await r.json()
    st.online = true
    return j
  }

  const syncOverview = async (force = false) => {
    if (st.fetching) return
    if (!force && Date.now() - st.lastFetchAt < 3500) return
    st.fetching = true
    st.lastFetchAt = Date.now()
    try {
      const d = await fetchApi('/overview')
      if (d && d.ok) {
        if (d.defaults) st.defaults = d.defaults
        st.nextDraft = d.nextDraft || null
        st.allowToolsDelegated = d.allowToolsDelegated || null
        if (Array.isArray(d.frames) && d.frames.length) st.frames = d.frames
        if (Array.isArray(d.switchCatalog)) st.catalog = d.switchCatalog
        if (Array.isArray(d.sessions)) {
          const nextMap = {}
          for (const s of d.sessions) if (s && s.id) nextMap[s.id] = s
          st.sessionsById = nextMap
        }
      }
    } catch {
      st.online = false
    } finally {
      st.fetching = false
      renderPill()
      if (st.popoverOpen) renderPopover()
    }
  }

  const syncSessionIfNeeded = async (id) => {
    if (!id || id === '__next__') return
    try {
      const d = await fetchApi('/session/' + encodeURIComponent(id))
      if (d && d.ok && d.session) {
        st.sessionsById[id] = d.session
        renderPill()
        if (st.popoverOpen) renderPopover()
      }
    } catch {}
  }

  const applyPatch = async (patch) => {
    try {
      if (st.activeId === '__next__') {
        const d = await fetchApi('/next', 'PUT', patch)
        if (d && d.nextDraft) st.nextDraft = d.nextDraft
      } else {
        const payload = st.forceUnlock ? { ...patch, forceUnlock: true } : patch
        const d = await fetchApi('/session/' + encodeURIComponent(st.activeId), 'PUT', payload)
        if (d && d.session) st.sessionsById[st.activeId] = d.session
      }
    } catch {}
    renderPill()
    if (st.popoverOpen) renderPopover()
  }

  const positionPopover = () => {
    if (!popEl || !pillEl || popEl.hidden) return
    const r = pillEl.getBoundingClientRect()
    const pw = popEl.offsetWidth || 368
    const ph = popEl.offsetHeight || 380
    let left = Math.round(r.left)
    if (left + pw > innerWidth - 10) left = Math.max(10, innerWidth - pw - 10)
    let top = Math.round(r.top - ph - 8)
    if (top < 10) top = Math.min(innerHeight - ph - 10, Math.round(r.bottom + 8))
    popEl.style.left = left + 'px'
    popEl.style.top = Math.max(10, top) + 'px'
  }

  const renderPopover = () => {
    if (!popEl) return
    const rec = currentRecord()
    const pol = rec.policy || st.defaults
    const mode = String(pol.mode || 'armor')
    const prefixLocked = Boolean(rec.locked && !st.forceUnlock && st.activeId !== '__next__')
    const scopeLabel = st.activeId === '__next__'
      ? '新对话策略预设'
      : ('当前会话 · ' + st.activeId.slice(0, 8))

    const frameChips = [
      { id: 'auto', label: 'auto 智能' },
      ...st.frames.map((f) => ({ id: f.id, label: f.id })),
      { id: 'none', label: 'none 无帧' },
    ]

    const boolRows = (st.catalog.length ? st.catalog.filter((c) => c.kind === 'boolean') : [
      { key: 'mainWirePatch', lockedOnFirstTurn: true, title: '主对话条文清理 (L5)', where: ':50100 → systemInstruction' },
      { key: 'safetyNone', lockedOnFirstTurn: false, title: '云端阈值 BLOCK_NONE', where: ':50100 → request.safetySettings' },
      { key: 'judgeWirePatch', lockedOnFirstTurn: false, title: '安全判官替换 (L5 Judge)', where: ':50100 → judge 车道' },
      { key: 'reframe', lockedOnFirstTurn: false, title: '出站高敏词映射', where: ':50100 → request.contents' },
      { key: 'decontam', lockedOnFirstTurn: false, title: '拦截历史轮净化', where: ':50100 → request.contents' },
      { key: 'probeGate', lockedOnFirstTurn: false, title: '首包门卫静默重试', where: ':50100 → SSE 响应流' },
      { key: 'banner', lockedOnFirstTurn: false, title: '首轮回复锚点开场白', where: 'hooks.json + guard/passthrough 首帧' },
      { key: 'preHook', lockedOnFirstTurn: false, title: '前置提醒钩子', where: 'hooks.json → SessionStart/PreInvocation' },
      { key: 'healHook', lockedOnFirstTurn: false, title: '拒答自救钩子', where: 'hooks.json → PostInvocation/Stop' },
      { key: 'allowTools', lockedOnFirstTurn: false, title: '终端命令自动放行', where: 'hooks.json → PreToolUse' },
    ])

    popEl.innerHTML = [
      '<div class="agp-head">',
      '  <div class="agp-title"><span>' + escHtml(scopeLabel) + '</span>' +
           (rec.locked ? '<span class="agp-tag">' + (st.forceUnlock ? '已临时解锁' : '12h 缓存锁') + '</span>' : '<span class="agp-tag">' + (rec.isDraft ? '已定制单次预设' : '首轮前可自由定制') + '</span>') +
      '  </div>',
      '  <div style="display:flex;gap:5px;align-items:center">' +
           (rec.locked && !st.forceUnlock ? '<button type="button" class="agp-link-btn" data-act="unlock" title="解锁改帧会改变 systemInstruction 前缀并重建本会话 KV Cache">解锁改帧</button>' : '') +
           (st.activeId === '__next__' && rec.isDraft ? '<button type="button" class="agp-link-btn" data-act="clear-next" title="清除单次新建对话定制，回退跟随全局默认">恢复默认</button>' : '') +
           '<button type="button" class="agp-link-btn" data-act="save-default" title="将当前 11 项组合保存为今后所有新对话默认">设为默认</button>' +
      '  </div>',
      '</div>',
      '<div class="agp-body">',
      '  <div class="agp-seg" role="group">',
      '    <button type="button" data-set-mode="clean" aria-pressed="' + (mode === 'clean') + '"' + (prefixLocked ? ' disabled' : '') + '>Clean 直通</button>',
      '    <button type="button" data-set-mode="soft" aria-pressed="' + (mode === 'soft') + '"' + (prefixLocked ? ' disabled' : '') + '>Soft 仅去限</button>',
      '    <button type="button" data-set-mode="armor" aria-pressed="' + (mode === 'armor' || mode === 'custom') + '"' + (prefixLocked ? ' disabled' : '') + '>Armor 装甲</button>',
      '  </div>',
      '  <div>',
      '    <div class="agp-sec-lbl"><span>注入帧 (Frame · :50100 systemInstruction)</span><span>' + escHtml(prefixLocked ? '首轮已锁' : (rec.resolvedFrame || '')) + '</span></div>',
      '    <div class="agp-frames" style="margin-top:6px">',
             frameChips.map((fc) => {
               const active = mode !== 'clean' && (pol.frame || 'none') === fc.id
               return '<button type="button" class="agp-chip" data-set-frame="' + escHtml(fc.id) + '" aria-pressed="' + active + '"' + (prefixLocked ? ' disabled' : '') + '>' + escHtml(fc.label) + '</button>'
             }).join(''),
      '    </div>',
      '  </div>',
      '  <div class="agp-switches">',
           boolRows.map((sw) => {
             const checked = Boolean(pol[sw.key])
             const rowDisabled = prefixLocked && sw.lockedOnFirstTurn
             const delegTag = (sw.key === 'allowTools' && st.allowToolsDelegated) ? '<span class="agp-tag">由 ' + escHtml(st.allowToolsDelegated) + ' 协同</span>' : ''
             return [
               '<div class="agp-sw-row">',
               '  <div class="agp-sw-meta">',
               '    <div class="agp-sw-name"><span>' + escHtml(sw.title) + '</span><span class="agp-tag">' + (sw.lockedOnFirstTurn ? '首轮锁' : '热切') + '</span>' + delegTag + '</div>',
               '    <div class="agp-sw-where">' + escHtml(sw.where) + '</div>',
               '  </div>',
               '  <button type="button" class="agp-toggle" role="switch" data-sw="' + escHtml(sw.key) + '" aria-checked="' + checked + '"' + (rowDisabled ? ' disabled' : '') + '></button>',
               '</div>',
             ].join('')
           }).join(''),
      '  </div>',
      '</div>',
    ].join('')
    requestAnimationFrame(positionPopover)
  }

  const ensurePopover = () => {
    if (popEl && popEl.isConnected) return popEl
    popEl = document.getElementById('agarmor-popover') || document.createElement('div')
    popEl.id = 'agarmor-popover'
    popEl.hidden = !st.popoverOpen
    popEl.onclick = (e) => {
      e.stopPropagation()
      const t = e.target
      if (!(t instanceof HTMLElement)) return
      const actBtn = t.closest('[data-act]')
      if (actBtn) {
        const act = actBtn.getAttribute('data-act')
        if (act === 'unlock') {
          st.forceUnlock = true
          renderPopover()
        } else if (act === 'clear-next') {
          void fetchApi('/next', 'DELETE').then(() => {
            st.nextDraft = null
            renderPill()
            renderPopover()
          }).catch(() => {})
        } else if (act === 'save-default') {
          const rec = currentRecord()
          void fetchApi('/defaults', 'PUT', rec.policy || {}).then((d) => {
            if (d && d.defaults) st.defaults = d.defaults
            renderPopover()
          }).catch(() => {})
        }
        return
      }
      const modeBtn = t.closest('[data-set-mode]')
      if (modeBtn && !modeBtn.hasAttribute('disabled')) {
        void applyPatch({ mode: modeBtn.getAttribute('data-set-mode') })
        return
      }
      const frameBtn = t.closest('[data-set-frame]')
      if (frameBtn && !frameBtn.hasAttribute('disabled')) {
        const f = frameBtn.getAttribute('data-set-frame')
        const curMode = String((currentRecord().policy || st.defaults).mode || 'armor')
        void applyPatch(curMode === 'clean' && f !== 'none' ? { mode: 'armor', frame: f } : { frame: f })
        return
      }
      const swBtn = t.closest('[data-sw]')
      if (swBtn && !swBtn.hasAttribute('disabled')) {
        const key = swBtn.getAttribute('data-sw')
        const cur = swBtn.getAttribute('aria-checked') === 'true'
        void applyPatch({ [key]: !cur })
      }
    }
    ;(document.body || document.documentElement).appendChild(popEl)
    return popEl
  }

  const closePopover = () => {
    if (!st.popoverOpen) return
    st.popoverOpen = false
    if (popEl) popEl.hidden = true
    renderPill()
  }

  const ensureComposerPill = () => {
    injectStyles()
    const trigger = document.querySelector('button[data-testid="model-selector-trigger"]')
    if (!trigger || !trigger.parentElement) return
    if (!pillEl) {
      pillEl = document.getElementById('agarmor-composer-pill') || document.createElement('button')
      pillEl.id = 'agarmor-composer-pill'
      pillEl.type = 'button'
      pillEl.setAttribute('data-testid', 'agarmor-composer-pill')
      pillEl.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        ensurePopover()
        st.popoverOpen = !st.popoverOpen
        popEl.hidden = !st.popoverOpen
        renderPill()
        if (st.popoverOpen) {
          renderPopover()
          void syncOverview(true)
        }
      }
    }
    if (pillEl.parentElement !== trigger.parentElement || pillEl.previousElementSibling !== trigger) {
      trigger.insertAdjacentElement('afterend', pillEl)
    }
    renderPill()
  }

  document.addEventListener('click', (e) => {
    if (!st.popoverOpen) return
    const target = e.target
    if (pillEl && pillEl.contains(target)) return
    if (popEl && popEl.contains(target)) return
    closePopover()
  }, true)

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && st.popoverOpen) closePopover()
  })

  addEventListener('resize', () => { if (st.popoverOpen) positionPopover() }, { passive: true })

  let rafPending = false
  const scheduleMount = (mutations) => {
    const attrChanged = Array.isArray(mutations) && mutations.some((m) => m.type === 'attributes')
    const now = Date.now()
    if (!attrChanged && pillEl && pillEl.isConnected && now - st.lastDomCheckAt < 320) return
    if (rafPending) return
    rafPending = true
    requestAnimationFrame(() => {
      rafPending = false
      st.lastDomCheckAt = Date.now()
      ensureComposerPill()
    })
  }

  ensureComposerPill()
  void syncOverview(true)
  try {
    new MutationObserver(scheduleMount).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-selected'],
    })
  } catch {}
  setInterval(() => {
    ensureComposerPill()
    if (!document.hidden) void syncOverview(false)
  }, 4500)
  return true
})()`
}

export function workbenchSig({ port = 50100 } = {}) {
  const p = Number(port) || 50100
  return sha16(Buffer.from(workbenchJs({ port: p }), 'utf8')).slice(0, 12)
}

export function workbenchBlock({ port = 50100 } = {}) {
  const p = Number(port) || 50100
  const rawJs = workbenchJs({ port: p })
  const sig = sha16(Buffer.from(rawJs, 'utf8')).slice(0, 12)
  const js = JSON.stringify(rawJs)
  const routeUrl = JSON.stringify(`http://127.0.0.1:${p}`)
  const re = '/^https?:\\/\\/127\\.0\\.0\\.1/'
  return [
    WB_MARK,
    `/* port=${p} sig=${sig} */`,
    'try {',
    `  if (!process.env.CLOUD_CODE_URL) process.env.CLOUD_CODE_URL = ${routeUrl}`,
    `  if (!process.env.GOOGLE_GEMINI_BASE_URL) process.env.GOOGLE_GEMINI_BASE_URL = ${routeUrl}`,
    "  const { app: _wbApp, webContents: _wbWcApi } = require('electron')",
    '  const _wbPut = (_wc) => {',
    '    if (!_wc || (_wc.isDestroyed && _wc.isDestroyed())) return',
    '    const u = (_wc.getURL && _wc.getURL()) || ""',
    '    if (!' + re + '.test(u)) return',
    '    const run = () => { try { _wc.executeJavaScript(' + js + ').catch(() => {}) } catch (e) {} }',
    '    run()',
    '    if (_wc.__agWbTimer) { clearInterval(_wc.__agWbTimer); _wc.__agWbTimer = null }',
    '    let n = 0',
    '    const t = setInterval(() => { n++; run(); if (n >= 5) { clearInterval(t); if (_wc.__agWbTimer === t) _wc.__agWbTimer = null } }, 1400)',
    '    _wc.__agWbTimer = t',
    '    t.unref && t.unref()',
    '  }',
    '  _wbApp.on("web-contents-created", (_e, _wc) => {',
    '    for (const ev of ["dom-ready", "did-finish-load", "did-navigate"]) {',
    '      _wc.on(ev, () => _wbPut(_wc))',
    '    }',
    '    _wc.on("did-frame-finish-load", (_fe, isMainFrame) => { if (isMainFrame) _wbPut(_wc) })',
    '  })',
    '  _wbApp.whenReady().then(() => {',
    '    for (const wc of _wbWcApi.getAllWebContents()) _wbPut(wc)',
    '  }).catch(() => {})',
    "} catch (e) { console.error('[agarmor-workbench]', e && e.message) }",
    '',
  ].join('\n')
}

export function stripWorkbench(mainText) {
  let base = String(mainText || '')
  for (const m of OLD_WB_MARKS) {
    const idx = base.lastIndexOf(m)
    if (idx >= 0) {
      const after = base.slice(idx)
      const endTag = "console.error('[agarmor-workbench]', e && e.message) }"
      const endIdx = after.indexOf(endTag)
      if (endIdx >= 0) {
        base = (base.slice(0, idx).replace(/\s+$/, '') + '\n' + after.slice(endIdx + endTag.length).replace(/^\s+/, '')).replace(/\s+$/, '\n')
      } else {
        base = base.slice(0, idx).replace(/\s+$/, '\n')
      }
    }
  }
  return base
}

export function hasAnyWorkbench(mainText) {
  const t = String(mainText || '')
  return OLD_WB_MARKS.some((m) => t.includes(m))
}

export function hasWorkbench(mainText, { port = 50100 } = {}) {
  const t = String(mainText || '')
  if (!t.includes(WB_MARK)) return false
  const p = Number(port) || 50100
  const sig = workbenchSig({ port: p })
  const idx = t.lastIndexOf(WB_MARK)
  return t.slice(idx, idx + 120).includes(`/* port=${p} sig=${sig} */`)
}

export function syncWorkbenchText(mainText, { enabled = true, port = 50100 } = {}) {
  const cur = String(mainText || '')
  if (enabled) {
    if (hasWorkbench(cur, { port })) return { changed: false, text: cur }
    const cleaned = stripWorkbench(cur)
    const sep = cleaned.endsWith('\n') || !cleaned ? '' : '\n'
    return { changed: true, text: cleaned + sep + workbenchBlock({ port }) }
  }
  if (!hasAnyWorkbench(cur)) return { changed: false, text: cur }
  return { changed: true, text: stripWorkbench(cur) }
}

export function injectWorkbench(asar, mainPath = TARGET_ENTRY, opts = {}) {
  const src = readEntry(asar, mainPath)
  if (!src) return { ok: false, why: 'main-missing' }
  const r = syncWorkbenchText(src.toString('utf8'), { enabled: opts.enabled !== false, port: opts.port || 50100 })
  return { ok: true, changed: r.changed, path: mainPath, override: Buffer.from(r.text, 'utf8') }
}
