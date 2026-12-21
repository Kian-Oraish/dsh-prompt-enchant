// ============================================================================
// dsh-prompt-enhance · 单一事实源「1+N 智能透镜引擎」
// ----------------------------------------------------------------------------
// 启动期加载 prompts/core.md + prompts/router.md + prompts/lenses/*.md，
// 并支持从 ~/.dsh/prompt-enhance/lenses/*.md（或 PE_CUSTOM_LENSES_DIR）热扩展自定义透镜。
//
// 向后兼容：
//   generic → general
//   design  → creative
// 默认透镜：auto（零跳单次流式路由）
// ============================================================================
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const PROMPTS_DIR = join(fileURLToPath(new URL('..', import.meta.url)), 'prompts')
const BUILTIN_LENSES_DIR = join(PROMPTS_DIR, 'lenses')

export const LEGACY_ALIASES = Object.freeze({
  generic: 'general',
  design: 'creative',
})

export const DEFAULT_LENS_ID = 'auto'
export const VALID_INTENTS = new Set(['micro', 'fill', 'restructure', 'question'])

const FORMAT_POLICY_RULES = {
  'technical-markdown': '格式策略（技术清晰体）：允许并鼓励保留内联代码反引号 `path`/`symbol`、代码围栏与简洁列表（- 或 1.）以精确界定工程边界；禁止花哨标题井号（###）、粗体星号（**）与无关 emoji；仅当任务明确要求时才使用额外排版装饰。',
  'structured-plain': '格式策略（纯净结构块）：输出必须是纯文本，禁止 Markdown 语法与格式符号（如 **、##、- 列表、反引号等），结构标题一律用中文方括号【】；禁止添加 emoji 或装饰符号；除非用户的任务明确要求 Markdown/emoji 排版，否则不得在输出中使用或提及这些格式。',
  auto: '格式策略（随所选透镜自适应）：若所选透镜为 technical-markdown（如 coding / motion / research / agentic），保留内联反引号 `path`/`symbol` 与简洁列表（- / 1.），禁止 ###、** 与无关 emoji；若为 structured-plain（如 creative / general），保持纯净中文方括号【】纯文本，禁止 Markdown 符号与无关 emoji。',
}

const AUTO_LENS = Object.freeze({
  id: 'auto',
  name: { zh: '自动识别', en: 'Auto Detect' },
  description: {
    zh: '根据输入内容自动匹配编程开发、视觉创作、代码动画、深度调研、任务规划或日常通用风格。',
    en: 'Automatically detects intent and matches coding, visual creation, code animation, research, planning, or everyday style.',
  },
  tags: [{ zh: '推荐', en: 'Recommended' }],
  formatPolicy: 'auto',
  icon: 'genstar',
  order: 0,
  builtin: true,
  layer: '',
})

const LENS_ID_RE = /^[a-z][a-z0-9-]{0,31}$/

/** 零依赖简易 YAML frontmatter 解析器。 */
export function parseFrontmatter(raw) {
  if (typeof raw !== 'string') return { meta: {}, body: '' }
  const normalized = raw.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return { meta: {}, body: normalized.trim() }
  const end = normalized.indexOf('\n---\n', 4)
  if (end === -1) return { meta: {}, body: normalized.trim() }
  const header = normalized.slice(4, end)
  const body = normalized.slice(end + 5).trim()
  const meta = {}
  for (const line of header.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const sep = trimmed.indexOf(':')
    if (sep <= 0) continue
    const key = trimmed.slice(0, sep).trim()
    let val = trimmed.slice(sep + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    meta[key] = val
  }
  return { meta, body }
}

function parseTags(rawTags) {
  if (typeof rawTags !== 'string' || rawTags.trim().length === 0) return []
  return rawTags
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const [zh, en] = item.split('|').map((s) => s.trim())
      return { zh: zh || en || item, en: en || zh || item }
    })
}

function loadLensFile(filePath, builtin) {
  try {
    const raw = readFileSync(filePath, 'utf8')
    const { meta, body } = parseFrontmatter(raw)
    const id = typeof meta.id === 'string' ? meta.id.trim().toLowerCase() : ''
    if (!LENS_ID_RE.test(id) || id === 'auto' || body.length === 0) return null
    const formatPolicy = meta.formatPolicy === 'technical-markdown' ? 'technical-markdown' : 'structured-plain'
    const orderNum = Number(meta.order)
    return {
      id,
      name: {
        zh: meta.nameZh || meta.name || id,
        en: meta.nameEn || meta.nameZh || meta.name || id,
      },
      description: {
        zh: meta.descZh || meta.description || id,
        en: meta.descEn || meta.descZh || meta.description || id,
      },
      tags: parseTags(meta.tags),
      formatPolicy,
      icon: meta.icon || (builtin ? 'sparkle' : 'custom'),
      order: Number.isFinite(orderNum) ? orderNum : (builtin ? 50 : 100),
      builtin,
      layer: body,
    }
  } catch {
    return null
  }
}

function readPromptTemplate(filename) {
  return readFileSync(join(PROMPTS_DIR, filename), 'utf8').replace(/\r\n/g, '\n').trim()
}

const CORE_TEMPLATE = readPromptTemplate('core.md')
const ROUTER_TEMPLATE = readPromptTemplate('router.md')

let lensMap = new Map()
let lensOrder = []

function customLensesDir() {
  if (typeof process.env.PE_CUSTOM_LENSES_DIR === 'string' && process.env.PE_CUSTOM_LENSES_DIR.length > 0) {
    return process.env.PE_CUSTOM_LENSES_DIR
  }
  const home = process.env.HOME || homedir()
  return home ? join(home, '.dsh', 'prompt-enhance', 'lenses') : ''
}

export function reloadLenses() {
  const next = new Map()
  next.set('auto', AUTO_LENS)

  const readDirSorted = (dir, builtin) => {
    if (!dir || !existsSync(dir)) return
    let entries = []
    try {
      entries = readdirSync(dir).filter((f) => f.endsWith('.md')).sort()
    } catch {
      return
    }
    for (const f of entries) {
      const parsed = loadLensFile(join(dir, f), builtin)
      if (!parsed) continue
      // 自定义透镜不得覆盖内置 'auto'；允许同名覆盖非 auto 的自定义或扩展新 id
      if (!builtin && next.has(parsed.id) && next.get(parsed.id).builtin) continue
      next.set(parsed.id, parsed)
    }
  }

  readDirSorted(BUILTIN_LENSES_DIR, true)
  readDirSorted(customLensesDir(), false)

  lensMap = next
  lensOrder = [...next.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map((l) => l.id)
  return lensOrder
}

reloadLenses()

export function normalizeLensId(id) {
  if (typeof id !== 'string') return undefined
  const key = id.trim().toLowerCase()
  if (key.length === 0) return undefined
  if (LEGACY_ALIASES[key] !== undefined && lensMap.has(LEGACY_ALIASES[key])) {
    return LEGACY_ALIASES[key]
  }
  if (lensMap.has(key)) return key
  return undefined
}

export function lensIds() {
  return [...lensOrder]
}

export function hasLens(id) {
  return normalizeLensId(id) !== undefined
}

export function defaultLens() {
  return DEFAULT_LENS_ID
}

export function getLens(id) {
  const norm = normalizeLensId(id)
  return norm !== undefined ? lensMap.get(norm) : undefined
}

export function publicLenses() {
  return lensOrder.map((id) => {
    const l = lensMap.get(id)
    return {
      id: l.id,
      name: l.name,
      description: l.description,
      tags: l.tags,
      formatPolicy: l.formatPolicy,
      icon: l.icon,
      builtin: l.builtin,
    }
  })
}

const MAX_CUSTOM_LENS_CHARS = 1500

function buildLensCatalogForRouter() {
  const blocks = []
  for (const id of lensOrder) {
    if (id === 'auto') continue
    const l = lensMap.get(id)
    if (!l) continue
    const body = l.builtin
      ? l.layer
      : (l.layer.length > MAX_CUSTOM_LENS_CHARS ? l.layer.slice(0, MAX_CUSTOM_LENS_CHARS).trimEnd() + '…' : l.layer)
    blocks.push(`=== 风格 [\`${l.id}\`]（${l.name.zh} | formatPolicy=${l.formatPolicy} | 适用：${l.description.zh}）===\n${body}`)
  }
  return blocks.join('\n\n')
}

/**
 * 组装完整系统提示词。
 * @param {string} lensId 透镜 id（支持 legacy aliases generic/design）
 * @param {object} [options] { contextBlock?: string, extraSegments?: string[] }
 */
export function buildSystemPrompt(lensId, options = {}) {
  const lens = getLens(lensId)
  if (!lens) return undefined

  const formatRule = FORMAT_POLICY_RULES[lens.formatPolicy] || FORMAT_POLICY_RULES['structured-plain']
  let lensBody
  if (lens.id === 'auto') {
    lensBody = ROUTER_TEMPLATE.replace('{{LENS_CATALOG}}', buildLensCatalogForRouter())
  } else {
    lensBody = lens.layer
  }

  let prompt = CORE_TEMPLATE
    .replace('{{LENS_BODY}}', lensBody)
    .replace('{{FORMAT_POLICY_RULE}}', formatRule)

  if (typeof options.contextBlock === 'string' && options.contextBlock.trim().length > 0) {
    prompt += '\n\n' + options.contextBlock.trim()
  }
  if (Array.isArray(options.extraSegments)) {
    for (const seg of options.extraSegments) {
      if (typeof seg === 'string' && seg.trim().length > 0) prompt += '\n\n' + seg.trim()
    }
  }
  return prompt
}

export function coreFingerprint() {
  return `${CORE_TEMPLATE.length}:${ROUTER_TEMPLATE.length}:${lensOrder.length}`
}

// ============================================================================
// 零跳流式首行路由协议头解析与剥离器
// 格式：[[LENS:<id>]] [[INTENT:<micro|fill|restructure|question>]]\n
// ============================================================================
export const ROUTE_HEADER_RE = /\[\[LENS:([a-z][a-z0-9-]*)\]\]/i
export const INTENT_HEADER_RE = /\[\[INTENT:(micro|fill|restructure|question)\]\]/i
export const ANY_ROUTE_TAG_RE = /\[\[(?:LENS|INTENT):[a-zA-Z0-9_-]+\]\]/g

export function parseRouteHeaderLine(line, validator = hasLens) {
  if (typeof line !== 'string') return null
  const lensMatch = ROUTE_HEADER_RE.exec(line)
  if (!lensMatch) return null
  const rawLens = lensMatch[1].toLowerCase()
  const norm = normalizeLensId(rawLens)
  const lens = norm && validator(norm) ? norm : undefined
  const intentMatch = INTENT_HEADER_RE.exec(line)
  const intent = intentMatch && VALID_INTENTS.has(intentMatch[1].toLowerCase()) ? intentMatch[1].toLowerCase() : 'fill'
  const stripped = line.replace(ANY_ROUTE_TAG_RE, '').trim()
  return { lens, intent, remainder: stripped }
}

/** 剥离文本中任意位置残留的 [[LENS:...]] / [[INTENT:...]] 标记。 */
export function stripAllRouteHeaders(text) {
  if (typeof text !== 'string') return ''
  return text.replace(ANY_ROUTE_TAG_RE, '').replace(/^\s*\n/, '').trim()
}

/**
 * 流式首行路由头剥离器：
 * - 若流开头不是 `[`，0 延迟直接透传！
 * - 若开头是 `[`，缓冲首行直到遇见 `\n` 或超过 96 字符，剥离协议头后立即触发 headerChanged，后续正文直通。
 */
export function createHeaderStripper(validator = hasLens) {
  let decided = false
  let buffer = ''
  let header = null
  const MAX_HEADER_BUF = 96

  function settleHeader(textChunk) {
    decided = true
    const nl = textChunk.indexOf('\n')
    const firstLine = nl >= 0 ? textChunk.slice(0, nl) : textChunk
    const rest = nl >= 0 ? textChunk.slice(nl + 1).replace(/^\n+/, '') : ''
    const parsed = parseRouteHeaderLine(firstLine, validator)
    if (parsed !== null) {
      header = { lens: parsed.lens, intent: parsed.intent }
      const out = (parsed.remainder ? parsed.remainder + (nl >= 0 ? '\n' : '') : '') + rest
      return { headerChanged: true, header, text: out }
    }
    return { headerChanged: false, header: null, text: textChunk }
  }

  return {
    getHeader: () => header,
    push(chunk) {
      if (typeof chunk !== 'string' || chunk.length === 0) {
        return { headerChanged: false, header, text: '' }
      }
      if (decided) {
        return { headerChanged: false, header, text: chunk }
      }
      buffer += chunk
      const trimmedStart = buffer.trimStart()
      if (trimmedStart.length > 0 && !trimmedStart.startsWith('[')) {
        decided = true
        const out = buffer
        buffer = ''
        return { headerChanged: false, header: null, text: out }
      }
      const nl = buffer.indexOf('\n')
      if (nl >= 0) {
        const res = settleHeader(buffer)
        buffer = ''
        return res
      }
      if (buffer.length >= MAX_HEADER_BUF) {
        const res = settleHeader(buffer)
        buffer = ''
        return res
      }
      return { headerChanged: false, header, text: '' }
    },
    flush() {
      if (decided || buffer.length === 0) {
        return { headerChanged: false, header, text: '' }
      }
      const res = settleHeader(buffer)
      buffer = ''
      return res
    },
  }
}
