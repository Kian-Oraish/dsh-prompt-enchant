import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MODE_IDS, MODES, modeIds, hasMode, defaultMode, buildSystemPrompt, publicModes } from '../lib/modes.js'

test('向后兼容门面：MODE_IDS 包含 1+6 透镜且默认为 auto', () => {
  for (const id of ['auto', 'coding', 'creative', 'motion', 'research', 'agentic', 'general']) {
    assert.ok(MODE_IDS.includes(id), `MODE_IDS 应包含 ${id}`)
    assert.ok(modeIds().includes(id))
    assert.equal(hasMode(id), true)
    assert.ok(MODES[id] !== undefined)
  }
  assert.equal(defaultMode(), 'auto')
  assert.equal(hasMode('generic'), true, 'legacy generic 别名仍可用')
  assert.equal(hasMode('design'), true, 'legacy design 别名仍可用')
  assert.equal(hasMode('nonexistent'), false)
  assert.equal(hasMode(undefined), false)
  assert.equal(hasMode(42), false)
})

test('design/creative 透镜提示词结构完整且核心硬规则齐全', () => {
  const prompt = buildSystemPrompt('design')
  assert.ok(prompt !== undefined)
  assert.ok(prompt.includes('【场景识别】'))
  assert.ok(prompt.includes('【图像创作(文生图/图生图/交互编辑)】'))
  assert.ok(prompt.includes('【视频创作(文生视频/图生视频/首尾帧)】'))
  assert.ok(prompt.includes('【输出格式】'))
  assert.ok(prompt.includes('【硬性规则】'))
  assert.ok(prompt.includes('引用记号'))
  assert.ok(prompt.endsWith('用户原始文本以 JSON 字符串形式附在最后一条用户消息中，直接增强该文本。'))
  assert.equal(prompt.includes('[[MODE:'), false)
})

test('未知模式组装返回 undefined', () => {
  assert.equal(buildSystemPrompt('designer'), undefined)
  assert.equal(buildSystemPrompt(''), undefined)
  assert.equal(buildSystemPrompt(null), undefined)
})

test('公开元数据形状完整且绝不含提示词正文', () => {
  const modes = publicModes()
  assert.equal(modes.length, MODE_IDS.length)
  for (const m of modes) {
    assert.equal(typeof m.id, 'string')
    assert.equal(typeof m.name.zh, 'string')
    assert.equal(typeof m.name.en, 'string')
    assert.equal(typeof m.description.zh, 'string')
    assert.equal(typeof m.description.en, 'string')
    assert.ok(Array.isArray(m.tags) && m.tags.length > 0)
    const json = JSON.stringify(m)
    assert.equal(json.includes('硬性规则'), false)
  }
})

test('所有透镜都包含共享核心硬规则与引用保护尾段', () => {
  for (const id of MODE_IDS) {
    const prompt = buildSystemPrompt(id)
    assert.ok(prompt.includes('【硬性规则】'), `${id} 必须包含共享核心硬规则`)
    assert.ok(prompt.includes('@'), `${id} 必须包含引用记号保护规则`)
    assert.ok(prompt.endsWith('用户原始文本以 JSON 字符串形式附在最后一条用户消息中，直接增强该文本。'))
  }
})
