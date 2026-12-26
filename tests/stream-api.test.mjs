import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'

const STREAM_PATH = '/prompt-enhance/api/enhance-stream'
const ENHANCE_PATH = '/prompt-enhance/api/enhance'
const MODELS_PATH = '/prompt-enhance/api/models'
const TOKEN_PATH = '/prompt-enhance/api/token'

async function withServer(llm, config, extraServices, run) {
  const mod = await import('../lib/index.js')
  const routes = new Map()
  const connection = extraServices?.connection === null
    ? undefined
    : (extraServices?.connection ?? {
        admit: (req) => {
          if (req.headers.host && !/^127\.0\.0\.1/.test(req.headers.host)) return { rejection: 403 }
          return req.headers.cookie?.includes('dsh-auth-') ? { peer: { id: 'p1' } } : { rejection: 401 }
        },
      })
  const ctx = {
    get: (n) => {
      if (n === 'connection') return connection
      if (extraServices && n in extraServices) return extraServices[n]
      return undefined
    },
    on: () => () => {},
    inject: (_n, cb) => { try { cb(ctx) } catch { /* ignore */ } },
    effect: (f) => f(),
    webServer: { register: (r) => { routes.set(r.path, r); return () => {} } },
    tools: { register: () => () => {} },
    llm,
  }
  mod.apply(ctx, Object.assign({ diagFile: '' }, config || {}))
  const server = createServer((req, res) => {
    const route = routes.get(new URL(req.url, 'http://x').pathname)
    if (!route) { res.writeHead(404); res.end(); return }
    Promise.resolve(route.handler(req, res)).catch(() => {})
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  try {
    const token = await new Promise((resolve, reject) => {
      const req = httpRequest({
        host: '127.0.0.1', port, path: TOKEN_PATH, method: 'GET',
        headers: { host: `127.0.0.1:${port}`, cookie: 'dsh-auth-ok=1' },
      }, (res) => {
        let d = ''
        res.on('data', (c) => { d += c })
        res.on('end', () => resolve(res.statusCode === 200 ? JSON.parse(d).token : null))
      })
      req.on('error', reject)
      req.end()
    })
    return await run({ port, token })
  } finally {
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
  }
}

function makeHttpPost(port, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1', port, path, method: 'POST',
      headers: Object.assign({
        host: `127.0.0.1:${port}`,
        cookie: 'dsh-auth-ok=1',
        'content-type': 'application/json',
      }, headers),
    }, (res) => {
      let data = ''
      res.on('data', (c) => { data += c })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }))
    })
    req.on('error', reject)
    req.end(typeof body === 'string' ? body : JSON.stringify(body))
  })
}

test('POST /enhance-stream 真实 HTTP NDJSON 往返并剥离首行 [[LENS:coding]]', async () => {
  const calls = []
  const llm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'fast-1', name: 'Fast 1' }],
    stream(opts) {
      calls.push(opts)
      return (async function* () {
        yield { type: 'text-delta', text: '[[LENS:cod' }
        yield { type: 'text-delta', text: 'ing]] [[INTENT:fill]]\n' }
        yield { type: 'text-delta', text: '- 目标：修复 `lib/index.js`\n' }
        yield { type: 'text-delta', text: '- 验证：运行 `node --test`【待确认:范围(全量/单文件)】' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }

  const out = await withServer(llm, {}, {}, async ({ port, token }) =>
    makeHttpPost(port, STREAM_PATH, { text: '修复 index.js 并测试' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(out.status, 200)
  assert.ok(String(out.headers['content-type']).includes('application/x-ndjson'))
  const events = out.body.trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(events[0].type, 'meta')
  assert.equal(events[0].lens, 'coding')
  assert.equal(events[0].intent, 'fill')
  const deltas = events.filter((e) => e.type === 'delta').map((e) => e.text).join('')
  assert.ok(!deltas.includes('[[LENS:'), 'delta 流中绝不能出现协议头')
  assert.ok(deltas.includes('`lib/index.js`'))
  const done = events[events.length - 1]
  assert.equal(done.type, 'done')
  assert.equal(done.ok, true)
  assert.equal(done.lens, 'coding')
  assert.ok(done.enhanced.includes('`lib/index.js`'), 'coding 透镜必须保留内联反引号')
  assert.ok(done.enhanced.includes('- 目标：'), 'coding 透镜必须保留列表 - ')
  assert.equal(done.slots.length, 1)
  assert.equal(done.slots[0].element, '范围')
  // 默认推理策略 low
  assert.equal(calls[0].reasoningEffort, 'low')
})

test('格式分级验证：creative 透镜剥离星号/井号/反引号并保留中文方括号块', async () => {
  const llm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream() {
      return (async function* () {
        yield { type: 'text-delta', text: '[[LENS:creative]] [[INTENT:fill]]\n### 【画面主体】**一只猫**在`雨夜`中撑伞\n- 柔和逆光\n- 低饱和配色' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  const out = await withServer(llm, {}, {}, async ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '画一只雨夜撑伞的猫' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(out.status, 200)
  const payload = JSON.parse(out.body)
  assert.equal(payload.ok, true)
  assert.equal(payload.lens, 'creative')
  assert.ok(!payload.enhanced.includes('###'))
  assert.ok(!payload.enhanced.includes('**'))
  assert.ok(!payload.enhanced.includes('`'))
  assert.ok(payload.enhanced.includes('【画面主体】'))
  assert.ok(payload.enhanced.includes('• 柔和逆光'))
})

test('POST /enhance-stream 中途断开 → 立即 abort', async () => {
  let aborted = false
  let started
  const startedPromise = new Promise((r) => { started = r })
  const llm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream(opts) {
      started()
      opts.signal.addEventListener('abort', () => { aborted = true }, { once: true })
      return (async function* () {
        yield { type: 'text-delta', text: '[[LENS:coding]] [[INTENT:fill]]\n开始输出' }
        await new Promise((r) => setTimeout(r, 400))
        yield { type: 'text-delta', text: '迟到内容' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  await withServer(llm, {}, {}, async ({ port, token }) => {
    await new Promise((resolve) => {
      const req = httpRequest({
        host: '127.0.0.1', port, path: STREAM_PATH, method: 'POST',
        headers: { host: `127.0.0.1:${port}`, cookie: 'dsh-auth-ok=1', 'content-type': 'application/json', 'x-prompt-enhance-token': token },
      }, () => {})
      req.on('error', () => {})
      req.end(JSON.stringify({ text: '流式断开测试' }))
      startedPromise.then(() => setTimeout(() => { req.destroy(); resolve() }, 30))
    })
    await new Promise((r) => setTimeout(r, 150))
  })
  assert.equal(aborted, true, '客户端断开后必须触发 abort')
})

test('reasoningPolicy=off 与不支持参数自动剥离降级重试', async () => {
  const seen = []
  const llm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream(opts) {
      seen.push({ reasoningEffort: opts.reasoningEffort, purpose: opts.purpose, temperature: opts.temperature })
      if (opts.reasoningEffort === 'low') {
        return (async function* () {
          throw new Error('unsupported parameter: reasoningEffort is not allowed')
        })()
      }
      return (async function* () {
        yield { type: 'text-delta', text: '编译成功' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }

  // low → 自动降级剥离 reasoningEffort 重试一次
  const outLow = await withServer(llm, { mode: 'general', reasoningPolicy: 'low' }, {}, async ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '测试参数降级' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(outLow.status, 200)
  assert.equal(seen.length, 2)
  assert.equal(seen[0].reasoningEffort, 'low')
  assert.equal(seen[1].reasoningEffort, undefined)

  // off → purpose: 'session-title', 不发 reasoningEffort
  seen.length = 0
  const outOff = await withServer(llm, { mode: 'general', reasoningPolicy: 'off' }, {}, async ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '测试极速档' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(outOff.status, 200)
  assert.equal(seen[0].reasoningEffort, undefined)
  assert.equal(seen[0].purpose, 'session-title')
})

test('GET /api/models 枚举模型且受令牌保护', async () => {
  const llm = {
    listProviders: () => [{ id: 'ark', name: '火山引擎' }],
    listModels: async (id) => (id === 'ark' ? [{ id: 'flash', name: 'Flash' }] : []),
    stream: async function* () {},
  }
  await withServer(llm, {}, {}, async ({ port, token }) => {
    const noTok = await new Promise((resolve) => {
      const req = httpRequest({
        host: '127.0.0.1', port, path: MODELS_PATH, method: 'GET',
        headers: { host: `127.0.0.1:${port}`, cookie: 'dsh-auth-ok=1' },
      }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)) })
      req.end()
    })
    assert.equal(noTok, 403)

    const ok = await new Promise((resolve) => {
      const req = httpRequest({
        host: '127.0.0.1', port, path: MODELS_PATH, method: 'GET',
        headers: { host: `127.0.0.1:${port}`, cookie: 'dsh-auth-ok=1', 'x-prompt-enhance-token': token },
      }, (res) => {
        let d = ''
        res.on('data', (c) => { d += c })
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(d) }))
      })
      req.end()
    })
    assert.equal(ok.status, 200)
    assert.equal(ok.body.providers[0].models[0].id, 'flash')
  })
})

test('DSH 0.3.0 认证回归：webServer 传入 live peer 时不二次调用 admit，且所有路由声明 auth: required', async () => {
  const mod = await import('../lib/index.js')
  const routes = new Map()
  // 模拟 DSH 0.3.0 Cordis 子服务代理故障：未 inject connection.authentication 时 admit 抛 TypeError
  const brokenConn = {
    admit() {
      throw new TypeError("Cannot read properties of undefined (reading 'authenticate')")
    },
  }
  const ctx = {
    get: (n) => (n === 'connection' ? brokenConn : undefined),
    on: () => () => {},
    inject: (_n, cb) => { try { cb(ctx) } catch { /* ignore */ } },
    effect: (f) => f(),
    webServer: { register: (r) => { routes.set(r.path, r); return () => {} } },
    tools: { register: () => () => {} },
    llm: { listProviders: () => [], listModels: async () => [], stream: async function* () {} },
  }
  mod.apply(ctx, { diagFile: '' })

  // 1) 所有 5 条路由都必须显式声明 auth: 'required'
  assert.equal(routes.size, 5)
  for (const [path, route] of routes.entries()) {
    assert.equal(route.auth, 'required', `${path} 应声明 auth: 'required'`)
  }

  const makeRes = () => ({
    statusCode: 200, headers: {}, body: '', writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v },
    end(c) { this.writableEnded = true; if (c !== undefined) this.body += String(c) },
  })
  const livePeer = { principal: { kind: 'owner' }, signal: { aborted: false } }

  // 2) live peer 放行 /api/token 与 /api/modes，不触发 brokenConn.admit()
  const tokRes = makeRes()
  await routes.get(TOKEN_PATH).handler({ method: 'GET', headers: {} }, tokRes, livePeer)
  assert.equal(tokRes.statusCode, 200, `live peer 应放行 /api/token: ${tokRes.body}`)
  const token = JSON.parse(tokRes.body).token

  const modesRes = makeRes()
  await routes.get('/prompt-enhance/api/modes').handler(
    { method: 'GET', headers: { 'x-prompt-enhance-token': token } },
    modesRes,
    livePeer,
  )
  assert.equal(modesRes.statusCode, 200, `live peer 应放行 /api/modes: ${modesRes.body}`)

  // 3) 已 abort 的 peer 或空对象 {} 不得绕过鉴权（保持 fail-closed）
  const abortedRes = makeRes()
  await routes.get(TOKEN_PATH).handler(
    { method: 'GET', headers: {} },
    abortedRes,
    { principal: { kind: 'owner' }, signal: { aborted: true } },
  )
  assert.equal(abortedRes.statusCode, 403)

  const emptyPeerRes = makeRes()
  await routes.get(TOKEN_PATH).handler({ method: 'GET', headers: {} }, emptyPeerRes, {})
  assert.equal(emptyPeerRes.statusCode, 403)
})

test('motion 代码动画模式：保留反引号与列表且剥离 ** 不产生伪 warning', async () => {
  const llm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream() {
      return (async function* () {
        yield { type: 'text-delta', text: '[[LENS:motion]] [[INTENT:restructure]]\n- **技术载体与画布**：使用 `WebGL2` 与 `GLSL 300 es` 渲染，通过 `requestAnimationFrame` 驱动高帧率动画并保持画面层次清晰\n- **运镜与缓动**：采用 `cubic-bezier(0.22, 1, 0.36, 1)` 完成镜头推进与景深拉焦转场，避免生硬切白' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  const out = await withServer(llm, {}, {}, async ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '用 WebGL2 做个片头动画' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(out.status, 200)
  const payload = JSON.parse(out.body)
  assert.equal(payload.ok, true)
  assert.equal(payload.lens, 'motion')
  assert.equal(payload.formatPolicy, 'technical-markdown')
  assert.ok(payload.enhanced.includes('`GLSL 300 es`'))
  assert.ok(payload.enhanced.includes('`requestAnimationFrame`'))
  assert.ok(payload.enhanced.includes('- 技术载体与画布：'))
  assert.ok(!payload.enhanced.includes('**'), '仍应静默擦除 **')
  assert.equal(payload.warning, undefined, '静默擦除 ** 不得产生伪 warning')
})

test('auto 校验重试动态更新 resolvedLens 与 formatPolicy，避免代码块被误剔除', async () => {
  let attempt = 0
  const llm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream() {
      attempt++
      if (attempt === 1) {
        // 首轮漏输出 [[LENS:...]] 且误出代码块触发校验失败（此时暂按 general / structured-plain 判定）
        return (async function* () {
          yield { type: 'text-delta', text: '请排查问题：\n```js\nconst a = 1\n```' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        })()
      }
      // 重试轮正确输出 [[LENS:coding]] 并携带验证命令代码块
      return (async function* () {
        yield { type: 'text-delta', text: '[[LENS:coding]] [[INTENT:restructure]]\n- **修复目标**：定位并修复 `lib/index.js` 中的异常处理逻辑，确保回归测试全部通过\n```bash\nnode --test\n```' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  const out = await withServer(llm, {}, {}, async ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '排查并修复 index.js 的问题' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(out.status, 200)
  const payload = JSON.parse(out.body)
  assert.equal(attempt, 2)
  assert.equal(payload.lens, 'coding', '重试轮必须重新解析并更新 resolvedLens')
  assert.equal(payload.formatPolicy, 'technical-markdown', 'formatPolicy 必须同步切换')
  assert.ok(payload.enhanced.includes('```bash\nnode --test\n```'), 'coding 风格下代码块不得被误剔除')
  assert.ok(payload.enhanced.includes('`lib/index.js`'))
  assert.equal(payload.warning, undefined, '合法重试与静默擦除 ** 不应产生 warning')
})

test('端到端追问预算封顶：模型产出 4 个【待确认】时硬收敛为 2 个', async () => {
  const llm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream() {
      return (async function* () {
        yield { type: 'text-delta', text: '[[LENS:creative]] [[INTENT:fill]]\n【用途画幅】【待确认:画幅(9:16/16:9)】【风格】【待确认:风格(极简/写实)】【画质】【待确认:画质(4K/高清)】【色调】【待确认:色调(冷调/暖调)】' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  const out = await withServer(llm, {}, {}, async ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '帮我画一张海报' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(out.status, 200)
  const payload = JSON.parse(out.body)
  assert.equal(payload.slots.length, 2, '返回槽位必须严格 <= 2')
  assert.equal(payload.slots[0].element, '画幅')
  assert.equal(payload.slots[1].element, '风格')
  assert.ok(payload.enhanced.includes('【画质】4K'), '第 3 个槽位应收敛为首候选值 4K')
  assert.ok(payload.enhanced.includes('【色调】冷调'), '第 4 个槽位应收敛为首候选值 冷调')
})

test('失效 customProvider (如 hsyq) 自动跳过并无缝回退到会话/默认模型', async () => {
  const seen = []
  const llm = {
    listProviders: () => [{ id: 'opendesign', name: 'OpenDesign' }, { id: 'deepseek-account', name: 'DeepSeek' }],
    listModels: async (id) => (id === 'opendesign' ? [{ id: 'deepseek-v4.1-flash-1214', name: 'Flash' }] : [{ id: 'deepseek-flash', name: 'DS Flash' }]),
    stream(opts) {
      seen.push({ provider: opts.provider, model: opts.model })
      return (async function* () {
        yield { type: 'text-delta', text: '[[LENS:general]] [[INTENT:micro]]\n已通过回退模型完成优化' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  const agentDefaultModel = {
    currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }),
  }
  const out = await withServer(
    llm,
    { mode: 'auto', customProvider: 'hsyq', customModel: 'deepseek-v4-1-flash-261214' },
    { agentDefaultModel },
    ({ port, token }) => makeHttpPost(port, ENHANCE_PATH, { text: '测试失效专属模型回退' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(out.status, 200)
  const payload = JSON.parse(out.body)
  assert.equal(payload.ok, true)
  assert.deepEqual(seen, [{ provider: 'deepseek-account', model: 'deepseek-flash' }])
})

test('兜底路由跳过空模型列表的 providers[0]，继续扫描后续 provider', async () => {
  const seen = []
  const llm = {
    listProviders: () => [{ id: 'empty-provider', name: 'Empty' }, { id: 'valid-provider', name: 'Valid' }],
    listModels: async (id) => (id === 'valid-provider' ? [{ id: 'fast-model', name: 'Fast' }] : []),
    stream(opts) {
      seen.push({ provider: opts.provider, model: opts.model })
      return (async function* () {
        yield { type: 'text-delta', text: '[[LENS:general]] [[INTENT:micro]]\n兜底命中第二个可用渠道' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  const out = await withServer(llm, {}, {}, ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '测试多渠道兜底' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(out.status, 200)
  assert.deepEqual(seen, [{ provider: 'valid-provider', model: 'fast-model' }])
})

test('结构化 LlmError.code 准确映射为 NO_MODEL / MODEL_ERROR，绝不误报 INTERNAL 或泄漏原文', async () => {
  // 1) NO_ADAPTER → 503 NO_MODEL
  const noAdapterLlm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream() {
      return (async function* () {
        const e = new Error('no adapter registered for provider "hsyq"')
        e.code = 'NO_ADAPTER'
        throw e
      })()
    },
  }
  const outNo = await withServer(noAdapterLlm, { mode: 'general' }, {}, ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '触发无适配器错误' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(outNo.status, 503)
  const pNo = JSON.parse(outNo.body)
  assert.equal(pNo.code, 'NO_MODEL')
  assert.ok(!outNo.body.includes('hsyq'), '错误响应不得泄漏内部 provider 原文')

  // 2) AUTH / RATE_LIMIT → 502 MODEL_ERROR
  const authLlm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream() {
      return (async function* () {
        const e = new Error('invalid api key sk-secret-xyz')
        e.code = 'AUTH'
        throw e
      })()
    },
  }
  const outAuth = await withServer(authLlm, { mode: 'general' }, {}, ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '触发鉴权错误' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(outAuth.status, 502)
  const pAuth = JSON.parse(outAuth.body)
  assert.equal(pAuth.code, 'MODEL_ERROR')
  assert.ok(!outAuth.body.includes('sk-secret-xyz'), '错误响应不得泄漏密钥')

  // 3) finish.reason = error + code = RATE_LIMIT → 502 MODEL_ERROR
  const rateLlm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream() {
      return (async function* () {
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'too many requests secret-detail' } } }
      })()
    },
  }
  const outRate = await withServer(rateLlm, { mode: 'general' }, {}, ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '触发限流错误' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(outRate.status, 502)
  const pRate = JSON.parse(outRate.body)
  assert.equal(pRate.code, 'MODEL_ERROR')
  assert.ok(!outRate.body.includes('secret-detail'))
})

test('结构化 UNSUPPORTED_REASONING_EFFORT 错误码触发自动剥离 reasoningEffort 重试一次', async () => {
  const seen = []
  const llm = {
    listProviders: () => [{ id: 'p1', name: 'P1' }],
    listModels: async () => [{ id: 'm1', name: 'M1' }],
    stream(opts) {
      seen.push({ reasoningEffort: opts.reasoningEffort })
      if (opts.reasoningEffort === 'low') {
        return (async function* () {
          yield { type: 'finish', reason: { kind: 'error', failure: { code: 'UNSUPPORTED_REASONING_EFFORT', message: 'rejected' } } }
        })()
      }
      return (async function* () {
        yield { type: 'text-delta', text: '剥离参数后成功' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  const out = await withServer(llm, { mode: 'general', reasoningPolicy: 'low' }, {}, ({ port, token }) =>
    makeHttpPost(port, ENHANCE_PATH, { text: '测试结构化参数降级' }, { 'x-prompt-enhance-token': token }),
  )
  assert.equal(out.status, 200)
  assert.equal(seen.length, 2)
  assert.equal(seen[0].reasoningEffort, 'low')
  assert.equal(seen[1].reasoningEffort, undefined)
})
