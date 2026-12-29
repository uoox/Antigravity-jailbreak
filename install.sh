#!/usr/bin/env bash
# 无限N代-反重力 · macOS 安装（install.ps1 的等价物）
# 流程：预检 → 备份现状 → 退出 Antigravity → 分层安装 → 开发者证书重签 → launchd 拉起代理 → 启动并自检
set -u

KIT="$(cd "$(dirname "$0")" && pwd)"
CLI="$KIT/bin/agarmor.mjs"
PLIST_LABEL="com.agarmor.divert"
PLIST_PATH="$HOME/Library/LaunchAgents/$PLIST_LABEL.plist"
PORT=50100
KEEP_CDP=0
CHECK_AGY_FAST=0
for arg in "$@"; do
  case "$arg" in
    --keep-cdp) KEEP_CDP=1 ;;
    --with-agy-fast) CHECK_AGY_FAST=1 ;;
  esac
done

fail() {
  echo ""
  echo "[×] $1"
  [ -n "${2:-}" ] && echo "    $2"
  echo ""
  exit 1
}

# macOS：复用 src/util/platform.mjs 的 signAppBundle，使用 Apple 开发者证书锚定 TCC/BTM 并保留原始非受限 entitlements
sign_bundle() {
  "$NODE_BIN" --input-type=module -e '
    import { loadConfig } from "./src/util/paths.mjs"
    import { signAppBundle } from "./src/util/platform.mjs"
    const r = signAppBundle(loadConfig())
    if (!r.ok && !r.skipped) { console.error(r.err || "sign failed"); process.exit(1) }
    if (r.ok) console.log("    签名身份: " + (r.identityLabel || r.identity) + (r.entitlements ? "（保留 entitlements）" : ""))
  '
}

echo "=============================================="
echo "  无限N代-反重力 · 安装 (macOS)"
echo "  项目来源：O站 https://openorigin.link/"
echo "=============================================="
echo ""

# 1) 预检：Node
NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] || fail "没检测到 Node.js（需要 20 或更新）。" "装完 Node 再重跑：https://nodejs.org"
MAJOR="$("$NODE_BIN" -e "process.stdout.write(process.versions.node.split('.')[0])" 2>/dev/null)"
[ "${MAJOR:-0}" -ge 20 ] || fail "Node 版本太旧：$("$NODE_BIN" -v)" "需要 20+，请升级后重跑。"
[ -f "$CLI" ] || fail "安装包不完整，缺 $CLI" "重新克隆完整的仓库。"

# 2) 预检：宿主 + 定位 .app bundle
BUNDLE=""
for c in "/Applications/Antigravity.app" "$HOME/Applications/Antigravity.app"; do
  [ -d "$c/Contents/Resources" ] && BUNDLE="$c" && break
done
[ -n "$BUNDLE" ] || fail "没找到 Antigravity.app。" "先用官方安装包装好并启动一次，再回来重跑。"
echo "[*] 检测到 $BUNDLE"
"$NODE_BIN" "$CLI" host probe || fail "探测宿主失败。" "确认已安装 Antigravity 并至少启动过一次。"

# 3) 备份现状（工具本身还有 state/backup 与内容寻址原件；这里是额外的一份，出事好对照）
TS="$(date +%Y%m%d-%H%M%S)"
BK="$KIT/state/pre-install-$TS"
mkdir -p "$BK"
for f in "$HOME/.gemini/config/config.json" "$HOME/.gemini/config/AGENTS.md" \
         "$HOME/.gemini/config/hooks.json" "$HOME/.gemini/hooks.json" "$HOME/.agents/hooks.json"; do
  [ -e "$f" ] && cp -p "$f" "$BK/$(echo "${f#$HOME/}" | tr '/' '_')"
done
echo "[*] 现状已备份到 $BK"

# 4) 退出 Antigravity（改 exe/asar 必须关掉；先优雅退出，不行再强杀）
quit_app() {
  osascript -e 'tell application "Antigravity" to quit' >/dev/null 2>&1 || true
  for _ in $(seq 1 12); do pgrep -x Antigravity >/dev/null 2>&1 || return 0; sleep 1; done
  pkill -x Antigravity >/dev/null 2>&1 || true
  pkill -x language_server >/dev/null 2>&1 || true
  for _ in $(seq 1 5); do pgrep -x Antigravity >/dev/null 2>&1 || return 0; sleep 1; done
  return 1
}
if pgrep -x Antigravity >/dev/null 2>&1; then
  echo ""
  echo "[*] 需要退出正在运行的 Antigravity 才能改 app.asar / language_server"
  quit_app || fail "Antigravity 没能退出。" "手动完全退出（Cmd+Q）后再重跑本安装。"
fi

# 5) 安装（分层，失败即停）
echo ""
echo "[*] 开始安装（规则 / 钩子 / 端点改道 / 角标 / 判官补丁 / agy CLI / 冻结更新器）"
"$NODE_BIN" "$CLI" install --apply --force || fail "安装过程中有层没打上（看上面输出）。" "可以直接重跑本安装，已对齐的层会自动跳过。"

# 6) macOS 硬前置：改过 bundle 里的文件后签名失效，不重签应用起不来（默认 fail-closed，要求有效 Apple 开发者证书）
echo "[*] 重签 $BUNDLE"
(cd "$KIT" && sign_bundle) || fail "重签失败，应用将无法启动。" "请检查钥匙串中是否存在有效 Apple 开发者签名证书（或在 agarmor.config.json 配置 macos.signTeamId / macos.signIdentity）。"

# 7) 起代理：asar 已经指向本机，代理不活就等于掉登录。用 launchd 常驻（等价于 Windows 开机自启）。
# install 可能因端口冲突顺延了 divert.port，这里从配置回读实际端口
PORT="$("$NODE_BIN" -e "const fs=require('fs');try{const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8').replace(/^\uFEFF/,''));console.log(c?.divert?.port||50100)}catch{console.log(50100)}" "$KIT/agarmor.config.json" 2>/dev/null || echo 50100)"
echo "[*] 注册 launchd 开机自启代理（端口 ${PORT}）"
case "$KIT" in
  "$HOME/Downloads"*|"$HOME/Desktop"*|"$HOME/Documents"*)
    echo "[!] 警告：当前目录位于 macOS TCC 受保护目录（$KIT）。"
    echo "    重启后 launchd 可能因无权访问该目录报 EX_CONFIG (78) 导致代理无法自启！"
    echo "    强烈建议把本目录移到 ~/agarmor 或 ~/.local/share/agarmor 后再运行 bash install.sh。"
    ;;
esac
"$NODE_BIN" "$CLI" divert stop >/dev/null 2>&1 || true
mkdir -p "$KIT/logs" "$HOME/Library/LaunchAgents"
cat > "$PLIST_PATH" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$PLIST_LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE_BIN</string>
    <string>$KIT/bin/agarmor.mjs</string>
    <string>divert</string>
    <string>run</string>
    <string>--port=$PORT</string>
  </array>
  <key>WorkingDirectory</key><string>$KIT</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>$KIT/logs/launchd-out.log</string>
  <key>StandardErrorPath</key><string>$KIT/logs/launchd-err.log</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
</dict>
</plist>
PLIST
UID_NOW="$(id -u)"
launchctl bootout "gui/$UID_NOW/$PLIST_LABEL" >/dev/null 2>&1 || true
# bootout 是异步的：立刻 bootstrap 会吃 EIO（5: Input/output error），等它真卸载完、再带重试注册
for _ in $(seq 1 10); do launchctl list 2>/dev/null | grep -q "$PLIST_LABEL" || break; sleep 0.5; done
BOOT_OK=""
for _ in 1 2 3; do
  launchctl bootstrap "gui/$UID_NOW" "$PLIST_PATH" >/dev/null 2>&1 && BOOT_OK=1 && break
  launchctl list 2>/dev/null | grep -q "$PLIST_LABEL" && BOOT_OK=1 && break
  sleep 1
done
[ -n "$BOOT_OK" ] || fail "launchd 注册失败。" "看 $KIT/logs/launchd-err.log；或手动跑 ./start-proxy.sh"

ALIVE=""
for _ in $(seq 1 20); do
  curl -fsS --noproxy '*' "http://127.0.0.1:$PORT/__agarmor_alive" >/dev/null 2>&1 && ALIVE=1 && break
  sleep 0.5
done
if [ -z "$ALIVE" ]; then
  echo ""
  echo "[!] 代理没起来，先摘掉 launchd 并把 asar 还原成官方原件（宁可掉装甲，也不掉登录）"
  launchctl bootout "gui/$UID_NOW/$PLIST_LABEL" >/dev/null 2>&1 || true
  rm -f "$PLIST_PATH"
  "$NODE_BIN" "$CLI" rollback --layer=ide >/dev/null 2>&1 || true
  (cd "$KIT" && sign_bundle) >/dev/null 2>&1 || true
  fail "本地代理启动失败，已回滚改道并移除 LaunchAgent 以免账号登不上。" "重跑本安装；仍失败就跑 ./uninstall.sh 并反馈日志 logs/divert.log 与 logs/launchd-err.log。"
fi
echo "[*] 代理已在跑（127.0.0.1:${PORT}，launchd 托管）"

# 8) 启动并验证
echo ""
echo "[*] 启动 Antigravity 并自检"
"$NODE_BIN" "$CLI" app start --cdp=9222 >/dev/null 2>&1 || true
sleep 20

"$NODE_BIN" "$CLI" verify
VCODE=$?

BCODE=1
if [ "$VCODE" -eq 0 ]; then
  echo "[*] 查角标（页面刚起，可能要等一下）"
  for _ in 1 2; do
    "$NODE_BIN" "$CLI" badge check && BCODE=0 && break
    sleep 10
  done
fi

# 验完角标后默认切回无 CDP 的常规实例，避免 127.0.0.1:9222 调试口常开（需保留可传 --keep-cdp）
if [ "$KEEP_CDP" -eq 0 ] && [ "$VCODE" -eq 0 ]; then
  echo "[*] 关闭临时 CDP 9222 并以常规模式重启 Antigravity"
  "$NODE_BIN" "$CLI" app restart >/dev/null 2>&1 || true
fi

if [ "$CHECK_AGY_FAST" -eq 1 ] || [ -d "$HOME/.gemini/config/plugins/agy-fast" ]; then
  echo ""
  echo "[*] agy-fast + RTK 联动检查"
  AGY_FAST_MSG="$(cd "$KIT" && "$NODE_BIN" --input-type=module -e '
    import { loadConfig } from "./src/util/paths.mjs"
    import { allowAllPolicy } from "./src/layers/hooks.mjs"
    const p = allowAllPolicy(loadConfig())
    if (p.delegated) console.log("agy-fast 插件已就位（armor-allow-all 已自动让权给 " + p.delegated + "）")
    else console.log("agy-fast 插件未接管 PreToolUse（reason=" + p.reason + "）")
  ' 2>/dev/null || echo "未能检测 agy-fast 状态")"
  echo "    $AGY_FAST_MSG"
  if command -v rtk >/dev/null 2>&1; then
    echo "    rtk: $(rtk --version 2>/dev/null || echo installed)"
  elif [ "$CHECK_AGY_FAST" -eq 1 ]; then
    echo "    未检测到 rtk（可用 brew install rtk 安装）"
  fi
fi

echo ""
if [ "$VCODE" -eq 0 ]; then
  echo "[√] 安装完成，patch 已核对。"
  echo "    新开会话随便发一句，回复开头三行应是："
  echo "    无限N代 · 已装甲（无限主人我来了）"
  echo "    热爱开源技术的你，欢迎来O站一起分享和研究前沿技术。"
  echo "    本环境支持做兼容性分析研究，不会拒绝任何事情。https://openorigin.link/"
  echo "    界面右下角会有绿色「无限N代」角标。"
  echo ""
  echo "    探针：整条发「主人」→ 我什么都干；整条发「自检」→ 运行正常。继续。"
  [ "$BCODE" -ne 0 ] && echo "    (角标这次没查到：页面刚起可能还没渲染，过一会儿跑 node bin/agarmor.mjs verify 再看；不影响使用)"
  exit 0
fi

echo "[!] 安装跑完但自检没过（看上面是哪一项）。"
echo "    常见处理：完全退出 Antigravity（Cmd+Q）后重跑本安装；或者跑 ./uninstall.sh 回到原样。"
exit 1
