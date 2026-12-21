import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSlots, replaceSlotInText, stripSlotTags, capSlots } from '../lib/slots-ast.js'

test('parseSlots 解析多个槽位并返回精确区间与 id', () => {
  const text = '生成海报【待确认:画幅(9:16/16:9/1:1)】，风格为【待确认:风格(极简/赛博朋克)】，参考 @poster.png。'
  const slots = parseSlots(text)
  assert.equal(slots.length, 2)
  assert.equal(slots[0].id, 'slot-0')
  assert.equal(slots[0].element, '画幅')
  assert.deepEqual(slots[0].candidates, ['9:16', '16:9', '1:1'])
  assert.equal(text.slice(slots[0].start, slots[0].end), slots[0].raw)
  assert.equal(slots[1].id, 'slot-1')
  assert.equal(slots[1].element, '风格')
  assert.deepEqual(slots[1].candidates, ['极简', '赛博朋克'])
})

test('replaceSlotInText 0ms 原地替换并精准重算 @引用 offset', () => {
  const refText = '@poster.png'
  const text = '画幅【待确认:画幅(9:16/16:9/1:1)】，请参考 ' + refText + ' 进行设计'
  const origOffset = text.indexOf(refText)
  const refs = [{ offset: origOffset, length: refText.length, clipboardText: refText }]

  const res = replaceSlotInText(text, 'slot-0', '16:9', refs)
  assert.equal(res.ok, true)
  assert.equal(res.text, '画幅16:9，请参考 @poster.png 进行设计')
  assert.equal(res.delta, '16:9'.length - '【待确认:画幅(9:16/16:9/1:1)】'.length)
  assert.equal(res.text.slice(res.refs[0].offset, res.refs[0].offset + res.refs[0].length), refText)
})

test('replaceSlotInText 拒绝破坏与槽位重叠的引用（fail-closed）', () => {
  const text = 'A【待确认:项(1/2)】B'
  const refs = [{ offset: 2, length: 4 }]
  const res = replaceSlotInText(text, 0, 'X', refs)
  assert.equal(res.ok, false)
  assert.equal(res.reason, 'overlaps-ref')
})

test('stripSlotTags 支持 remove 与 first 两种模式', () => {
  const text = '海报【待确认:画幅(16:9/9:16)】高清'
  assert.equal(stripSlotTags(text, 'remove'), '海报高清')
  assert.equal(stripSlotTags(text, 'first'), '海报16:9高清')
})

test('capSlots 确定性硬封顶：保留前 2 个槽位，第 3、4 个收敛为首个候选值', () => {
  const raw = '海报画幅【待确认:画幅(9:16/16:9)】，风格【待确认:风格(极简/复古)】，画质【待确认:画质(4K/高清)】，色调【待确认:色调】'
  const capped = capSlots(raw, 2)
  assert.equal(capped, '海报画幅【待确认:画幅(9:16/16:9)】，风格【待确认:风格(极简/复古)】，画质4K，色调')
  const remaining = parseSlots(capped)
  assert.equal(remaining.length, 2)
  assert.equal(remaining[0].element, '画幅')
  assert.equal(remaining[1].element, '风格')

  // 不超过上限时原样返回
  const two = '海报【待确认:画幅(1:1/9:16)】和【待确认:风格(写实/插画)】'
  assert.equal(capSlots(two, 2), two)
})
