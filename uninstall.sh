#!/usr/bin/env bash
# 无限N代-反重力 · macOS 卸载（uninstall.ps1 的等价物）
set -u

KIT="$(cd "$(dirname "$0")" && pwd)"
CLI="$KIT/bin/agarmor.mjs"
PLIST_LABEL="com.agarmor.divert"
PLIST_PATH="$HOME/Library/LaunchAgents/$PLIST_LABEL.plist"

NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] || { echo "[×] 没找到 node，无法卸载。"; exit 1; }

BUNDLE=""
for c in "/Applications/Antigravity.app" "$HOME/Applications/Antigravity.app"; do
  [ -d "$c/Contents/Resources" ] && BUNDLE="$c" && break
done

echo "[*] 退出 Antigravity"
osascript -e 'tell application "Antigravity" to quit' >/dev/null 2>&1 || true
sleep 2
pkill -x Antigravity >/dev/null 2>&1 || true
pkill -x language_server >/dev/null 2>&1 || true
sleep 1

echo "[*] 停代理并摘掉 launchd 自启"
UID_NOW="$(id -u)"
launchctl bootout "gui/$UID_NOW/$PLIST_LABEL" >/dev/null 2>&1 || true
rm -f "$PLIST_PATH"
"$NODE_BIN" "$CLI" divert stop >/dev/null 2>&1 || true

echo "[*] 解冻更新器（还原 app-update.yml）"
"$NODE_BIN" "$CLI" update unfreeze --apply || echo "    [!] 解冻没成功（可能本就没冻结），继续卸载其余层"

echo "[*] 逐层还原"
"$NODE_BIN" "$CLI" uninstall --apply
URC=$?

if [ -n "$BUNDLE" ] && [ "$URC" -ne 0 ]; then
  echo "[*] 尝试补签 ${BUNDLE}（使用 Apple 开发者证书）"
  (cd "$KIT" && "$NODE_BIN" --input-type=module -e '
    import { loadConfig } from "./src/util/paths.mjs"
    import { signAppBundle } from "./src/util/platform.mjs"
    const r = signAppBundle(loadConfig())
    if (!r.ok && !r.skipped) { console.error(r.err || "sign failed"); process.exit(1) }
  ') || echo "    [!] 重签失败，请检查钥匙串中有效 Apple 开发者签名证书后重试。"
fi

echo ""
if [ "$URC" -ne 0 ]; then
  echo "[!] 卸载过程存在未完成项（退出码 ${URC}），请查看上方输出。"
  exit "$URC"
fi
echo "[√] 已回到未装甲状态。重新打开 Antigravity 即可。"
echo "    想要回官方签名版本：删掉重装官方包即可；state/ 与 logs/ 是本工具的备份/日志，可自行删除。"
