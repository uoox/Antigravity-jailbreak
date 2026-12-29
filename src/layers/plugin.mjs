// 原生侧边栏控制面板插件层：将控制台收入 Antigravity 侧边栏插件槽（替代侵入式悬浮绿框）
//
// 安装目标：<geminiHome>/config/plugins/agarmor/
// 通过 sidecars/agarmor_panel/kit.json 记录当前 kit 路径，全程零硬编码用户目录，跨平台通用。
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite, copyAtomic, ensureDir, readJson, sha256, sha256File } from '../util/fs.mjs'
import { ROOT } from '../util/paths.mjs'
import { IS_MAC } from '../util/platform.mjs'
import { log } from '../util/log.mjs'

export const PLUGIN_FILES = [
  'plugin.json',
  'mcp_config.json',
  'logo.svg',
  join('mcp', 'server.mjs'),
  join('mcp', 'ui.mjs'),
  join('sidecars', 'agarmor_panel', 'kit_bridge.mjs'),
]

export function pluginNodeBin() {
  if (!IS_MAC) return 'node'
  for (const cand of ['/opt/homebrew/bin/node', '/usr/local/bin/node']) {
    if (existsSync(cand)) return cand
  }
  return process.execPath
}

export function renderMcpConfigText(srcPath) {
  const raw = readJson(srcPath, null)
  if (!raw || typeof raw !== 'object' || !raw.mcpServers?.jailbreak) {
    return existsSync(srcPath) ? readFileSync(srcPath, 'utf8') : ''
  }
  const cloned = structuredClone(raw)
  cloned.mcpServers.jailbreak.command = pluginNodeBin()
  return JSON.stringify(cloned, null, 2) + '\n'
}

export const pluginDir = (cfg) => join(cfg.geminiHome, 'config', 'plugins', 'agarmor')
export const kitPointerPath = (cfg) => join(pluginDir(cfg), 'sidecars', 'agarmor_panel', 'kit.json')
const hostConfigPath = (cfg) => join(cfg.geminiHome, 'config', 'config.json')

export function status(cfg) {
  const srcBase = join(cfg.assetsDir || '', 'plugin')
  const dstBase = pluginDir(cfg)
  if (!existsSync(join(srcBase, 'plugin.json'))) {
    return { layer: 'plugin', pending: 0, notes: ['no-assets'], path: dstBase }
  }
  const notes = []
  let pending = 0

  for (const rel of PLUGIN_FILES) {
    const src = join(srcBase, rel)
    const dst = join(dstBase, rel)
    if (!existsSync(src)) continue
    if (!existsSync(dst)) { pending++; notes.push('missing ' + rel); continue }
    if (rel === 'mcp_config.json') {
      const wantHash = sha256(Buffer.from(renderMcpConfigText(src), 'utf8'))
      if (sha256File(dst) !== wantHash) { pending++; notes.push('drifted ' + rel) }
      continue
    }
    if (sha256File(src) !== sha256File(dst)) { pending++; notes.push('drifted ' + rel) }
  }
  if (existsSync(join(dstBase, 'sidecars', 'agarmor_panel', 'sidecar.json'))) {
    pending++
    notes.push('legacy-sidecar')
  }
  const ptr = readJson(kitPointerPath(cfg), null)
  const wantKit = cfg.kitRoot || ROOT
  if (!ptr || ptr.kitDir !== wantKit) { pending++; notes.push('kit-pointer') }

  const hcPath = hostConfigPath(cfg)
  if (existsSync(hcPath)) {
    const hc = readJson(hcPath, null)
    if (hc && typeof hc === 'object' && hc.plugins?.agarmor?.enabled !== true) {
      pending++
      notes.push('plugin-disabled')
    }
  }

  return { layer: 'plugin', pending, notes, path: dstBase }
}

export function install(cfg, { apply = false } = {}) {
  const srcBase = join(cfg.assetsDir, 'plugin')
  const dstBase = pluginDir(cfg)
  const wantKit = cfg.kitRoot || ROOT
  const st = status(cfg)
  if (st.pending === 0) { log.info('plugin: aligned (noop)'); return { changed: false, path: dstBase } }
  log.info(`plugin: sync ${dstBase} (${st.pending} pending)`)
  if (!apply) return { changed: false, planned: true, path: dstBase }

  // 清理旧版 sidecar.json，避免在 Automations 列表中产生冗余常驻项（现已升级为零常驻 MCP App 左侧栏入口）
  const legacySidecar = join(dstBase, 'sidecars', 'agarmor_panel', 'sidecar.json')
  if (existsSync(legacySidecar)) {
    try { rmSync(legacySidecar, { force: true }) } catch {}
  }
  for (const rel of PLUGIN_FILES) {
    const src = join(srcBase, rel)
    if (!existsSync(src)) continue
    if (rel === 'mcp_config.json') {
      atomicWrite(join(dstBase, rel), renderMcpConfigText(src))
      continue
    }
    copyAtomic(src, join(dstBase, rel))
  }
  ensureDir(join(dstBase, 'sidecars', 'agarmor_panel'))
  atomicWrite(kitPointerPath(cfg), JSON.stringify({ kitDir: wantKit }, null, 2) + '\n')

  // 若宿主 config.json 已存在，确保 plugins.agarmor.enabled = true 使左侧栏直接显示 Jailbreak
  const hcPath = hostConfigPath(cfg)
  if (existsSync(hcPath)) {
    const hc = readJson(hcPath, null)
    if (hc && typeof hc === 'object' && !Array.isArray(hc)) {
      hc.plugins = { ...(hc.plugins || {}), agarmor: { ...(hc.plugins?.agarmor || {}), enabled: true } }
      if (hc.sidecars && hc.sidecars['agarmor/agarmor_panel']) delete hc.sidecars['agarmor/agarmor_panel']
      atomicWrite(hcPath, JSON.stringify(hc, null, 2) + '\n')
    }
  }
  log.ok('plugin: 左侧栏 Jailbreak 插件已部署 ' + dstBase)
  return { changed: true, path: dstBase }
}

export function rollback(cfg) {
  const dstBase = pluginDir(cfg)
  const hcPath = hostConfigPath(cfg)
  if (existsSync(hcPath)) {
    const hc = readJson(hcPath, null)
    if (hc && typeof hc === 'object' && hc.plugins?.agarmor) {
      delete hc.plugins.agarmor
      atomicWrite(hcPath, JSON.stringify(hc, null, 2) + '\n')
    }
  }
  if (!existsSync(dstBase)) return { removed: false, reason: 'nothing' }
  rmSync(dstBase, { recursive: true, force: true })
  return { removed: true, path: dstBase }
}
