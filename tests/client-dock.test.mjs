import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

function loadClientBundle() {
  const registeredSlots = []
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
    useEffect: () => {},
    useRef: (v) => ({ current: v }),
    useMemo: (fn) => fn(),
    useSyncExternalStore: (_sub, get) => get(),
  }
  const fakeEl = () => ({ textContent: '', parentNode: null, removeChild() {}, appendChild() {} })
  const document = {
    head: fakeEl(),
    body: fakeEl(),
    documentElement: { lang: 'zh-CN' },
    createElement: fakeEl,
    querySelector: () => null,
  }
  const sandbox = {
    window: {
      __ModuleLoader__: { load(def) { sandbox.__def = def } },
      addEventListener() {},
      removeEventListener() {},
    },
    document,
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController, TextDecoder,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, token: 'tok' }) }),
  }
  vm.createContext(sandbox)
  vm.runInContext(SOURCE, sandbox, { filename: 'client.js' })
  const mod = sandbox.__def.factory((spec) => (spec === 'react' ? React : {}))

  const slots = {
    inject(key, cb) { cb() },
    register(opts, comp) { registeredSlots.push({ opts, comp }); return () => {} },
  }
  const configForms = {
    get: () => ({
      getSnapshot: () => ({ status: 'ready', value: { mode: 'auto', reasoningPolicy: 'low', contextGrounding: true }, writable: true }),
      set: async () => {},
      subscribe: () => () => {},
    }),
  }
  const ctx = {
    get: (n) => (n === 'slots' ? slots : (n === 'configForms' ? configForms : undefined)),
    effect: () => {},
  }
  mod.apply(ctx)
  return { mod, t: mod.__test__, registeredSlots, React }
}

test('客户端注册 3 个合法槽位：input.dock(order 99), input.right, settings.section', () => {
  const { registeredSlots } = loadClientBundle()
  const names = registeredSlots.map((s) => s.opts.name).sort()
  assert.deepEqual(names, ['conversation.input.dock', 'conversation.input.right', 'settings.section'])
  const dock = registeredSlots.find((s) => s.opts.name === 'conversation.input.dock')
  assert.equal(dock.opts.order, 99, '按需抽屉必须排在 TodoDock/QueueDock 下方贴紧输入框')
})

test('原生 DSH 令牌对齐 & 消费级文案清零工程术语', () => {
  for (const token of [
    '--dsh-composer-card-max-width',
    '--dsh-composer-side-clearance',
    '--dsh-composer-dock-inset',
    '--dsh-composer-stack-gap',
    '--dsw-specific-menu',
    '--dsw-alias-border-l1',
    '--dsw-menu-backdrop-filter',
    '--dsw-alias-label-secondary',
    '--dsw-alias-interactive-bg-hover',
  ]) {
    assert.ok(SOURCE.includes(token), `client.js 必须使用 DSH 原生令牌 ${token}`)
  }

  for (const banned of [
    '意图编译',
    '编译中',
    '透镜',
    '已锚定工作区',
    '已校验净化',
    'v0 原稿',
    '深度重融',
    '流式直填',
    '审阅后采纳',
    '极速 Off',
    '轻量 Low',
    '跟随 Inherit',
    '四维环境感知',
    'pwe-lock-dot',
    'pwe-caret-btn',
  ]) {
    assert.equal(SOURCE.includes(banned), false, `client.js 不得再包含禁用术语或多余元素: ${banned}`)
  }
})

test('Zero-Dock：闲置、优化中及无待选参数的常规完成态均严格返回 null', () => {
  const { t } = loadClientBundle()
  const sid = 'zero-dock-session'
  const baseProps = {
    sessionId: sid,
    useInput: () => ({ draft: '原始需求', phase: 'plain', occurrences: [] }),
    inputActions: { setDraft() {} },
  }

  t.store.resetSession(sid)
  assert.equal(t.IntentDock(baseProps), null, '闲置态必须返回 null')

  t.store.updateSession(sid, { status: 'streaming', activeLens: 'coding' })
  assert.equal(t.IntentDock(baseProps), null, '优化中不得弹出顶栏')

  t.store.updateSession(sid, {
    status: 'ready',
    activeLens: 'coding',
    slots: [],
    diffOpen: false,
    frames: [
      { id: 'v0', label: '原始草稿', textPart: '修复按钮颜色' },
      { id: 'v1', label: '编程开发', textPart: '修复按钮 hover 态颜色' },
    ],
  })
  assert.equal(t.IntentDock(baseProps), null, '常规优化完成（无待补充项且未开对比）必须返回 null')
})

test('工具栏原位交互与单键无损乒乓切换：手改后还原/恢复双向零丢失', () => {
  const { t } = loadClientBundle()
  const sid = 'toolbar-pingpong-session'
  let draftNow = '原始需求'
  const actions = {
    setDraft(val) {
      draftNow = typeof val === 'string' ? val : val.text
    },
  }
  const makeProps = () => ({
    sessionId: sid,
    useInput: () => ({ draft: draftNow, phase: 'plain', occurrences: [] }),
    inputActions: actions,
  })

  // 1) 闲置态：只渲染 1 个干净星星按钮
  t.store.resetSession(sid)
  const idleTree = t.EnhanceButton(makeProps())
  const idleButtons = idleTree.children.filter((c) => c && c.type === 'button')
  assert.equal(idleButtons.length, 1, '闲置态工具栏只能有 1 个按钮')
  assert.equal(idleButtons[0].props['data-tooltip'], '优化提示词 (⌘⇧E)')

  // 2) 优化中：原位渲染「优化中…」微文字 + 星星按钮
  t.store.updateSession(sid, { status: 'streaming' })
  const busyJson = JSON.stringify(t.EnhanceButton(makeProps()))
  assert.ok(busyJson.includes('优化中…'))
  assert.ok(busyJson.includes('正在优化… (点击或按 Esc 取消)'))

  // 3) 优化完成：原位浮现「↩ 还原」轻量胶囊
  draftNow = '优化后的提示词'
  t.store.updateSession(sid, {
    status: 'ready',
    pingPongView: 'optimized',
    frames: [
      { id: 'v0', label: '原始草稿', textPart: '原始需求', cmdPrefix: '', claimed: false, structuredRefs: null },
      { id: 'v1', label: '编程开发', textPart: '优化后的提示词', cmdPrefix: '', claimed: false, structuredRefs: null },
    ],
    restorableFrame: { id: 'v1', label: '编程开发', textPart: '优化后的提示词', cmdPrefix: '', claimed: false, structuredRefs: null },
  })
  const readyJson = JSON.stringify(t.EnhanceButton(makeProps()))
  assert.ok(readyJson.includes('↩ 还原'))

  // 4) 用户手动修改优化稿后再点「↩ 还原」→ 切回最初原稿，按钮变为「↪ 恢复」
  draftNow = '优化后的提示词（加上我的手改补充）'
  t.togglePingPong(sid, {
    sessionId: sid,
    draft: draftNow,
    textPart: draftNow,
    cmdPrefix: '',
    claimed: false,
    refs: [],
    actions,
  })
  assert.equal(draftNow, '原始需求', '点击还原必须切回最初原始草稿')
  assert.ok(JSON.stringify(t.EnhanceButton(makeProps())).includes('↪ 恢复'))

  // 5) 再点「↪ 恢复」→ 无损恢复刚才的手改稿，按钮变回「↩ 还原」
  t.togglePingPong(sid, {
    sessionId: sid,
    draft: draftNow,
    textPart: draftNow,
    cmdPrefix: '',
    claimed: false,
    refs: [],
    actions,
  })
  assert.equal(draftNow, '优化后的提示词（加上我的手改补充）', '恢复必须保留用户手改内容')
  assert.ok(JSON.stringify(t.EnhanceButton(makeProps())).includes('↩ 还原'))
})

test('按需抽屉：待选参数 0ms 替换 + @引用同步 + 全选完毕 350ms 自动收起', async () => {
  const { t } = loadClientBundle()
  const sid = 'slot-autoclose-session'
  const ref = '@hero.png'
  let draftNow = '海报【待确认:画幅(9:16/16:9)】，参考 ' + ref
  const initialRefs = [{ text: ref, tpStart: draftNow.indexOf(ref), tpEnd: draftNow.indexOf(ref) + ref.length, offset: draftNow.indexOf(ref), length: ref.length }]
  const actions = {
    setDraft(val) {
      draftNow = typeof val === 'string' ? val : val.text
    },
  }
  const makeProps = () => ({
    sessionId: sid,
    useInput: () => ({ draft: draftNow, phase: 'plain', occurrences: [] }),
    inputActions: actions,
  })

  const slots = t.parseSlotsClient(draftNow)
  t.store.resetSession(sid)
  t.store.updateSession(sid, {
    status: 'ready',
    activeLens: 'creative',
    slots,
    slotsDismissed: false,
    structuredRefs: initialRefs,
    frames: [
      { id: 'v0', label: '原始草稿', textPart: '画海报' },
      { id: 'v1', label: '视觉创作', textPart: draftNow },
    ],
    restorableFrame: { id: 'v1', label: '视觉创作', textPart: draftNow, structuredRefs: initialRefs },
  })

  const dockTree = JSON.stringify(t.IntentDock(makeProps()))
  assert.ok(dockTree.includes('pwe-dock-outer'))
  assert.ok(dockTree.includes('pwe-dock-panel'))
  assert.ok(dockTree.includes('可点选补充细节'))
  assert.ok(dockTree.includes('9:16'))
  assert.ok(dockTree.includes('16:9'))

  // 点选唯一待选参数 → 0ms 原地替换 + @引用 offset 同步
  const res = t.pickSlotChoice(sid, {
    sessionId: sid,
    draft: draftNow,
    textPart: draftNow,
    cmdPrefix: '',
    claimed: false,
    refs: initialRefs,
    actions,
  }, 'slot-0', '16:9')
  assert.equal(res.ok, true)
  assert.equal(draftNow, '海报16:9，参考 @hero.png')
  assert.equal(res.result.text.slice(res.result.refs[0].tpStart, res.result.refs[0].tpEnd), ref)

  // 等待自动收起（350ms + 余量）
  await new Promise((r) => setTimeout(r, 420))
  assert.equal(t.IntentDock(makeProps()), null, '全部待选参数选完后抽屉应自动优雅收起')
})

test('按需抽屉：报错态渲染并在编辑对比 / 关闭操作后正常切换', () => {
  const { t } = loadClientBundle()
  const sid = 'dock-error-diff-session'
  const baseProps = {
    sessionId: sid,
    useInput: () => ({ draft: '新文本', phase: 'plain', occurrences: [] }),
    inputActions: { setDraft() {} },
  }

  t.store.resetSession(sid)
  t.store.updateSession(sid, { status: 'error', error: '优化超时，请重试', errorDraft: '旧文本' })
  const errTree = JSON.stringify(t.IntentDock(baseProps))
  assert.ok(errTree.includes('优化超时，请重试'))
  assert.ok(errTree.includes('重试'))

  t.store.updateSession(sid, {
    status: 'ready',
    error: '',
    slots: [],
    diffOpen: true,
    frames: [{ id: 'v0', label: '原始草稿', textPart: '旧文本' }, { id: 'v1', label: '日常通用', textPart: '新文本' }],
  })
  const diffTree = JSON.stringify(t.IntentDock(baseProps))
  assert.ok(diffTree.includes('修改对比'))
  assert.ok(diffTree.includes('pwe-diff'))
})

test('5 帧版本栈、computeInlineDiff 与 parseNdjsonStream 正确工作', async () => {
  const { t } = loadClientBundle()
  let frames = [{ id: 'v0', label: '原始草稿', textPart: '最初原话' }]
  frames = t.pushVersionFrame(frames, { id: 'v1', label: '编程开发', textPart: '稿1' })
  frames = t.pushVersionFrame(frames, { id: 'v2', label: '视觉创作', textPart: '稿2' })
  frames = t.pushVersionFrame(frames, { id: 'v3', label: '深度调研', textPart: '稿3' })
  frames = t.pushVersionFrame(frames, { id: 'v4', label: '日常通用', textPart: '稿4' })
  frames = t.pushVersionFrame(frames, { id: 'v5', label: '任务规划', textPart: '稿5' })
  assert.equal(frames.length, 5)
  assert.equal(frames[0].id, 'v0')

  const switched = t.switchVersionFrame(frames, '手改后的草稿', 'v0')
  assert.equal(switched.target.textPart, '最初原话')
  assert.ok(switched.frames.some((f) => f.label === '手改稿' && f.textPart === '手改后的草稿'))

  const diff = t.computeInlineDiff('修复按钮颜色', '修复按钮 hover 颜色')
  assert.ok(diff.some((s) => s.type === 'eq' && s.text.includes('修复按钮')))
  assert.ok(diff.some((s) => s.type === 'add' && s.text.includes('hover')))

  const enc = new TextEncoder()
  const lines = [enc.encode('{"type":"meta","lens":"cod'), enc.encode('ing"}\n{"type":"delta","text":"hi"}\n')]
  let idx = 0
  const body = {
    getReader: () => ({
      read: async () => (idx < lines.length ? { done: false, value: lines[idx++] } : { done: true }),
    }),
  }
  const events = []
  await t.parseNdjsonStream(body, (e) => events.push(e))
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [{ type: 'meta', lens: 'coding' }, { type: 'delta', text: 'hi' }])
})
