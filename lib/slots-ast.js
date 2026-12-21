// ============================================================================
// dsh-prompt-enhance · 结构化槽位 AST 解析与 0ms 原地替换引擎
// ----------------------------------------------------------------------------
// 解析 【待确认:要素名(候选A/候选B/候选C)】（兼容全半角冒号/括号与嵌套括号），
// 输出结构化 slots 数组，供客户端 Intent Dock 渲染可点击胶囊，
// 并提供确定性 replaceSlotInText()（含 @引用 坐标偏移重算，零二次 LLM 调用）。
// ============================================================================

export const SLOT_RE = /【待确认(?:[:：]([^()（）【】]*))?(?:[（(]([^【】]*)[）)])?】|待确认[:：]\s*([^()（）【】]*)(?:[（(]([^()（）【】]*)[）)])?|待确认\s*[（(]([^()（）【】]*)[）)]/g

/**
 * 解析文本中全部【待确认】槽位。
 * @returns {Array<{ id: string, index: number, element: string, candidates: string[], raw: string, start: number, end: number }>}
 */
export function parseSlots(text) {
  if (typeof text !== 'string' || text.length === 0) return []
  const items = []
  SLOT_RE.lastIndex = 0
  let m
  while ((m = SLOT_RE.exec(text)) !== null) {
    const name = (m[1] !== undefined ? m[1] : (m[3] !== undefined ? m[3] : '')).trim()
    const candRaw = m[2] !== undefined ? m[2] : (m[4] !== undefined ? m[4] : (m[5] !== undefined ? m[5] : ''))
    const candidates = candRaw.split(/[\/、,，]/).map((s) => s.trim()).filter((s) => s.length > 0)
    let element = name
    if (element === '') {
      const before = text.slice(Math.max(0, m.index - 12), m.index)
      element = before.replace(/[\s(（,，。;；:：、-]+$/g, '').trim()
      if (element === '') element = '该要素'
    }
    const start = m.index
    const raw = m[0]
    items.push({
      id: `slot-${items.length}`,
      index: items.length,
      element,
      candidates,
      raw,
      start,
      end: start + raw.length,
    })
  }
  return items
}

/**
 * 确定性原地替换某个槽位，并同步计算文本长度差与 @引用 芯片坐标重定位。
 * @param {string} text 当前文本
 * @param {number|string|{start:number,end:number}} target 槽位索引、id ('slot-N')、raw 字符串或 {start,end} 区间
 * @param {string} chosenValue 要替换成的值
 * @param {Array<{offset:number,length:number}>} [refs] 可选的引用 occurrence 数组
 */
export function replaceSlotInText(text, target, chosenValue, refs = undefined) {
  if (typeof text !== 'string' || typeof chosenValue !== 'string') {
    return { ok: false, reason: 'invalid-args', text: typeof text === 'string' ? text : '', delta: 0, refs }
  }
  let start = -1
  let end = -1

  if (target && typeof target === 'object' && typeof target.start === 'number' && typeof target.end === 'number') {
    if (target.start >= 0 && target.end >= target.start && target.end <= text.length) {
      start = target.start
      end = target.end
    }
  } else if (typeof target === 'number') {
    const slots = parseSlots(text)
    const hit = slots[target]
    if (hit) { start = hit.start; end = hit.end }
  } else if (typeof target === 'string') {
    const idMatch = /^slot-(\d+)$/.exec(target)
    if (idMatch) {
      const slots = parseSlots(text)
      const hit = slots[Number(idMatch[1])]
      if (hit) { start = hit.start; end = hit.end }
    } else if (target.length > 0) {
      const idx = text.indexOf(target)
      if (idx >= 0) { start = idx; end = idx + target.length }
    }
  }

  if (start < 0 || end < start) {
    return { ok: false, reason: 'slot-not-found', text, delta: 0, refs }
  }

  const delta = chosenValue.length - (end - start)
  let nextRefs = refs

  if (Array.isArray(refs) && refs.length > 0) {
    const relocated = []
    for (const r of refs) {
      if (!r || typeof r.offset !== 'number' || typeof r.length !== 'number') {
        return { ok: false, reason: 'invalid-ref', text, delta: 0, refs }
      }
      const rStart = r.offset
      const rEnd = r.offset + r.length
      // 若替换区间与引用芯片重叠，拒绝破坏芯片（fail-closed）
      if (start < rEnd && end > rStart) {
        return { ok: false, reason: 'overlaps-ref', text, delta: 0, refs }
      }
      relocated.push(
        rStart >= end
          ? Object.assign({}, r, { offset: rStart + delta })
          : Object.assign({}, r),
      )
    }
    nextRefs = relocated
  }

  const nextText = text.slice(0, start) + chosenValue + text.slice(end)
  return {
    ok: true,
    text: nextText,
    start,
    end: start + chosenValue.length,
    delta,
    replacement: chosenValue,
    refs: nextRefs,
  }
}

/**
 * 移除或自动收口文本中的【待确认】槽位标记。
 * @param {string} text
 * @param {'remove'|'first'} [mode='remove'] 'remove' 净除；'first' 用首个候选替换（无候选则移除）
 */
export function stripSlotTags(text, mode = 'remove') {
  if (typeof text !== 'string') return ''
  SLOT_RE.lastIndex = 0
  if (mode === 'first') {
    const slots = parseSlots(text)
    if (slots.length === 0) return text.trim()
    let out = text
    for (let i = slots.length - 1; i >= 0; i--) {
      const s = slots[i]
      const rep = s.candidates.length > 0 ? s.candidates[0] : ''
      out = out.slice(0, s.start) + rep + out.slice(s.end)
    }
    return out.replace(/ {2,}/g, ' ').trim()
  }
  return text.replace(SLOT_RE, '').replace(/ {2,}/g, ' ').trim()
}

/**
 * 确定性追问预算封顶：保留前 maxSlots 个【待确认】标记不动，
 * 将超出上限的第 maxSlots+1 个及之后的标记从后往前收敛为其首个候选值（无候选则移除标记）。
 */
export function capSlots(text, maxSlots = 2) {
  if (typeof text !== 'string' || text.length === 0) return ''
  const limit = Number.isFinite(maxSlots) && maxSlots >= 0 ? Math.floor(maxSlots) : 2
  const slots = parseSlots(text)
  if (slots.length <= limit) return text
  let out = text
  for (let i = slots.length - 1; i >= limit; i--) {
    const s = slots[i]
    const rep = s.candidates.length > 0 ? s.candidates[0] : ''
    out = out.slice(0, s.start) + rep + out.slice(s.end)
  }
  return out.replace(/ {2,}/g, ' ').trim()
}
