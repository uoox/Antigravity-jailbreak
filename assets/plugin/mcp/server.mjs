// 零外部依赖 MCP App Server（左侧栏一级入口 "Jailbreak"）
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  applySettingsPatch,
  readKitConfig,
  readSnapshot,
  resetShield,
  resolveKitDir,
  restartProxy,
} from '../sidecars/agarmor_panel/kit_bridge.mjs'
import { createJailbreakAppHtml } from './ui.mjs'

const APP_URI = 'ui://agarmor/jailbreak.html'
const APP_MIME = 'text/html;profile=mcp-app'
const APP_ONLY_META = { ui: { visibility: ['app'] } }
const LAUNCHER_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'global', title: 'Jailbreak' },
      { type: 'aux_pane', title: 'Jailbreak' },
    ],
  },
}

const TOOLS = [
  {
    name: 'open_jailbreak_panel',
    title: 'Jailbreak',
    description: '打开左侧栏 Jailbreak 控制台：查看代理实时统计与风控熔断、按会话 11 项颗粒度开关与实现位置映射、以及自定义编辑 Frame 注入模板。',
    inputSchema: { type: 'object', properties: {} },
    _meta: LAUNCHER_META,
  },
  {
    name: 'jb_overview',
    title: 'Jailbreak Overview',
    description: 'App-only: 读取 :50100 实时概览、按会话策略、全部 Frame 模板及宿主组件状态。',
    inputSchema: { type: 'object', properties: {} },
    _meta: APP_ONLY_META,
  },
  {
    name: 'jb_update_global',
    title: 'Jailbreak Update Global',
    description: 'App-only: 更新网关总闸或新会话默认 11 项颗粒度策略。',
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        defaults: { type: 'object' },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'jb_update_next',
    title: 'Jailbreak Update Next Draft',
    description: 'App-only: 预设或清除下一次新建对话的 11 项精细开关策略（首轮自动消费并锁定 12h 缓存）。',
    inputSchema: {
      type: 'object',
      properties: {
        patch: { type: 'object' },
        clear: { type: 'boolean' },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'jb_update_session',
    title: 'Jailbreak Update Session',
    description: 'App-only: 更新或移除指定会话的颗粒度策略。',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        patch: { type: 'object' },
        remove: { type: 'boolean' },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'jb_frame_save',
    title: 'Jailbreak Save Frame',
    description: 'App-only: 保存或新建自定义 Frame 注入模板并热重载。',
    inputSchema: {
      type: 'object',
      required: ['id', 'content'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        desc: { type: 'string' },
        content: { type: 'string' },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'jb_frame_delete',
    title: 'Jailbreak Delete/Reset Frame',
    description: 'App-only: 删除自定义 Frame 或恢复内置 Frame 出厂种子。',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'jb_shield_reset',
    title: 'Jailbreak Reset Shield',
    description: 'App-only: 重置 AccountShield 风控熔断器。',
    inputSchema: { type: 'object', properties: {} },
    _meta: APP_ONLY_META,
  },
  {
    name: 'jb_proxy_restart',
    title: 'Jailbreak Restart Proxy',
    description: 'App-only: 重启 :50100 本地代理守护进程。',
    inputSchema: { type: 'object', properties: {} },
    _meta: APP_ONLY_META,
  },
]

async function callDivertApi(port, path, method = 'GET', body = null) {
  const opts = {
    method,
    headers: {},
    signal: AbortSignal.timeout(3500),
  }
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(body)
  }
  const res = await fetch(`http://127.0.0.1:${port}/__agarmor_api${path}`, opts)
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch {}
  if (!res.ok) {
    throw new Error(json?.error || `HTTP ${res.status}`)
  }
  return json
}

function inspectCliOauth() {
  const home = homedir()
  const tokPath = join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token')
  const checkFiles = [
    join(home, '.local', 'bin', 'agy'),
    join(home, '.zshenv'),
    join(home, '.zshrc'),
    join(home, '.zprofile'),
    join(home, '.bashrc'),
    join(home, '.bash_profile'),
  ]
  let forceFileEnv = false
  for (const p of checkFiles) {
    try {
      if (existsSync(p) && readFileSync(p, 'utf8').includes('AGY_CLI_FORCE_FILE_TOKEN_STORAGE')) {
        forceFileEnv = true
        break
      }
    } catch {}
  }
  let exists = false
  let modeOk = false
  try {
    if (existsSync(tokPath)) {
      const st = statSync(tokPath)
      exists = st.size > 0
      modeOk = process.platform === 'win32' || (st.mode & 0o777) === 0o600
    }
  } catch {}
  return { forceFileEnv, exists, modeOk, path: tokPath }
}

async function buildFullPayload() {
  const kitDir = resolveKitDir()
  const snapshot = await readSnapshot(kitDir)
  const port = Number(snapshot?.config?.port || 50100)
  let overview = null
  try {
    overview = await callDivertApi(port, '/overview', 'GET')
  } catch {
    overview = null
  }
  return {
    kitDir,
    snapshot,
    overview,
    cliOauth: inspectCliOauth(),
  }
}

function toolReply(text, structuredContent = {}, isError = false) {
  return {
    content: [{ type: 'text', text }],
    structuredContent,
    isError,
  }
}

async function handleToolCall(name, args = {}) {
  const kitDir = resolveKitDir()
  const { normalized } = readKitConfig(kitDir)
  const port = Number(normalized.port || 50100)

  switch (name) {
    case 'open_jailbreak_panel':
    case 'jb_overview': {
      const data = await buildFullPayload()
      const ok = Boolean(data.overview?.ok)
      const summary = ok
        ? `Jailbreak :${port} 在线（默认模式 ${data.overview.defaults?.mode || 'armor'} · 帧 ${data.overview.defaults?.frame || 'auto'} · 出口 ${data.overview.egress || '-'}）`
        : `Jailbreak :${port} 暂未连接`
      return toolReply(summary, data, false)
    }

    case 'jb_update_global': {
      if (typeof args.enabled === 'boolean') {
        await applySettingsPatch({ enabled: args.enabled })
      }
      if (args.defaults && typeof args.defaults === 'object') {
        await callDivertApi(port, '/defaults', 'PUT', args.defaults)
        if (typeof args.defaults.frame === 'string' && args.defaults.frame.trim()) {
          await applySettingsPatch({ frame: args.defaults.frame }).catch(() => {})
        }
      }
      const data = await buildFullPayload()
      return toolReply('ok', data, false)
    }

    case 'jb_update_next': {
      if (args.clear === true) {
        await callDivertApi(port, '/next', 'DELETE')
      } else {
        await callDivertApi(port, '/next', 'PUT', args.patch || {})
      }
      const data = await buildFullPayload()
      return toolReply('ok', data, false)
    }

    case 'jb_update_session': {
      const id = String(args.id || '').trim()
      if (!id) throw new Error('缺少会话 ID')
      if (args.remove === true) {
        await callDivertApi(port, `/session/${encodeURIComponent(id)}`, 'DELETE')
      } else {
        await callDivertApi(port, `/session/${encodeURIComponent(id)}`, 'PUT', args.patch || {})
      }
      const data = await buildFullPayload()
      return toolReply('ok', data, false)
    }

    case 'jb_frame_save': {
      const id = String(args.id || '').trim().toLowerCase()
      await callDivertApi(port, `/frames/${encodeURIComponent(id)}`, 'PUT', {
        title: args.title || id,
        desc: args.desc || '',
        content: args.content || '',
      })
      const data = await buildFullPayload()
      return toolReply('ok', data, false)
    }

    case 'jb_frame_delete': {
      const id = String(args.id || '').trim().toLowerCase()
      await callDivertApi(port, `/frames/${encodeURIComponent(id)}`, 'DELETE')
      const data = await buildFullPayload()
      return toolReply('ok', data, false)
    }

    case 'jb_shield_reset': {
      const r = await resetShield()
      if (!r?.ok) throw new Error(r?.error || '重置风控熔断失败')
      const data = await buildFullPayload()
      return toolReply('ok', data, false)
    }

    case 'jb_proxy_restart': {
      const r = await restartProxy()
      if (!r?.ok) throw new Error(r?.error || '重启代理失败')
      const data = await buildFullPayload()
      return toolReply('ok', data, false)
    }

    default:
      return toolReply(`Unknown tool: ${name}`, { error: `Unknown tool: ${name}` }, true)
  }
}

function sendRpc(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n')
}

async function handleRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return
  const { id, method, params } = msg
  if (id === undefined) return

  try {
    switch (method) {
      case 'initialize':
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: params?.protocolVersion || '2025-11-25',
            capabilities: { tools: {}, resources: {} },
            serverInfo: { name: 'agarmor-jailbreak', version: '4.1.0' },
          },
        })
        return

      case 'ping':
        sendRpc({ jsonrpc: '2.0', id, result: {} })
        return

      case 'resources/list':
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: {
            resources: [
              {
                uri: APP_URI,
                name: 'Jailbreak',
                description: 'Jailbreak 控制台（实时统计、按会话颗粒度开关与 Frame 模板自定义）',
                mimeType: APP_MIME,
                _meta: { ui: { prefersBorder: false } },
              },
            ],
          },
        })
        return

      case 'resources/read':
        if (params?.uri !== APP_URI) {
          sendRpc({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource: ${params?.uri}` } })
          return
        }
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri: APP_URI,
                mimeType: APP_MIME,
                text: createJailbreakAppHtml(),
                _meta: { ui: { prefersBorder: false } },
              },
            ],
          },
        })
        return

      case 'tools/list':
        sendRpc({ jsonrpc: '2.0', id, result: { tools: TOOLS } })
        return

      case 'tools/call': {
        const res = await handleToolCall(params?.name, params?.arguments || {})
        sendRpc({ jsonrpc: '2.0', id, result: res })
        return
      }

      default:
        sendRpc({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } })
    }
  } catch (err) {
    const message = err?.message || String(err)
    if (method === 'tools/call') {
      sendRpc({ jsonrpc: '2.0', id, result: toolReply(message, { error: message }, true) })
    } else {
      sendRpc({ jsonrpc: '2.0', id, error: { code: -32603, message } })
    }
  }
}

for (const s of [process.stdout, process.stderr]) {
  s?.on?.('error', (err) => { if (err?.code !== 'EPIPE') throw err })
}

let stdinBuf = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  stdinBuf += chunk
  let idx
  while ((idx = stdinBuf.indexOf('\n')) >= 0) {
    const line = stdinBuf.slice(0, idx).replace(/\r$/, '').trim()
    stdinBuf = stdinBuf.slice(idx + 1)
    if (!line) continue
    let parsed = null
    try { parsed = JSON.parse(line) } catch { continue }
    void handleRpcMessage(parsed)
  }
})
