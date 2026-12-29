// 文件工具：展开 ~、哈希、原子写、JSON、目录
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, copyFileSync, lstatSync, realpathSync, statSync, chmodSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export const expand = (p) => String(p || '').replace(/^~(?=$|[\\/])/, homedir())
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
export const sha256File = (p) => sha256(readFileSync(p))
export const sha16 = (buf) => sha256(buf).slice(0, 16)

export function ensureDir(p) { mkdirSync(p, { recursive: true }); return p }

let tmpSeq = 0
const tmpPathFor = (p) => join(dirname(p), `.${process.pid}.${Date.now()}.${++tmpSeq}.tmp`)

function resolveTarget(p) {
  try {
    if (existsSync(p) && lstatSync(p).isSymbolicLink()) return realpathSync(p)
  } catch {}
  return p
}

function existingMode(p) {
  try { return statSync(p).mode & 0o777 } catch { return null }
}

/** 原子写：临时文件 + rename（同目录，避免跨卷；穿透软链并保留原文件权限或指定 mode） */
export function atomicWrite(p, data, { mode: explicitMode = null } = {}) {
  const dst = resolveTarget(p)
  ensureDir(dirname(dst))
  const mode = explicitMode !== null ? explicitMode : existingMode(dst)
  const tmp = tmpPathFor(dst)
  writeFileSync(tmp, data, explicitMode !== null ? { mode: explicitMode } : undefined)
  if (mode !== null) { try { chmodSync(tmp, mode) } catch {} }
  try { renameSync(tmp, dst) } catch (e) { try { rmSync(tmp, { force: true }) } catch {} ; throw e }
  return dst
}

export function readText(p) { return readFileSync(p, 'utf8') }
/** Windows 上 PS5.1 的 Set-Content 会带 BOM；JSON/文本一律先剥 BOM */
export const stripBom = (t) => String(t).replace(/^\uFEFF/, '')
export function readJson(p, fallback = null) {
  try { return JSON.parse(stripBom(readFileSync(p, 'utf8'))) } catch { return fallback }
}
export function writeJson(p, obj) { return atomicWrite(p, JSON.stringify(obj, null, 2) + '\n') }

export function copyAtomic(src, dst) {
  const target = resolveTarget(dst)
  ensureDir(dirname(target))
  const mode = existingMode(target) ?? existingMode(src)
  const tmp = tmpPathFor(target)
  try {
    copyFileSync(src, tmp)
    if (mode !== null) { try { chmodSync(tmp, mode) } catch {} }
    renameSync(tmp, target)
  } catch (e) {
    try { rmSync(tmp, { force: true }) } catch {}
    throw e
  }
  return target
}

export const exists = (p) => existsSync(p)
export const abs = (root, rel) => resolve(root, rel)

/** 路径里带空格时给命令用（钩子命令不能加引号，所以只用于展示） */
export const q = (p) => (/\s/.test(p) ? `"${p}"` : p)
