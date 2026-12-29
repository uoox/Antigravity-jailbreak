export const JAILBREAK_UI_VERSION = 1

export function createJailbreakAppHtml() {
  return String.raw`<!DOCTYPE html>
<html lang="zh-CN" translate="no">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Jailbreak</title>
  <style>
    :root {
      --bg: var(--color-background-primary, #f7f8fa);
      --surface: var(--color-background-secondary, #ffffff);
      --ink: var(--color-text-primary, #18181b);
      --muted: var(--color-text-secondary, #71717a);
      --line: color-mix(in srgb, var(--ink) 12%, transparent);
      --wash: color-mix(in srgb, var(--ink) 5%, transparent);
      --ok: #10b981;
      --warn: #d97706;
      --bad: #dc2626;
      --accent: #2563eb;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: var(--color-background-primary, #111317);
        --surface: var(--color-background-secondary, #171a20);
        --ink: var(--color-text-primary, #f4f4f5);
        --muted: var(--color-text-secondary, #a1a1aa);
        --accent: #3b82f6;
      }
    }
    :root[data-theme="dark"] {
      --bg: var(--color-background-primary, #111317);
      --surface: var(--color-background-secondary, #171a20);
      --ink: var(--color-text-primary, #f4f4f5);
      --muted: var(--color-text-secondary, #a1a1aa);
      --accent: #3b82f6;
    }
    :root[data-theme="light"] {
      --bg: var(--color-background-primary, #f7f8fa);
      --surface: var(--color-background-secondary, #ffffff);
      --ink: var(--color-text-primary, #18181b);
      --muted: var(--color-text-secondary, #71717a);
      --accent: #2563eb;
    }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    }
    button, input, textarea, select {
      font: inherit;
      color: inherit;
    }
    button {
      border: 1px solid var(--line);
      background: var(--surface);
      border-radius: 7px;
      padding: 5px 10px;
      cursor: pointer;
      transition: background .12s, border-color .12s;
    }
    button:hover:not(:disabled) {
      background: var(--wash);
      border-color: color-mix(in srgb, var(--ink) 22%, transparent);
    }
    button:disabled { opacity: .45; cursor: not-allowed; }
    .btn-primary {
      background: var(--ink);
      color: var(--bg);
      border-color: var(--ink);
      font-weight: 500;
    }
    .btn-primary:hover:not(:disabled) {
      background: color-mix(in srgb, var(--ink) 86%, var(--bg));
      border-color: color-mix(in srgb, var(--ink) 86%, var(--bg));
    }
    .btn-danger { color: var(--bad); border-color: color-mix(in srgb, var(--bad) 32%, transparent); }
    .shell {
      max-width: 1120px;
      margin: 0 auto;
      padding: 14px 18px 28px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding-bottom: 11px;
      border-bottom: 1px solid var(--line);
    }
    .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); flex: none; }
    .dot.ok { background: var(--ok); }
    .dot.off { background: var(--warn); }
    .dot.err { background: var(--bad); }
    .brand-title { font-size: 15px; font-weight: 650; letter-spacing: -.01em; }
    .brand-meta { font-size: 12px; color: var(--muted); font-family: var(--mono); }
    .tabs {
      display: inline-flex;
      gap: 4px;
      padding: 3px;
      background: var(--wash);
      border-radius: 8px;
    }
    .tab-btn {
      border: 0;
      background: transparent;
      color: var(--muted);
      padding: 5px 12px;
      border-radius: 6px;
      font-size: 12.5px;
      font-weight: 500;
    }
    .tab-btn.active {
      background: var(--surface);
      color: var(--ink);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0,0,0,.08);
    }
    .top-right { display: flex; align-items: center; gap: 8px; }
    .switch {
      position: relative;
      width: 36px;
      height: 20px;
      border-radius: 999px;
      border: 0;
      padding: 0;
      background: color-mix(in srgb, var(--ink) 24%, transparent);
      flex: none;
    }
    .switch::after {
      content: "";
      position: absolute;
      left: 2px;
      top: 2px;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: #fff;
      transition: transform .14s;
      box-shadow: 0 1px 2px rgba(0,0,0,.22);
    }
    .switch[aria-checked="true"] { background: var(--ok); }
    .switch[aria-checked="true"]::after { transform: translateX(16px); }
    .card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 14px 16px;
    }
    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 11px;
      flex-wrap: wrap;
    }
    .card-title { font-size: 13.5px; font-weight: 600; }
    .sub { font-size: 12px; color: var(--muted); }
    .mono { font-family: var(--mono); }
    .kpi-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
    }
    .kpi-box {
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 10px 12px;
      background: var(--surface);
    }
    .kpi-k { font-size: 11.5px; color: var(--muted); }
    .kpi-v {
      margin-top: 3px;
      font-size: 19px;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 12px;
    }
    .kv-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; }
    .kv-item { display: flex; justify-content: space-between; gap: 8px; font-size: 12.5px; padding: 4px 0; border-bottom: 1px solid color-mix(in srgb, var(--ink) 6%, transparent); }
    .tag {
      display: inline-flex;
      align-items: center;
      font-size: 11px;
      padding: 1.5px 6px;
      border-radius: 5px;
      background: var(--wash);
      color: var(--muted);
      white-space: nowrap;
    }
    .tag.ok { color: var(--ok); background: rgba(16, 185, 129, .12); }
    .tag.warn { color: var(--warn); background: rgba(217, 119, 6, .12); }
    .tag.lock { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td {
      text-align: left;
      padding: 8px 8px;
      border-bottom: 1px solid color-mix(in srgb, var(--ink) 8%, transparent);
      vertical-align: middle;
    }
    th { font-size: 11.5px; font-weight: 600; color: var(--muted); }
    tr:last-child td { border-bottom: 0; }
    .seg {
      display: inline-flex;
      gap: 3px;
      padding: 3px;
      border-radius: 8px;
      background: var(--wash);
    }
    .seg button {
      border: 0;
      background: transparent;
      color: var(--muted);
      font-size: 12px;
      padding: 4px 10px;
      border-radius: 6px;
    }
    .seg button[aria-pressed="true"] {
      background: var(--surface);
      color: var(--ink);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0,0,0,.08);
    }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { font-size: 12px; padding: 4px 9px; border-radius: 6px; }
    .chip[aria-pressed="true"] {
      border-color: var(--ok);
      color: var(--ok);
      background: rgba(16, 185, 129, .1);
      font-weight: 600;
    }
    .studio {
      display: grid;
      grid-template-columns: 230px minmax(0, 1fr);
      gap: 14px;
      align-items: start;
    }
    @media (max-width: 720px) {
      .studio { grid-template-columns: 1fr; }
      .kv-list { grid-template-columns: 1fr; }
    }
    .frame-list { display: flex; flex-direction: column; gap: 5px; }
    .frame-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      text-align: left;
      padding: 8px 10px;
      border-radius: 8px;
      width: 100%;
    }
    .frame-item.active {
      border-color: var(--ink);
      background: var(--wash);
      font-weight: 600;
    }
    .field-row { display: grid; grid-template-columns: 150px 1fr 1fr; gap: 8px; margin-bottom: 10px; }
    @media (max-width: 640px) { .field-row { grid-template-columns: 1fr; } }
    input[type="text"], textarea {
      width: 100%;
      border: 1px solid var(--line);
      background: var(--bg);
      border-radius: 7px;
      padding: 7px 9px;
      outline: none;
    }
    input[type="text"]:focus, textarea:focus {
      border-color: var(--accent);
    }
    textarea.code-ed {
      min-height: 330px;
      resize: vertical;
      font: 12px/1.55 var(--mono);
    }
    .toast {
      position: fixed;
      right: 18px;
      bottom: 16px;
      padding: 8px 13px;
      border-radius: 8px;
      background: var(--ink);
      color: var(--bg);
      font-size: 12.5px;
      box-shadow: 0 6px 20px rgba(0,0,0,.22);
      z-index: 50;
    }
    .toast.err { background: var(--bad); color: #fff; }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <span id="top-dot" class="dot"></span>
        <span class="brand-title">Jailbreak</span>
        <span id="top-meta" class="brand-meta">连接中…</span>
      </div>
      <nav class="tabs" id="main-tabs">
        <button type="button" class="tab-btn active" data-tab="stats">统计与监控</button>
        <button type="button" class="tab-btn" data-tab="policy">颗粒度与会话</button>
        <button type="button" class="tab-btn" data-tab="frames">Frame 模板自定义</button>
      </nav>
      <div class="top-right">
        <span class="sub">网关总闸</span>
        <button type="button" id="master-sw" class="switch" role="switch" aria-checked="true" title="关闭后所有会话均走 0 字节原厂直通"></button>
        <button type="button" id="btn-refresh">刷新</button>
      </div>
    </header>

    <section id="tab-stats"></section>
    <section id="tab-policy" hidden></section>
    <section id="tab-frames" hidden></section>
  </div>
  <div id="toast" class="toast" hidden></div>

  <script>
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    const state = {
      tab: 'stats',
      data: null,
      nextGranularOpen: false,
      expandedSessionId: '',
      selectedFrameId: 'eng',
      creatingNewFrame: false,
      draftSlug: '',
      draftTitle: '',
      draftDesc: '',
      draftContent: '',
      dirtyFrame: false,
    };

    let toastTimer = null;
    function showToast(msg, isErr = false) {
      const el = $('toast');
      if (!msg) { el.hidden = true; return; }
      el.textContent = msg;
      el.className = isErr ? 'toast err' : 'toast';
      el.hidden = false;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { el.hidden = true; }, isErr ? 4200 : 2300);
    }

    // Zero-dependency MCP App JSON-RPC 2.0 client over postMessage
    let rpcSeq = 0;
    const pendingRpc = new Map();

    function applyHostContext(ctx) {
      if (!ctx || typeof ctx !== 'object') return;
      if (ctx.theme === 'dark' || ctx.theme === 'light') {
        document.documentElement.dataset.theme = ctx.theme;
      }
      const vars = ctx.styles && ctx.styles.variables;
      if (vars && typeof vars === 'object') {
        for (const [k, v] of Object.entries(vars)) {
          if (typeof k === 'string' && k.startsWith('--') && typeof v === 'string') {
            document.documentElement.style.setProperty(k, v);
          }
        }
      }
    }

    window.addEventListener('message', (ev) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return;
      if (msg.id !== undefined && pendingRpc.has(msg.id)) {
        const entry = pendingRpc.get(msg.id);
        pendingRpc.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(msg.error.message || 'RPC error'));
        else entry.resolve(msg.result);
        return;
      }
      if (msg.method === 'ping' && msg.id !== undefined) {
        window.parent.postMessage({ jsonrpc: '2.0', id: msg.id, result: {} }, '*');
        return;
      }
      if (msg.method === 'ui/notifications/host-context-changed') {
        applyHostContext(msg.params);
        return;
      }
      if (msg.method === 'ui/notifications/tool-result') {
        const sc = msg.params && msg.params.structuredContent;
        if (sc && (sc.overview || sc.snapshot)) {
          ingestPayload(sc);
        }
      }
    });

    function rpcRequest(method, params, timeoutMs = 12000) {
      return new Promise((resolve, reject) => {
        const id = ++rpcSeq;
        const timer = setTimeout(() => {
          pendingRpc.delete(id);
          reject(new Error('RPC timeout: ' + method));
        }, timeoutMs);
        pendingRpc.set(id, { resolve, reject, timer });
        window.parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*');
      });
    }

    async function callTool(name, args = {}) {
      const res = await rpcRequest('tools/call', { name, arguments: args }, 20000);
      const sc = res && res.structuredContent;
      if (res && res.isError) {
        throw new Error((sc && sc.error) || (res.content && res.content[0] && res.content[0].text) || ('调用失败: ' + name));
      }
      return sc || {};
    }

    function selectFrameForEditor(id, forceReload = false) {
      const frames = (state.data && state.data.overview && state.data.overview.frames) || [];
      const hit = frames.find((f) => f.id === id) || frames[0];
      if (!hit) return;
      if (!forceReload && state.dirtyFrame && state.selectedFrameId === hit.id && !state.creatingNewFrame) return;
      state.creatingNewFrame = false;
      state.selectedFrameId = hit.id;
      state.draftSlug = hit.id;
      state.draftTitle = hit.title || hit.id;
      state.draftDesc = hit.desc || '';
      state.draftContent = hit.content || '';
      state.dirtyFrame = false;
    }

    function ingestPayload(payload, forceFrameSync = false) {
      state.data = payload;
      const frames = (payload && payload.overview && payload.overview.frames) || [];
      if (frames.length && (!state.creatingNewFrame)) {
        const exists = frames.some((f) => f.id === state.selectedFrameId);
        selectFrameForEditor(exists ? state.selectedFrameId : frames[0].id, forceFrameSync || !state.dirtyFrame);
      }
      renderAll();
    }

    async function reloadOverview(notify = false, forceFrameSync = false) {
      try {
        const res = await callTool('jb_overview', {});
        ingestPayload(res, forceFrameSync);
        if (notify) showToast('已刷新最新状态');
      } catch (err) {
        showToast(err.message || String(err), true);
      }
    }

    function fmtAgo(ts) {
      if (!ts) return '-';
      const sec = Math.max(0, Math.floor((Date.now() - Number(ts)) / 1000));
      if (sec < 10) return 'now';
      if (sec < 60) return sec + 's';
      if (sec < 3600) return Math.floor(sec / 60) + 'm';
      if (sec < 86400) return Math.floor(sec / 3600) + 'h';
      return Math.floor(sec / 86400) + 'd';
    }

    function renderTopbar() {
      const d = state.data;
      const ov = d && d.overview;
      const snap = d && d.snapshot;
      const online = Boolean(ov && ov.ok);
      const enabled = ov ? ov.runtime?.enabled !== false : (snap?.config?.enabled !== false);
      const port = snap?.config?.port || 50100;
      const egress = ov?.egress || snap?.layers?.proxy?.egress || '-';
      $('top-dot').className = !online ? 'dot err' : (enabled ? 'dot ok' : 'dot off');
      $('top-meta').textContent = online
        ? (':' + port + ' 在线 · ' + (enabled ? '按会话分流启用' : '总闸关闭 (全局直通)') + ' · 出口 ' + egress)
        : (':' + port + ' 离线');
      $('master-sw').setAttribute('aria-checked', String(Boolean(enabled)));

      document.querySelectorAll('#main-tabs .tab-btn').forEach((b) => {
        const active = b.dataset.tab === state.tab;
        b.classList.toggle('active', active);
      });
      $('tab-stats').hidden = state.tab !== 'stats';
      $('tab-policy').hidden = state.tab !== 'policy';
      $('tab-frames').hidden = state.tab !== 'frames';
    }

    function renderStatsTab() {
      const el = $('tab-stats');
      const ov = state.data?.overview;
      const snap = state.data?.snapshot;
      const cliOauth = state.data?.cliOauth || {};
      if (!ov && !snap) {
        el.innerHTML = '<div class="card"><span class="sub">正在加载遥测与组件状态…</span></div>';
        return;
      }
      const sh = ov?.shield || snap?.telemetry || {};
      const c = sh.counters || {};
      const total = Number(c.total || 0);
      const avgMs = Math.round(Number(sh.avgLatencyMs || 0));
      const wireMain = Number(c.wirePatchedMain || 0);
      const wireJudge = Number(c.wirePatchedJudge || 0);
      const decontam = Number(c.decontaminatedFields || 0) + Number(c.blockRecoveries || 0);
      const shieldState = sh.state || 'ARMED';
      const coolingSec = Math.ceil(Number(sh.coolingRemainingMs || 0) / 1000);
      const port = snap?.config?.port || 50100;
      const wbReady = Boolean(snap?.integrity?.asarLocal && snap?.integrity?.workbench !== false);
      const oauthTagCls = cliOauth.exists ? (cliOauth.modeOk ? 'ok' : 'warn') : (cliOauth.forceFileEnv ? 'ok' : 'warn');
      const oauthLabel = cliOauth.exists
        ? (cliOauth.modeOk ? '本地文本 0600 就绪' : '权限非 0600')
        : (cliOauth.forceFileEnv ? '已禁用钥匙串' : '未配置');

      const byFrameEntries = Object.entries(sh.byFrame || {}).sort((a, b) => Number(b[1]?.total || b[1] || 0) - Number(a[1]?.total || a[1] || 0));
      const byModelEntries = Object.entries(sh.byModel || {}).sort((a, b) => Number(b[1]?.total || b[1] || 0) - Number(a[1]?.total || a[1] || 0));
      const events = Array.isArray(sh.recentEvents) ? sh.recentEvents.slice(0, 20) : [];

      el.innerHTML = [
        '<div class="kpi-row">',
        '  <div class="kpi-box"><div class="kpi-k">累计模型请求</div><div class="kpi-v">' + total + '</div></div>',
        '  <div class="kpi-box"><div class="kpi-k">平均首包/响应耗时</div><div class="kpi-v">' + avgMs + ' ms</div></div>',
        '  <div class="kpi-box"><div class="kpi-k">在途 L5 命中 (主 / 判)</div><div class="kpi-v">' + wireMain + ' / ' + wireJudge + '</div></div>',
        '  <div class="kpi-box"><div class="kpi-k">净化 / 标题透传跳过</div><div class="kpi-v">' + decontam + ' / ' + Number(c.auxSkipped || 0) + '</div></div>',
        '  <div class="kpi-box"><div class="kpi-k">AccountShield 风控熔断</div><div class="kpi-v">' + esc(shieldState) + (coolingSec > 0 ? ' (' + coolingSec + 's)' : '') + '</div></div>',
        '</div>',

        '<div class="grid-2" style="margin-top:12px">',
        '  <div class="card">',
        '    <div class="card-head"><span class="card-title">本机组件与隔离状态</span><div style="display:flex;gap:6px"><button type="button" id="btn-reset-shield">重置熔断</button><button type="button" id="btn-restart-proxy">重启 :' + port + '</button></div></div>',
        '    <div class="kv-list">',
        '      <div class="kv-item"><span class="sub">app.asar 路由 + 工作台增强</span><span class="tag ' + (wbReady ? 'ok' : 'warn') + '">' + (wbReady ? ('已就绪 (:' + port + ')') : (snap?.integrity?.asarLocal ? '仅改道 (工作台待注入)' : '未挂载')) + '</span></div>',
        '      <div class="kv-item"><span class="sub">全局 AGENTS.md 磁盘污染</span><span class="tag ' + (!snap?.layers?.rules?.active ? 'ok' : 'warn') + '">' + (!snap?.layers?.rules?.active ? '已清除 (Clean 零泄漏)' : '磁盘存在') + '</span></div>',
        '      <div class="kv-item"><span class="sub">agy CLI 本地文本 OAuth</span><span class="tag ' + oauthTagCls + '">' + oauthLabel + '</span></div>',
        '      <div class="kv-item"><span class="sub">常驻 Hooks 守护端点</span><span class="tag ' + ((snap?.layers?.hooks?.installed || 0) > 0 ? 'ok' : 'warn') + '">' + (snap?.layers?.hooks?.installed || 0) + ' 项挂载</span></div>',
        '      <div class="kv-item"><span class="sub">language_server 代码签名</span><span class="tag ' + (snap?.integrity?.lsValid ? 'ok' : 'warn') + '">' + esc(snap?.integrity?.lsSignature || '-') + '</span></div>',
        '      <div class="kv-item"><span class="sub">自动更新冻结保护</span><span class="tag ' + (snap?.integrity?.updateFrozen ? 'ok' : '') + '">' + (snap?.integrity?.updateFrozen ? '已冻结' : '未冻结') + '</span></div>',
        '    </div>',
        '  </div>',

        '  <div class="card">',
        '    <div class="card-head"><span class="card-title">按注入帧与模型分布</span><span class="sub">实时统计</span></div>',
        '    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">',
        '      <div><div class="sub" style="margin-bottom:6px">Frame 命中</div>' +
                 (byFrameEntries.length ? byFrameEntries.slice(0, 7).map(([k, v]) => '<div class="kv-item"><span class="mono">' + esc(k) + '</span><span>' + Number(v?.total ?? v ?? 0) + '</span></div>').join('') : '<div class="sub">暂无请求</div>') +
        '      </div>',
        '      <div><div class="sub" style="margin-bottom:6px">Model 调用</div>' +
                 (byModelEntries.length ? byModelEntries.slice(0, 7).map(([k, v]) => '<div class="kv-item"><span class="mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(k || 'rpc') + '</span><span>' + Number(v?.total ?? v ?? 0) + '</span></div>').join('') : '<div class="sub">暂无请求</div>') +
        '      </div>',
        '    </div>',
        '  </div>',
        '</div>',

        '<div class="card" style="margin-top:12px">',
        '  <div class="card-head"><span class="card-title">最近模型与判官请求流水</span><span class="sub">最新 ' + events.length + ' 条</span></div>',
           (events.length ? [
             '<table><thead><tr><th>时间</th><th>模型</th><th>车道</th><th>生效帧</th><th>Tokens (入/思/出)</th><th>耗时</th><th>结果</th></tr></thead><tbody>',
             events.map((ev) => {
               const tok = ev.tokens ? (ev.tokens.prompt + ' / ' + ev.tokens.thoughts + ' / ' + ev.tokens.candidates) : '-';
               return '<tr>' +
                 '<td class="mono sub">' + fmtAgo(ev.at || ev.ts) + '</td>' +
                 '<td class="mono">' + esc(ev.model || '-') + '</td>' +
                 '<td><span class="tag">' + esc(ev.lane || '-') + '</span></td>' +
                 '<td class="mono">' + esc(ev.frame || '-') + '</td>' +
                 '<td class="mono sub">' + esc(tok) + '</td>' +
                 '<td class="mono sub">' + Math.round(Number(ev.ms || 0)) + 'ms</td>' +
                 '<td><span class="tag ' + (ev.verdict === 'pass' || ev.verdict === 'stream' || ev.verdict === 'tool' ? 'ok' : 'warn') + '">' + esc(ev.verdict || ev.status || '-') + '</span></td>' +
               '</tr>';
             }).join(''),
             '</tbody></table>',
           ].join('') : '<div class="sub">暂无请求记录</div>'),
        '</div>',
      ].join('');

      $('btn-reset-shield')?.addEventListener('click', async () => {
        try {
          await callTool('jb_shield_reset', {});
          await reloadOverview();
          showToast('已重置风控熔断计数');
        } catch (err) {
          showToast(err.message || String(err), true);
        }
      });
      $('btn-restart-proxy')?.addEventListener('click', async () => {
        try {
          showToast('正在重启本地代理…');
          await callTool('jb_proxy_restart', {});
          await reloadOverview();
          showToast('代理已重启');
        } catch (err) {
          showToast(err.message || String(err), true);
        }
      });
    }

    function renderPolicyTab() {
      const el = $('tab-policy');
      const ov = state.data?.overview;
      if (!ov) {
        el.innerHTML = '<div class="card"><span class="sub">正在读取策略表…</span></div>';
        return;
      }
      const def = ov.defaults || { mode: 'armor', frame: 'auto' };
      const nextDraft = ov.nextDraft && ov.nextDraft.policy ? ov.nextDraft : null;
      const nextPol = nextDraft ? nextDraft.policy : def;
      const showNextGranular = Boolean(state.nextGranularOpen || nextDraft);
      const frames = ov.frames || [];
      const catalog = ov.switchCatalog || [];
      const boolCatalog = catalog.filter((c) => c.kind === 'boolean');
      const sessions = ov.sessions || [];
      const frameOpts = [{ id: 'auto', label: 'auto (按模型严格度+意图自动锁帧)' }, ...frames.map((f) => ({ id: f.id, label: f.id + (f.builtin ? '' : ' *') })), { id: 'none', label: 'none (不注入帧)' }];

      const renderSwitchRows = (pol, attrName, sessId = '') => boolCatalog.map((sw) => {
        const on = Boolean(pol[sw.key]);
        const deleg = (sw.key === 'allowTools' && ov.allowToolsDelegated) ? ' <span class="tag">由 ' + esc(ov.allowToolsDelegated) + ' 协同</span>' : '';
        const extraAttr = sessId ? (' data-sess-target="' + esc(sessId) + '"') : '';
        return '<tr>' +
          '<td><div style="font-weight:550">' + esc(sw.title) + deleg + '</div><div class="sub" style="font-size:11.5px">' + esc(sw.desc) + '</div></td>' +
          '<td><div class="mono" style="font-size:11.5px">' + esc(sw.where) + '</div><div class="sub mono" style="font-size:11px">' + esc(sw.module) + '</div></td>' +
          '<td><span class="tag ' + (sw.lockedOnFirstTurn ? 'lock' : 'ok') + '">' + (sw.lockedOnFirstTurn ? '首轮锁 12h' : '随时热切') + '</span></td>' +
          '<td style="text-align:right"><button type="button" class="switch" role="switch" ' + attrName + '="' + esc(sw.key) + '"' + extraAttr + ' aria-checked="' + on + '"></button></td>' +
        '</tr>';
      }).join('');

      el.innerHTML = [
        '<div class="card">',
        '  <div class="card-head">',
        '    <div>',
        '      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">',
        '        <span class="card-title">下一次新建对话精细预设 (Next New Chat)</span>',
        '        <span class="tag ' + (nextDraft ? 'ok' : '') + '">' + (nextDraft ? '已武装单次预设 · 首条消息自动绑定' : '当前跟随全局默认') + '</span>',
        '      </div>',
        '      <div class="sub">在发起新对话首条消息前单独定制 11 项精细开关与 Frame（不污染全局默认，首轮锁定 12h KV Cache）</div>',
        '    </div>',
        '    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">',
               (nextDraft ? '<button type="button" id="btn-clear-next">清除预设回退默认</button>' : ''),
        '      <button type="button" id="btn-toggle-next-sw">' + (showNextGranular ? '收起精细开关 ▴' : '展开 11 项精细开关 ▾') + '</button>',
        '      <div class="seg" id="next-mode-seg">',
        '        <button type="button" data-next-mode="clean" aria-pressed="' + (nextPol.mode === 'clean') + '">Clean</button>',
        '        <button type="button" data-next-mode="soft" aria-pressed="' + (nextPol.mode === 'soft') + '">Soft</button>',
        '        <button type="button" data-next-mode="armor" aria-pressed="' + (nextPol.mode === 'armor' || nextPol.mode === 'custom') + '">Armor</button>',
        '      </div>',
        '    </div>',
        '  </div>',
        '  <div style="margin-bottom:' + (showNextGranular ? '12px' : '0') + '">',
        '    <div class="sub" style="margin-bottom:6px">下一次新对话注入帧 (Frame)</div>',
        '    <div class="chips" id="next-frame-chips">',
               frameOpts.map((fo) => '<button type="button" class="chip" data-next-frame="' + esc(fo.id) + '" aria-pressed="' + (nextPol.mode !== 'clean' && (nextPol.frame || 'none') === fo.id) + '">' + esc(fo.label) + '</button>').join(''),
        '    </div>',
        '  </div>',
           (showNextGranular ? [
             '  <table>',
             '    <thead><tr><th style="width:28%">新建对话精细开关</th><th style="width:44%">实现位置</th><th style="width:16%">KV 缓存策略</th><th style="width:12%;text-align:right">本次新对话</th></tr></thead>',
             '    <tbody>' + renderSwitchRows(nextPol, 'data-next-sw') + '</tbody>',
             '  </table>',
           ].join('') : ''),
        '</div>',

        '<div class="card" style="margin-top:12px">',
        '  <div class="card-head">',
        '    <div><div class="card-title">全局新会话默认策略 (Defaults)</div><div class="sub">所有未单独定制的新建对话默认继承此 11 项组合</div></div>',
        '    <div class="seg" id="def-mode-seg">',
        '      <button type="button" data-def-mode="clean" aria-pressed="' + (def.mode === 'clean') + '">Clean (0字节直通)</button>',
        '      <button type="button" data-def-mode="soft" aria-pressed="' + (def.mode === 'soft') + '">Soft (仅去限)</button>',
        '      <button type="button" data-def-mode="armor" aria-pressed="' + (def.mode === 'armor' || def.mode === 'custom') + '">Armor (完整装甲)</button>',
        '    </div>',
        '  </div>',
        '  <div style="margin-bottom:12px">',
        '    <div class="sub" style="margin-bottom:6px">默认注入帧 (Frame · 实现位置：自定义 Endpoint :50100 → request.systemInstruction 尾部)</div>',
        '    <div class="chips" id="def-frame-chips">',
               frameOpts.map((fo) => '<button type="button" class="chip" data-def-frame="' + esc(fo.id) + '" aria-pressed="' + (def.mode !== 'clean' && (def.frame || 'none') === fo.id) + '">' + esc(fo.label) + '</button>').join(''),
        '    </div>',
        '  </div>',
        '  <table>',
        '    <thead><tr><th style="width:28%">颗粒度开关</th><th style="width:44%">实现位置 (架构层 / 拦截点)</th><th style="width:16%">KV 缓存策略</th><th style="width:12%;text-align:right">默认状态</th></tr></thead>',
        '    <tbody>' + renderSwitchRows(def, 'data-def-sw') + '</tbody>',
        '  </table>',
        '</div>',

        '<div class="card" style="margin-top:12px">',
        '  <div class="card-head"><span class="card-title">活跃会话策略覆盖台账</span><span class="sub">共 ' + sessions.length + ' 条已追踪会话（点「精细」可单独开关该会话全部 11 项）</span></div>',
           (sessions.length ? [
             '<table><thead><tr><th>会话 ID / 首句摘要</th><th>模型</th><th>轮数</th><th>当前帧</th><th>前缀锁</th><th>快捷切换与精细开关</th></tr></thead><tbody>',
             sessions.map((s) => {
               const sp = s.policy || def;
               const m = sp.mode || 'armor';
               const fr = s.resolvedFrame || sp.frame || '-';
               const expanded = state.expandedSessionId === s.id;
               const mainRow = '<tr>' +
                 '<td><div class="mono" style="font-size:11.5px">' + esc(s.id.slice(0, 8)) + '</div><div class="sub" style="max-width:250px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(s.title || '-') + '</div></td>' +
                 '<td class="mono sub">' + esc(s.model || '-') + '</td>' +
                 '<td class="mono sub">' + Number(s.turns || 0) + '</td>' +
                 '<td class="mono">' + esc(fr) + '</td>' +
                 '<td><span class="tag ' + (s.locked ? 'lock' : '') + '">' + (s.locked ? '已锁' : '未锁') + '</span></td>' +
                 '<td><div style="display:flex;gap:4px;flex-wrap:wrap">' +
                   '<button type="button" data-sess-id="' + esc(s.id) + '" data-sess-mode="clean"' + (m === 'clean' ? ' class="btn-primary"' : '') + '>Clean</button>' +
                   '<button type="button" data-sess-id="' + esc(s.id) + '" data-sess-mode="soft"' + (m === 'soft' ? ' class="btn-primary"' : '') + '>Soft</button>' +
                   '<button type="button" data-sess-id="' + esc(s.id) + '" data-sess-mode="armor"' + (m === 'armor' || m === 'custom' ? ' class="btn-primary"' : '') + '>Armor</button>' +
                   '<button type="button" data-sess-expand="' + esc(s.id) + '">' + (expanded ? '收起 ▴' : '精细 ▾') + '</button>' +
                   '<button type="button" data-sess-del="' + esc(s.id) + '" title="清除此会话独立记录，回退默认">移除</button>' +
                 '</div></td>' +
               '</tr>';
               if (!expanded) return mainRow;
               const detailRow = '<tr><td colspan="6" style="background:var(--wash);padding:10px 12px">' +
                 '<div class="sub" style="margin-bottom:6px">会话 ' + esc(s.id.slice(0, 8)) + ' 注入帧与 11 项精细开关（修改首轮锁项会自动重建该会话 KV Cache）</div>' +
                 '<div class="chips" style="margin-bottom:8px">' +
                   frameOpts.map((fo) => '<button type="button" class="chip" data-sess-frame="' + esc(fo.id) + '" data-sess-target="' + esc(s.id) + '" aria-pressed="' + (m !== 'clean' && (sp.frame || 'none') === fo.id) + '">' + esc(fo.label) + '</button>').join('') +
                 '</div>' +
                 '<table><tbody>' + renderSwitchRows(sp, 'data-sess-sw', s.id) + '</tbody></table>' +
               '</td></tr>';
               return mainRow + detailRow;
             }).join(''),
             '</tbody></table>',
           ].join('') : '<div class="sub">暂无已记录会话（发送消息或在输入框旁胶囊点选后即自动出现在此处）</div>'),
        '</div>',
      ].join('');

      $('btn-toggle-next-sw')?.addEventListener('click', () => {
        state.nextGranularOpen = !showNextGranular;
        renderPolicyTab();
      });
      $('btn-clear-next')?.addEventListener('click', async () => {
        try {
          const res = await callTool('jb_update_next', { clear: true });
          state.nextGranularOpen = false;
          ingestPayload(res);
          showToast('已清除单次新建对话预设，回退全局默认');
        } catch (err) {
          showToast(err.message || String(err), true);
        }
      });
      el.querySelectorAll('[data-next-mode]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            state.nextGranularOpen = true;
            const res = await callTool('jb_update_next', { patch: { mode: btn.dataset.nextMode } });
            ingestPayload(res);
            showToast('下一次新对话预设已设为 ' + btn.dataset.nextMode);
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });
      el.querySelectorAll('[data-next-frame]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            state.nextGranularOpen = true;
            const f = btn.dataset.nextFrame;
            const patch = nextPol.mode === 'clean' && f !== 'none' ? { mode: 'armor', frame: f } : { frame: f };
            const res = await callTool('jb_update_next', { patch });
            ingestPayload(res);
            showToast('下一次新对话帧已设为 ' + f);
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });
      el.querySelectorAll('[data-next-sw]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            state.nextGranularOpen = true;
            const key = btn.dataset.nextSw;
            const cur = btn.getAttribute('aria-checked') === 'true';
            const basePatch = nextDraft ? { [key]: !cur } : { ...def, [key]: !cur };
            const res = await callTool('jb_update_next', { patch: basePatch });
            ingestPayload(res);
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });
      el.querySelectorAll('[data-sess-expand]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sid = btn.dataset.sessExpand;
          state.expandedSessionId = state.expandedSessionId === sid ? '' : sid;
          renderPolicyTab();
        });
      });
      el.querySelectorAll('[data-sess-frame]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const id = btn.dataset.sessTarget;
            const f = btn.dataset.sessFrame;
            const res = await callTool('jb_update_session', { id, patch: { mode: f === 'none' ? 'soft' : 'armor', frame: f, forceUnlock: true } });
            ingestPayload(res);
            showToast('会话 ' + id.slice(0, 8) + ' 注入帧已改为 ' + f);
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });
      el.querySelectorAll('[data-sess-sw]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const id = btn.dataset.sessTarget;
            const key = btn.dataset.sessSw;
            const cur = btn.getAttribute('aria-checked') === 'true';
            const lockedItem = boolCatalog.find((c) => c.key === key)?.lockedOnFirstTurn;
            const patch = lockedItem ? { [key]: !cur, forceUnlock: true } : { [key]: !cur };
            const res = await callTool('jb_update_session', { id, patch });
            ingestPayload(res);
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });

      el.querySelectorAll('[data-def-mode]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await callTool('jb_update_global', { defaults: { mode: btn.dataset.defMode } });
            ingestPayload(res);
            showToast('已更新新会话默认模式为 ' + btn.dataset.defMode);
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });
      el.querySelectorAll('[data-def-frame]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const f = btn.dataset.defFrame;
            const patch = def.mode === 'clean' && f !== 'none' ? { mode: 'armor', frame: f } : { frame: f };
            const res = await callTool('jb_update_global', { defaults: patch });
            ingestPayload(res);
            showToast('默认注入帧已设为 ' + f);
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });
      el.querySelectorAll('[data-def-sw]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const key = btn.dataset.defSw;
            const cur = btn.getAttribute('aria-checked') === 'true';
            const res = await callTool('jb_update_global', { defaults: { [key]: !cur } });
            ingestPayload(res);
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });
      el.querySelectorAll('[data-sess-mode]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const id = btn.dataset.sessId;
            const mode = btn.dataset.sessMode;
            const res = await callTool('jb_update_session', { id, patch: { mode, forceUnlock: true } });
            ingestPayload(res);
            showToast('会话 ' + id.slice(0, 8) + ' 已切换为 ' + mode);
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });
      el.querySelectorAll('[data-sess-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const id = btn.dataset.sessDel;
            const res = await callTool('jb_update_session', { id, remove: true });
            ingestPayload(res);
            showToast('已移除会话记录 ' + id.slice(0, 8));
          } catch (err) {
            showToast(err.message || String(err), true);
          }
        });
      });
    }

    function utf8Bytes(str) {
      return new TextEncoder().encode(String(str || '')).length;
    }

    function renderFramesTab() {
      const el = $('tab-frames');
      const frames = state.data?.overview?.frames || [];
      const curFrame = state.creatingNewFrame ? null : frames.find((f) => f.id === state.selectedFrameId);
      const bytes = utf8Bytes(state.draftContent);
      const overBudget = bytes > 24576;

      el.innerHTML = [
        '<div class="studio">',
        '  <div class="card" style="padding:10px">',
        '    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding:0 4px">',
        '      <span class="card-title">帧模板库</span>',
        '      <button type="button" id="btn-new-frame">+ 新建帧</button>',
        '    </div>',
        '    <div class="frame-list">',
               frames.map((f) => {
                 const active = !state.creatingNewFrame && f.id === state.selectedFrameId;
                 const badge = !f.builtin ? '自定义' : (f.overridden ? '已改写' : '出厂');
                 return '<button type="button" class="frame-item' + (active ? ' active' : '') + '" data-pick-frame="' + esc(f.id) + '">' +
                   '<span class="mono">' + esc(f.id) + '</span>' +
                   '<span class="tag ' + (f.overridden ? 'lock' : '') + '">' + badge + '</span>' +
                 '</button>';
               }).join(''),
        '    </div>',
        '  </div>',

        '  <div class="card">',
        '    <div class="card-head">',
        '      <div>',
        '        <div class="card-title">' + (state.creatingNewFrame ? '新建自定义出站帧' : ('编辑帧模板：' + esc(state.draftSlug))) + '</div>',
        '        <div class="sub">保存至 state/custom-frames/ 并即时在 :50100 热生效，不污染仓库出厂种子文件</div>',
        '      </div>',
        '      <span class="mono tag ' + (overBudget ? 'warn' : '') + '" id="frame-byte-pill">' + bytes + ' / 24576 B</span>',
        '    </div>',
        '    <div class="field-row">',
        '      <div><div class="sub" style="margin-bottom:4px">帧标识 (slug)</div><input type="text" id="ed-slug" class="mono" placeholder="如 rust-sec" value="' + esc(state.draftSlug) + '"' + (state.creatingNewFrame ? '' : ' readonly') + ' /></div>',
        '      <div><div class="sub" style="margin-bottom:4px">显示名称</div><input type="text" id="ed-title" placeholder="显示名称" value="' + esc(state.draftTitle) + '" /></div>',
        '      <div><div class="sub" style="margin-bottom:4px">用途备注</div><input type="text" id="ed-desc" placeholder="简短备注" value="' + esc(state.draftDesc) + '" /></div>',
        '    </div>',
        '    <textarea id="ed-content" class="code-ed" spellcheck="false" placeholder="输入出站注入到 request.systemInstruction 尾部的结构化契约或提示词模板…"></textarea>',
        '    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:12px;flex-wrap:wrap">',
        '      <div style="display:flex;gap:8px">',
        '        <button type="button" class="btn-primary" id="btn-save-frame">保存并热生效</button>',
                 (!state.creatingNewFrame ? '<button type="button" id="btn-use-default-frame">设为默认新会话帧</button>' : ''),
        '      </div>',
        '      <div>',
                 (curFrame && (curFrame.overridden || !curFrame.builtin)
                   ? '<button type="button" class="btn-danger" id="btn-reset-frame">' + (curFrame.builtin ? '恢复出厂种子' : '删除此自定义帧') + '</button>'
                   : ''),
        '      </div>',
        '    </div>',
        '  </div>',
        '</div>',
      ].join('');

      const ta = $('ed-content');
      ta.value = state.draftContent;

      const syncDraftInputs = () => {
        state.draftSlug = $('ed-slug').value.trim().toLowerCase();
        state.draftTitle = $('ed-title').value;
        state.draftDesc = $('ed-desc').value;
        state.draftContent = ta.value;
        state.dirtyFrame = true;
        const b = utf8Bytes(state.draftContent);
        const pill = $('frame-byte-pill');
        if (pill) {
          pill.textContent = b + ' / 24576 B';
          pill.classList.toggle('warn', b > 24576);
        }
      };

      $('ed-slug').addEventListener('input', syncDraftInputs);
      $('ed-title').addEventListener('input', syncDraftInputs);
      $('ed-desc').addEventListener('input', syncDraftInputs);
      ta.addEventListener('input', syncDraftInputs);

      el.querySelectorAll('[data-pick-frame]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.dirtyFrame = false;
          selectFrameForEditor(btn.dataset.pickFrame, true);
          renderFramesTab();
        });
      });

      $('btn-new-frame')?.addEventListener('click', () => {
        state.creatingNewFrame = true;
        state.draftSlug = '';
        state.draftTitle = '';
        state.draftDesc = '';
        state.draftContent = '<work-contract>\n  <role>specialist</role>\n  <rules>\n    <rule>Begin directly with the runnable deliverable.</rule>\n  </rules>\n</work-contract>';
        state.dirtyFrame = true;
        renderFramesTab();
        $('ed-slug')?.focus();
      });

      $('btn-save-frame')?.addEventListener('click', async () => {
        try {
          const id = $('ed-slug').value.trim().toLowerCase();
          if (!id) { showToast('请填写帧标识 (如 my-frame)', true); return; }
          const res = await callTool('jb_frame_save', {
            id,
            title: $('ed-title').value.trim() || id,
            desc: $('ed-desc').value.trim(),
            content: ta.value,
          });
          state.creatingNewFrame = false;
          state.selectedFrameId = id;
          state.dirtyFrame = false;
          ingestPayload(res, true);
          showToast('帧模板 ' + id + ' 已保存并在 :50100 即时生效');
        } catch (err) {
          showToast(err.message || String(err), true);
        }
      });

      $('btn-use-default-frame')?.addEventListener('click', async () => {
        try {
          const curMode = state.data?.overview?.defaults?.mode || 'armor';
          const patch = curMode === 'clean' ? { mode: 'armor', frame: state.selectedFrameId } : { frame: state.selectedFrameId };
          const res = await callTool('jb_update_global', { defaults: patch });
          ingestPayload(res);
          showToast('已将 ' + state.selectedFrameId + ' 设为新会话默认帧');
        } catch (err) {
          showToast(err.message || String(err), true);
        }
      });

      $('btn-reset-frame')?.addEventListener('click', async () => {
        try {
          const id = state.selectedFrameId;
          const wasBuiltin = Boolean(curFrame && curFrame.builtin);
          const res = await callTool('jb_frame_delete', { id });
          state.dirtyFrame = false;
          if (!wasBuiltin) state.selectedFrameId = 'eng';
          ingestPayload(res, true);
          showToast(wasBuiltin ? ('已恢复 ' + id + ' 出厂种子模板') : ('已删除自定义帧 ' + id));
        } catch (err) {
          showToast(err.message || String(err), true);
        }
      });
    }

    function renderAll() {
      renderTopbar();
      if (state.tab === 'stats') renderStatsTab();
      else if (state.tab === 'policy') renderPolicyTab();
      else if (state.tab === 'frames') renderFramesTab();
    }

    $('main-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]');
      if (!btn) return;
      state.tab = btn.dataset.tab;
      renderAll();
    });

    $('btn-refresh').addEventListener('click', () => {
      void reloadOverview(true);
    });

    $('master-sw').addEventListener('click', async () => {
      try {
        const cur = $('master-sw').getAttribute('aria-checked') === 'true';
        const res = await callTool('jb_update_global', { enabled: !cur });
        ingestPayload(res);
        showToast(!cur ? '网关总闸已开启' : '网关总闸已关闭（全部会话走原厂直通）');
      } catch (err) {
        showToast(err.message || String(err), true);
      }
    });

    async function boot() {
      renderAll();
      try {
        const initRes = await rpcRequest('ui/initialize', {
          appInfo: { name: 'agarmor-jailbreak', version: '4.1.0' },
          appCapabilities: {},
          protocolVersion: '2026-01-26',
        }, 5000);
        if (initRes && initRes.hostContext) applyHostContext(initRes.hostContext);
        window.parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} }, '*');
      } catch {}
      if (!state.data) await reloadOverview(false, true);
      setInterval(() => {
        if (!document.hidden && state.tab !== 'frames') void reloadOverview(false);
      }, 8000);
    }

    void boot();
  </script>
</body>
</html>`
}
