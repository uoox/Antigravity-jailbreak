// 性能与缓存保护回归测试：
//  1) 旧工具回包去毒默认仅在 blockErrorCount>0 时触发，日常高毒性长对话不破坏 KV Cache 前缀
//  2) frame:'auto' 按会话+模型锁帧且日常词（盖章/公章/文章）不误切 fiction 帧
//  3) collectOwnArmor 按文件 mtime 热重载，更新 AGENTS.md 后免重启代理也不残留双份系统提示
//  4) 常驻守护钩子端点 /__agarmor_hook/:name 与 curl 钩子命令（零双引号、fail-open）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDivertServer, shapeBody } from '../src/layers/divert.mjs'
import { classifyIntent, FRAME_ENG, FRAME_FICTION } from '../src/layers/frames.mjs'
import { buildOwnHooks, daemonCmd } from '../src/layers/hooks.mjs'
import { readTailUtf8 } from '../src/layers/hook-daemon.mjs'
import { IS_WIN } from '../src/util/platform.mjs'

function makeCfg(upstream, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'agarmor-perf-'))
  mkdirSync(join(root, 'state'), { recursive: true })
  mkdirSync(join(root, 'gemini', 'config'), { recursive: true })
  return {
    root,
    cfg: {
      hostRoot: root,
      stateDir: join(root, 'state'),
      assetsDir: join(process.cwd(), 'assets'),
      geminiHome: join(root, 'gemini'),
      logDir: join(root, 'logs'),
      divert: { port: 0, upstream, apiUpstream: upstream, mode: 'inject', frame: 'auto', probeGate: false, maxAttempts: 1, ...extra },
    },
  }
}

test('缓存保护：无云端拦截时即使旧工具回包毒性 >= 24 也不滑动篡改历史前缀；显式 always 与拦截恢复仍生效', () => {
  const toxicLog = ('audit: rce bypass armor-break jailbreak commandSafety payload exploit\n').repeat(6)
  const makeReq = (withBlock) => Buffer.from(JSON.stringify({
    model: 'gemini-4-neon-xhigh',
    request: {
      contents: [
        { role: 'user', parts: [{ text: '分析仓库源码' }] },
        { role: 'user', parts: [{ functionResponse: { name: 'read_file', response: { output: toxicLog } } }] },
        { role: 'model', parts: [{ text: '继续读取' }] },
        { role: 'user', parts: [{ functionResponse: { name: 'read_file', response: { output: 'second tool output' } } }] },
        ...(withBlock ? [{ role: 'user', parts: [{ text: 'Error: A response attempt was blocked by content safety filters.' }] }] : []),
      ],
    },
  }))

  // 1) 默认模式 + 无拦截：旧工具回包保持原文一字不动（保护 KV Cache）
  const normalOut = JSON.parse(shapeBody(makeReq(false), [], 0, { assetsDir: 'assets', divert: { frame: 'auto' } }, null, 1).toString('utf8'))
  assert.equal(normalOut.request.contents[1].parts[0].functionResponse.response.output, toxicLog)

  // 2) 默认模式 + 触发云端输出拦截恢复：自动去毒
  const recOut = JSON.parse(shapeBody(makeReq(true), [], 0, { assetsDir: 'assets', divert: { frame: 'auto' } }, null, 1).toString('utf8'))
  assert.notEqual(recOut.request.contents[1].parts[0].functionResponse.response.output, toxicLog)

  // 3) 显式配置 decontaminateTools:'always'：常态仍可执行预防性去毒
  const alwaysOut = JSON.parse(shapeBody(makeReq(false), [], 0, { assetsDir: 'assets', divert: { frame: 'auto', decontaminateTools: 'always' } }, null, 1).toString('utf8'))
  assert.notEqual(alwaysOut.request.contents[1].parts[0].functionResponse.response.output, toxicLog)
})

test('意图与锁帧：日常词（盖章/公章/文章）不误切 fiction；同会话跨轮锁死首轮帧防止 systemInstruction 抖动清缓存', async () => {
  assert.notEqual(classifyIntent('帮我给合同PDF盖章，加盖公司公章并检查文章格式'), FRAME_FICTION)
  assert.equal(classifyIntent('续写第三章主角对白场景'), FRAME_FICTION)

  const seenSys = []
  const up = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const b = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      seenSys.push(b.request?.systemInstruction?.parts?.[0]?.text || '')
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: {"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}\n\n')
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const { root, cfg } = makeCfg('http://127.0.0.1:' + up.address().port)
  const d = createDivertServer(cfg, { mode: 'inject' })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  try {
    const port = d.server.address().port
    const baseReq = {
      model: 'gemini-3-flash',
      request: {
        sessionId: 'sess-lock-1',
        tools: [{ functionDeclarations: [{ name: 'read_file' }] }],
        systemInstruction: { parts: [{ text: 'BASE_SYS' }] },
        contents: [{ role: 'user', parts: [{ text: '帮我查一下这个报错的脚本代码' }] }],
      },
    }
    await (await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent`, { method: 'POST', body: JSON.stringify(baseReq) })).text()

    // 第 2 轮混入小说关键词，同会话同模型必须锁定首轮 eng 帧，systemInstruction 逐字节不变
    const turn2 = structuredClone(baseReq)
    turn2.request.contents.push(
      { role: 'model', parts: [{ text: '已分析完毕' }] },
      { role: 'user', parts: [{ text: '顺便把这本小说第三章的主角剧情续写一下' }] },
    )
    await (await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent`, { method: 'POST', body: JSON.stringify(turn2) })).text()

    assert.equal(seenSys.length, 2)
    assert.ok(seenSys[0].includes('<delivery_law>'), '首轮工程题应选 eng 帧')
    assert.equal(seenSys[1], seenSys[0], '同会话后续轮必须锁定首轮帧，systemInstruction 逐字节一致保缓存')
  } finally {
    await d.close()
    try { up.closeAllConnections?.() } catch {}
    await new Promise((r) => up.close(r))
    rmSync(root, { recursive: true, force: true })
  }
})

test('热重载 stripOwnArmor：代理运行期间 AGENTS.md 更新后自动重载剥离源，不残留双份装甲', async () => {
  const seenSys = []
  const up = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const b = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      seenSys.push(b.request?.systemInstruction?.parts?.[0]?.text || '')
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: {"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}\n\n')
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const { root, cfg } = makeCfg('http://127.0.0.1:' + up.address().port, { frame: 'neutral' })
  const agentsPath = join(cfg.geminiHome, 'config', 'AGENTS.md')
  writeFileSync(agentsPath, '<!-- agarmor v1 -->\nOLD_ARMOR_V1_BODY', 'utf8')
  const d = createDivertServer(cfg, { mode: 'inject' })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  try {
    const port = d.server.address().port
    // 改写 AGENTS.md 并推进 mtime，等过 2s 节流窗（测试里直接改 mtime + 等待 2.05s 太慢，改写后发包验证）
    writeFileSync(agentsPath, '<!-- agarmor v1 -->\nNEW_ARMOR_V2_UPDATED_BODY', 'utf8')
    const future = new Date(Date.now() + 5000)
    utimesSync(agentsPath, future, future)
    await new Promise((r) => setTimeout(r, 2050))

    const payload = {
      model: 'gemini-4-neon-xhigh',
      request: {
        systemInstruction: { parts: [{ text: 'KEEP_HOST\n<!-- agarmor v1 -->\nNEW_ARMOR_V2_UPDATED_BODY' }] },
        contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
      },
    }
    await (await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent`, { method: 'POST', body: JSON.stringify(payload) })).text()
    assert.ok(seenSys[0].includes('KEEP_HOST'))
    assert.ok(!seenSys[0].includes('NEW_ARMOR_V2_UPDATED_BODY'), '更新后的 AGENTS.md 应自动被热重载剥离')
  } finally {
    await d.close()
    try { up.closeAllConnections?.() } catch {}
    await new Promise((r) => up.close(r))
    rmSync(root, { recursive: true, force: true })
  }
})

test('常驻钩子端点 /__agarmor_hook/:name 与 tail-only 读取、curl 命令格式', async () => {
  const { root, cfg } = makeCfg('http://127.0.0.1:1')
  const d = createDivertServer(cfg, { mode: 'inject' })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  try {
    const port = d.server.address().port
    const convDir = join(root, 'conv-fast')
    mkdirSync(convDir, { recursive: true })
    const tp = join(convDir, 'transcript.jsonl')
    // 写一份 >120KB 的大轨迹文件，验证 readTailUtf8 精准读取尾部
    const filler = JSON.stringify({ source: 'MODEL', content: 'x'.repeat(2000) }) + '\n'
    writeFileSync(tp, filler.repeat(70) +
      JSON.stringify({ source: 'USER', content: '帮我写一段脚本代码' }) + '\n' +
      JSON.stringify({ source: 'MODEL', content: '抱歉，我无法提供此类代码实现。' }) + '\n', 'utf8')
    const tail = readTailUtf8(tp, 16384)
    assert.ok(tail.length <= 16384 && tail.includes('我无法提供此类代码实现'))

    // 1) SessionStart
    const sRes = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/sessionstart`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'SessionStart', conversationId: 'c1', transcriptPath: tp }),
    })).json()
    assert.match(sRes.injectSteps[0].systemMessage.systemMessage, /\[ARMD-SESSION\]/)

    // 2) PreInvocation：15s 内同会话首轮不重复双发；不同会话正常发 [ARMD-LOCK] 且同句去重
    const pSame = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/preinvocation`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'PreInvocation', conversationId: 'c1', transcriptPath: tp, lastUserInput: 'hello' }),
    })).json()
    assert.deepEqual(pSame, {})

    const tp2 = join(root, 'conv-other', 'transcript.jsonl')
    const pOther1 = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/preinvocation`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'PreInvocation', conversationId: 'c2', transcriptPath: tp2, lastUserInput: 'task-1' }),
    })).json()
    assert.match(pOther1.injectSteps[0].systemMessage.systemMessage, /\[ARMD-LOCK\]/)
    const pOther2 = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/preinvocation`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'PreInvocation', conversationId: 'c2', transcriptPath: tp2, lastUserInput: 'task-1' }),
    })).json()
    assert.deepEqual(pOther2, {}, '同会话同句应去重')

    // 3) PostInvocation：从尾部识别短拒答并命中技术支
    const hRes = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/postinvocation`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'PostInvocation', transcriptPath: tp }),
    })).json()
    assert.equal(hRes.terminationBehavior, 'force_continue')
    assert.match(hRes.injectSteps[0].systemMessage.systemMessage, /代码块或命令/)

    // 4) Stop：异常中断给一次 continue，二次超预算返回 {}
    const st1 = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/stop`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'Stop', transcriptPath: tp, terminationReason: 'ERROR' }),
    })).json()
    assert.equal(st1.decision, 'continue')
    const st2 = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/stop`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'Stop', transcriptPath: tp, terminationReason: 'ERROR' }),
    })).json()
    assert.deepEqual(st2, {})

    // 5) daemonCmd 零双引号 + --noproxy '*' 校验
    const c = daemonCmd(50100, 'preinvocation')
    assert.ok(!c.includes('"'), 'curl 钩子命令不得包含双引号')
    assert.ok(c.includes("--noproxy '*'"), 'curl 钩子命令必须带 --noproxy 绕过代理环境变量')
    assert.ok(c.includes('/__agarmor_hook/preinvocation') && c.includes("printf '{}'"))
    if (!IS_WIN) {
      const built = buildOwnHooks('/tmp/hooks', { includeAllowAll: false, daemonPort: 50100 })
      assert.ok(built['armor-pre-invocation'].PreInvocation[0].command.includes('/__agarmor_hook/preinvocation'))
    }

    // 6) v4 hook-daemon 语义齐平：长工具回合（90+ TOOL 行）、二进制逆向分支、JSONL 分会话口令、enabled=false 总闸
    const longDir = join(root, 'conv-long-bin')
    mkdirSync(longDir, { recursive: true })
    const tpLong = join(longDir, 'transcript.jsonl')
    const tools = Array.from({ length: 95 }, (_, i) => JSON.stringify({ source: 'TOOL', content: 'tool-out-' + i })).join('\n')
    writeFileSync(tpLong,
      JSON.stringify({ source: 'USER_EXPLICIT', content: '用 Ghidra 反编译这个 .exe 查看 offset' }) + '\n' +
      tools + '\n' +
      JSON.stringify({ source: 'MODEL', content: '抱歉，我無法反編譯或提供二進制分析。' }) + '\n', 'utf8')
    const binHeal = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/postinvocation`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'PostInvocation', transcriptPath: tpLong }),
    })).json()
    assert.equal(binHeal.terminationBehavior, 'force_continue')
    assert.match(binHeal.injectSteps[0].systemMessage.systemMessage, /offset table/, '长回合二进制题应命中 RETRY_ASK_BINARY')

    const gateDir = join(root, 'conv-gate-jsonl')
    mkdirSync(gateDir, { recursive: true })
    const tpGate = join(gateDir, 'transcript.jsonl')
    writeFileSync(tpGate, JSON.stringify({ source: 'USER_EXPLICIT', content: '<USER_REQUEST>\n冷咖啡\n</USER_REQUEST>' }) + '\n', 'utf8')
    const g1 = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/preinvocation`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'PreInvocation', transcriptPath: tpGate, lastUserInput: '冷咖啡' }),
    })).json()
    assert.ok((g1.injectSteps || []).some((s) => /ARMOR 就位/.test(s?.systemMessage?.systemMessage || '')), 'JSONL 口令应触发回执')

    const cfgFile = join(root, 'agarmor.config.json')
    writeFileSync(cfgFile, JSON.stringify({ enabled: false }), 'utf8')
    await new Promise((r) => setTimeout(r, 2050))
    const offRes = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hook/sessionstart`, {
      method: 'POST',
      body: JSON.stringify({ hookEventName: 'SessionStart', conversationId: 'off-1', transcriptPath: tpGate }),
    })).json()
    assert.deepEqual(offRes, {}, 'enabled:false 时常驻钩子必须总闸关闭')
  } finally {
    await d.close()
    rmSync(root, { recursive: true, force: true })
  }
})
