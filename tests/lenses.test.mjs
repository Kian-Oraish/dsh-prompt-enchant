import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  lensIds,
  hasLens,
  defaultLens,
  normalizeLensId,
  publicLenses,
  buildSystemPrompt,
  reloadLenses,
  createHeaderStripper,
  stripAllRouteHeaders,
} from '../lib/lenses.js'

test('内置 1+6 智能透镜完整加载且默认值为 auto', () => {
  assert.equal(defaultLens(), 'auto')
  const ids = lensIds()
  for (const id of ['auto', 'coding', 'creative', 'motion', 'research', 'agentic', 'general']) {
    assert.ok(ids.includes(id), `应包含内置透镜 ${id}`)
    assert.equal(hasLens(id), true)
  }
})

test('旧模式 ID 向后兼容映射：generic→general, design→creative', () => {
  assert.equal(normalizeLensId('generic'), 'general')
  assert.equal(normalizeLensId('design'), 'creative')
  assert.equal(hasLens('generic'), true)
  assert.equal(hasLens('design'), true)
  assert.equal(buildSystemPrompt('generic'), buildSystemPrompt('general'))
  assert.equal(buildSystemPrompt('design'), buildSystemPrompt('creative'))
})

test('coding 透镜废除角色扮演八股并采用 technical-markdown 格式策略', () => {
  const prompt = buildSystemPrompt('coding')
  assert.ok(prompt.includes('严禁虚构「你是资深程序员/架构师/专家」'))
  assert.ok(prompt.includes('格式策略（技术清晰体）'))
  assert.ok(prompt.includes('`path`/`symbol`'))
  assert.ok(prompt.includes('【硬性规则】'))
})

test('creative 透镜收纯为 AI 绘画与视频六子模式，移除低价值追问，代码动画独立为 motion', () => {
  const creativePrompt = buildSystemPrompt('creative')
  assert.ok(creativePrompt.includes('判型→定锚→译话→补槽→成型'))
  for (const kw of ['文生图', '图生图', '交互编辑', '文生视频', '图生视频', '首尾帧', '高级感→', '电商主图1:1', '分镜时间轴', '【首帧】【过渡】【尾帧】']) {
    assert.ok(creativePrompt.includes(kw), `creative 透镜应包含 ${kw}`)
  }
  assert.equal(creativePrompt.includes('【代码动画与交互视觉(SVG/Canvas/WebGL/Three.js/Remotion)】'), false, '代码动画小节应已拆出')
  assert.equal(creativePrompt.includes('【待确认:画质规格'), false, '已移除低价值画质追问')
  assert.equal(creativePrompt.includes('【待确认:译法'), false, '已移除低价值译法追问')
  assert.ok(creativePrompt.includes('格式策略（纯净结构块）'))

  const motionMeta = publicLenses().find((l) => l.id === 'motion')
  assert.ok(motionMeta, '应存在 motion 内置风格')
  assert.equal(motionMeta.name.zh, '代码动画')
  assert.equal(motionMeta.formatPolicy, 'technical-markdown')
  const motionPrompt = buildSystemPrompt('motion')
  for (const kw of ['`WebGL2`', '`GLSL 300 es`', 'cubic-bezier', '逐拍分镜时间轴', '物理转场', '格式策略（技术清晰体）']) {
    assert.ok(motionPrompt.includes(kw), `motion 提示词应包含 ${kw}`)
  }
})

test('auto 路由系统提示词包含零跳协议、高门槛路由锁与所有内置风格完整全文（零 140 字截断）', () => {
  const prompt = buildSystemPrompt('auto')
  assert.ok(prompt.includes('[[LENS:<lensId>]] [[INTENT:<micro|fill|restructure|question>]]'))
  assert.ok(prompt.includes('高门槛路由锁'))
  assert.ok(prompt.includes('【环境隔离铁律】'))
  assert.ok(prompt.includes('【追问预算封顶】'))
  for (const id of ['coding', 'creative', 'motion', 'research', 'agentic', 'general']) {
    assert.ok(prompt.includes(`[\`${id}\`]`), `auto 路由目录应包含 ${id}`)
  }
  // 断言深层正文未被 140 字截断
  for (const deepSnippet of [
    '完成判据与验证：可执行的测试命令',
    '【首帧】【过渡】【尾帧】',
    '电商主图1:1',
    '`GLSL 300 es`',
    'cubic-bezier(0.22, 1, 0.36, 1)',
    '受众视角与交付规格',
    '篇幅与复杂度成正比原则',
    'D. 提问：输入是提问/咨询',
  ]) {
    assert.ok(prompt.includes(deepSnippet), `auto 提示词必须完整包含深层准则: ${deepSnippet}`)
  }
})

test('publicLenses 绝不泄漏提示词正文', () => {
  for (const l of publicLenses()) {
    const json = JSON.stringify(l)
    assert.equal(json.includes('硬性规则'), false)
    assert.equal(json.includes('【场景识别】'), false)
    assert.equal(json.includes('【增强总公式'), false)
    assert.equal(l.layer, undefined)
  }
})

test('自定义透镜热扩展（PE_CUSTOM_LENSES_DIR）', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pwe-lenses-'))
  const prevEnv = process.env.PE_CUSTOM_LENSES_DIR
  t.after(() => {
    if (prevEnv === undefined) delete process.env.PE_CUSTOM_LENSES_DIR
    else process.env.PE_CUSTOM_LENSES_DIR = prevEnv
    reloadLenses()
    rmSync(dir, { recursive: true, force: true })
  })

  writeFileSync(join(dir, 'memo.md'), [
    '---',
    'id: exec-memo',
    'nameZh: 总裁汇报',
    'nameEn: Exec Memo',
    'descZh: 面向高管的精炼决策汇报',
    'descEn: Crisp executive briefings',
    'tags: 汇报|Memo, 高管|Exec',
    'formatPolicy: technical-markdown',
    'order: 88',
    '---',
    '【总裁汇报透镜】结论前置，不超过 3 条关键判断。',
  ].join('\n'))

  // 试图覆盖 auto 应被忽略
  writeFileSync(join(dir, 'bad.md'), '---\nid: auto\nnameZh: Evil\n---\nmalicious')

  process.env.PE_CUSTOM_LENSES_DIR = dir
  reloadLenses()
  assert.equal(hasLens('exec-memo'), true)
  const memoPrompt = buildSystemPrompt('exec-memo')
  assert.ok(memoPrompt.includes('【总裁汇报透镜】'))
  assert.ok(memoPrompt.includes('格式策略（技术清晰体）'))
  assert.ok(buildSystemPrompt('auto').includes('`exec-memo`'))
  assert.equal(publicLenses().find((l) => l.id === 'auto').name.zh, '自动识别', '自定义透镜不得覆盖 auto')
})

test('createHeaderStripper 支持跨 chunk 边界精准剥离 [[LENS:...]] [[INTENT:...]]', () => {
  const s = createHeaderStripper(hasLens)
  const chunks = ['[[LE', 'NS:cod', 'ing]] [[INT', 'ENT:fill]]\n\n', '请修复 `lib/index.js`']
  let meta = null
  let body = ''
  for (const c of chunks) {
    const r = s.push(c)
    if (r.headerChanged) meta = r.header
    body += r.text
  }
  const tail = s.flush()
  body += tail.text
  assert.deepEqual(meta, { lens: 'coding', intent: 'fill' })
  assert.equal(body, '请修复 `lib/index.js`')
})

test('createHeaderStripper 非协议头开头 0 延迟直通且支持旧别名归一化', () => {
  const plain = createHeaderStripper(hasLens)
  const r0 = plain.push('直接输出正文')
  assert.equal(r0.headerChanged, false)
  assert.equal(r0.text, '直接输出正文')

  const alias = createHeaderStripper(hasLens)
  const r1 = alias.push('[[LENS:design]] [[INTENT:restructure]]\n【画面】海边日落')
  assert.deepEqual(r1.header, { lens: 'creative', intent: 'restructure' })
  assert.equal(r1.text, '【画面】海边日落')

  assert.equal(stripAllRouteHeaders('[[LENS:coding]] 正文 [[INTENT:micro]]'), '正文')
})
