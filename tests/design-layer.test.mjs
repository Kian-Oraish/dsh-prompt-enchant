// ============================================================================
// dsh-prompt-enhance · 视觉与导演透镜（creative / design 别名）关键词锁定
// ============================================================================
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { buildSystemPrompt } from '../lib/modes.js'

const DESIGN = buildSystemPrompt('design')
assert.ok(DESIGN !== undefined, 'design 别名必须可组装')
const LAYER_START = DESIGN.indexOf('【场景识别】')
const LAYER_END = DESIGN.indexOf('【硬性规则】')
assert.ok(LAYER_START > 0 && LAYER_END > LAYER_START, '模式层锚点缺失')
const LAYER = DESIGN.slice(LAYER_START, LAYER_END).trim()

test('总公式五步与六子模式关键词锁定（AI 绘画/视频收纯）', () => {
  assert.ok(LAYER.includes('判型→定锚→译话→补槽→成型'), '总公式五步')
  for (const kw of ['文生图', '图生图', '交互编辑', '文生视频', '图生视频', '首尾帧']) {
    assert.ok(LAYER.includes(kw), `子模式关键词缺失: ${kw}`)
  }
  assert.equal(LAYER.includes('【代码动画与交互视觉(SVG/Canvas/WebGL/Three.js/Remotion)】'), false, '代码动画已拆出至 motion')
})

test('两部内置词典关键词锁定', () => {
  assert.ok(LAYER.includes('高级感→'), '白话翻译词典锚点')
  assert.ok(LAYER.includes('电商主图1:1'), '渠道画幅词典锚点')
})

test('核心锚点小节标题保持', () => {
  for (const anchor of [
    '【场景识别】',
    '【图像创作(文生图/图生图/交互编辑)】',
    '【视频创作(文生视频/图生视频/首尾帧)】',
    '【输出格式】',
  ]) {
    assert.ok(LAYER.includes(anchor), `锚点缺失: ${anchor}`)
  }
})

test('待确认规范格式协议与候选字符集约束锁定', () => {
  assert.ok(LAYER.includes('【待确认:要素名(候选A/候选B)】'), '规范格式')
  assert.ok(LAYER.includes('候选之间用「/」分隔'), '候选分隔符')
  assert.ok(LAYER.includes('候选内部不得使用顿号、逗号、斜杠或括号'), '字符集约束')
  assert.ok(LAYER.includes('给不出候选时写作【待确认:要素名】'), '裸标降级')
})

test('分镜/首尾帧结构钩子存在', () => {
  assert.ok(LAYER.includes('分镜时间轴'), '分镜时间轴')
  assert.ok(LAYER.includes('【首帧】【过渡】【尾帧】'), '首尾帧骨架')
})

test('单一事实源：prompts/lenses/creative.md 与组装结果一致', () => {
  const raw = readFileSync(new URL('../prompts/lenses/creative.md', import.meta.url), 'utf8')
  const body = raw.slice(raw.indexOf('\n---\n', 4) + 5).trim()
  assert.equal(LAYER, body)
})
