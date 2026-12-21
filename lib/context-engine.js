// ============================================================================
// dsh-prompt-enhance · 四维环境感知引擎 (Context Grounding Engine)
// ----------------------------------------------------------------------------
// 在增强调用前安全搜集确定性环境事实 ContextDigest (总长严格 <= 1200 字，耗时 < 15ms)：
//   1. 工作区指纹（session.header.cwd）：顶层目录项 + package.json/语言栈标记 + AGENTS.md/CLAUDE.md 摘要
//      - 30s TTL LRU 缓存（最多 16 个 cwd）
//      - 严格白名单：严禁递归扫盘，严禁读取 .env* / *credential* / *secret* / *.pem / *.key 等敏感文件
//   2. 当前会话可见技能摘要（ctx.get('sessionSkillCatalog')?.list）：本地相关性打分 Top 4 / <=300 字，零命中零注入
//   3. 权威对话历史（session.deriveMessages()）：最多 8 条、6000 总预算、头尾双向 800 字截取 + 工具摘要
//   4. 最近活跃文件轨迹（recentFiles）：从最近工具调用块去重提取最多 5 个非敏感文件路径
//
// 铁律：环境事实仅用于消歧锚定（用反引号 `path`），严禁伪造 @ 引用，严禁对已知事实再产出【待确认】。
// ============================================================================
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, basename } from 'node:path'

const CACHE_TTL_MS = 30_000
const CACHE_MAX_ENTRIES = 16
const MAX_TOP_ENTRIES = 25
const MAX_DEPS = 25
const MAX_RULES_CHARS = 450
const MAX_PKG_BYTES = 128 * 1024
const MAX_RULES_BYTES = 64 * 1024
const MAX_SKILLS = 4
const MAX_SKILLS_CHARS = 300
const MAX_RECENT_FILES = 5
const MAX_DIGEST_CHARS = 1200
const MAX_HISTORY_ITEMS = 8
const MAX_HISTORY_BUDGET = 6000
const MAX_HISTORY_ITEM_CHARS = 800
const SKILL_TIMEOUT_MS = 300

const SENSITIVE_PATTERNS = [
  /^\.env(\..+)?$/i,
  /credential/i,
  /secret/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /^id_rsa/i,
  /^id_ed25519/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^\.pypirc$/i,
  /token/i,
]

const SKIP_DIRS = new Set(['.git', 'node_modules', '.DS_Store', 'dist', '.cache'])

/** 判定文件名/路径段是否敏感（禁止列出或读取内容）。 */
export function isSensitiveName(name) {
  if (typeof name !== 'string' || name.length === 0) return true
  const base = basename(name)
  for (const re of SENSITIVE_PATTERNS) {
    if (re.test(base)) return true
  }
  return false
}

// 30s TTL LRU 缓存 (Map 保持插入顺序，命中时 delete+set 提升为最新)
const fpCache = new Map()

export function clearWorkspaceCache() {
  fpCache.clear()
}

function getCachedFingerprint(cwd) {
  const entry = fpCache.get(cwd)
  if (entry === undefined) return undefined
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    fpCache.delete(cwd)
    return undefined
  }
  fpCache.delete(cwd)
  fpCache.set(cwd, entry)
  return entry.data
}

function setCachedFingerprint(cwd, data) {
  if (fpCache.has(cwd)) fpCache.delete(cwd)
  while (fpCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = fpCache.keys().next().value
    if (oldest !== undefined) fpCache.delete(oldest)
    else break
  }
  fpCache.set(cwd, { ts: Date.now(), data })
}

function readTextCapped(fullPath, maxBytes) {
  const st = statSync(fullPath)
  if (!st.isFile() || st.size > maxBytes) return undefined
  return readFileSync(fullPath, 'utf8')
}

function summarizeRulesFile(content) {
  const cleaned = content
    .replace(/\r\n/g, '\n')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .trim()
  if (cleaned.length <= MAX_RULES_CHARS) return cleaned
  return cleaned.slice(0, MAX_RULES_CHARS).trimEnd() + '…'
}

/**
 * 读取工作区浅层指纹（非递归，30s LRU 缓存）。
 * 严禁读取 .env*、凭据、私钥或任何业务代码正文。
 */
export function readWorkspaceFingerprint(cwd, options = {}) {
  if (typeof cwd !== 'string' || cwd.length === 0) return null
  const skipCache = options.skipCache === true
  if (!skipCache) {
    const cached = getCachedFingerprint(cwd)
    if (cached !== undefined) return cached
  }

  let dirents
  try {
    dirents = readdirSync(cwd, { withFileTypes: true })
  } catch {
    return null
  }

  const topNames = new Set()
  const topEntries = []
  for (const d of dirents) {
    const n = d.name
    topNames.add(n)
    if (SKIP_DIRS.has(n)) continue
    if (n.startsWith('.')) continue // 过滤所有隐藏文件/目录
    if (isSensitiveName(n)) continue
    if (topEntries.length < MAX_TOP_ENTRIES) {
      topEntries.push(d.isDirectory() ? `${n}/` : n)
    }
  }

  const stack = []
  let pkgName = ''
  let deps = []

  if (topNames.has('package.json') && !isSensitiveName('package.json')) {
    try {
      const raw = readTextCapped(join(cwd, 'package.json'), MAX_PKG_BYTES)
      if (raw !== undefined) {
        const pkg = JSON.parse(raw)
        if (pkg && typeof pkg === 'object') {
          if (typeof pkg.name === 'string') pkgName = pkg.name
          stack.push(pkg.type === 'module' ? 'node/esm' : 'node')
          const depKeys = [
            ...Object.keys(pkg.dependencies && typeof pkg.dependencies === 'object' ? pkg.dependencies : {}),
            ...Object.keys(pkg.devDependencies && typeof pkg.devDependencies === 'object' ? pkg.devDependencies : {}),
          ]
          deps = [...new Set(depKeys)].slice(0, MAX_DEPS)
        }
      }
    } catch { /* ignore malformed package.json */ }
  }

  const stackMarkers = [
    ['tsconfig.json', 'typescript'],
    ['pyproject.toml', 'python'],
    ['Cargo.toml', 'rust'],
    ['go.mod', 'go'],
    ['pom.xml', 'java/maven'],
    ['build.gradle', 'java/gradle'],
    ['Package.swift', 'swift'],
  ]
  for (const [marker, label] of stackMarkers) {
    if (topNames.has(marker)) stack.push(label)
  }

  let rulesFile = ''
  let rulesSummary = ''
  for (const candidate of ['AGENTS.md', 'CLAUDE.md']) {
    if (!topNames.has(candidate) || isSensitiveName(candidate)) continue
    try {
      const raw = readTextCapped(join(cwd, candidate), MAX_RULES_BYTES)
      if (raw !== undefined && raw.trim().length > 0) {
        rulesFile = candidate
        rulesSummary = summarizeRulesFile(raw)
        break
      }
    } catch { /* ignore */ }
  }

  const data = {
    cwd,
    dirName: basename(cwd) || cwd,
    pkgName,
    stack: [...new Set(stack)],
    deps,
    topEntries,
    rulesFile,
    rulesSummary,
  }
  setCachedFingerprint(cwd, data)
  return data
}

const EN_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'please', 'help', 'make', 'use', 'all',
  'are', 'was', 'were', 'you', 'your', 'our', 'can', 'could', 'would', 'should',
  'how', 'what', 'why', 'who', 'when', 'where', 'from', 'into', 'about', 'will',
  'want', 'need', 'one', 'two', 'some', 'any', 'have', 'has', 'had', 'not', 'but',
  'out', 'get', 'set', 'add', 'fix', 'new', 'old', 'now', 'just', 'like', 'also',
])

const ZH_STOPWORDS = new Set([
  '这个', '那个', '什么', '怎么', '如何', '所有', '全部', '本次', '当前', '一个',
  '一下', '进行', '实现', '生成', '制作', '创建', '修改', '删除', '清空', '对话',
  '产物', '东西', '问题', '可以', '需要', '希望', '能够', '哪些', '这些', '那些',
  '这样', '那样', '里面', '上面', '下面', '看看', '觉得', '已经', '还是', '或者',
  '因为', '所以', '但是', '如果', '可以', '不要', '没有', '不是', '就是', '做个',
  '写个', '弄个', '搞个', '帮我', '给我', '关于', '使用', '通过', '按照', '时候',
])

const ZH_SPLIT_RE = /[的了着过吗呢吧啊呀哦嘛与和及或把被将给向对在从到按用让帮请]/

/** 从用户输入提取用于本地技能相关性匹配的英文技术词与中文二元词组。 */
export function extractQueryTerms(userText) {
  if (typeof userText !== 'string' || userText.trim().length === 0) return { en: [], zh: [] }
  const enSet = new Set()
  const zhSet = new Set()

  const enMatches = userText.toLowerCase().match(/[a-z0-9][a-z0-9_-]*/g) || []
  for (const raw of enMatches) {
    const parts = raw.split(/[-_]+/).filter(Boolean)
    for (const p of parts) {
      if (p.length >= 2 && !EN_STOPWORDS.has(p)) {
        enSet.add(p)
        // webgl2 -> webgl, css3 -> css
        const stem = p.replace(/\d+$/, '')
        if (stem.length >= 3 && stem !== p && !EN_STOPWORDS.has(stem)) enSet.add(stem)
      }
    }
  }

  const cjkRuns = userText.match(/[\u4E00-\u9FFF]+/g) || []
  for (const run of cjkRuns) {
    const segs = run.split(ZH_SPLIT_RE)
    for (const seg of segs) {
      if (seg.length < 2) continue
      for (let i = 0; i <= seg.length - 2; i++) {
        const bg = seg.slice(i, i + 2)
        if (!ZH_STOPWORDS.has(bg)) zhSet.add(bg)
      }
    }
  }

  return { en: [...enSet], zh: [...zhSet] }
}

/** 对候选技能按 userText 做本地相关性打分，仅保留 score > 0 的 Top 4 且总长 <= 300。 */
export function rankRelevantSkills(skills, userText) {
  if (!Array.isArray(skills) || skills.length === 0) return []
  const { en, zh } = extractQueryTerms(userText)
  if (en.length === 0 && zh.length === 0) return []

  const scored = []
  for (let idx = 0; idx < skills.length; idx++) {
    const s = skills[idx]
    if (!s || typeof s !== 'object' || typeof s.name !== 'string' || s.name.trim().length === 0) continue
    const rawName = s.name.trim()
    const rawDesc = typeof s.description === 'string' ? s.description.replace(/\s+/g, ' ').trim() : ''
    const nameLower = rawName.toLowerCase()
    const nameSegs = new Set(nameLower.split(/[-_\s/]+/).filter(Boolean))
    const descLower = rawDesc.toLowerCase()

    let score = 0
    for (const term of en) {
      if (nameSegs.has(term)) score += 5
      else if (nameLower.includes(term)) score += 3
      if (descLower.includes(term)) score += 2
    }
    for (const bg of zh) {
      if (nameLower.includes(bg)) score += 3
      if (descLower.includes(bg)) score += 1
    }

    if (score > 0) {
      scored.push({ name: rawName, description: rawDesc, score, idx })
    }
  }

  if (scored.length === 0) return []
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx)

  const out = []
  let used = 0
  for (const item of scored) {
    if (out.length >= MAX_SKILLS || used >= MAX_SKILLS_CHARS) break
    const name = item.name.slice(0, 40)
    const desc = item.description.slice(0, 48)
    const lineLen = name.length + (desc ? desc.length + 2 : 0) + 2
    if (used + lineLen > MAX_SKILLS_CHARS && out.length > 0) break
    out.push({ name, description: desc })
    used += lineLen
  }
  return out
}

/** 安全调用 sessionSkillCatalog.list({ sessionId }, signal)，限时 300ms 容错降级，并按 userText 相关性筛选 Top 4。 */
export async function fetchVisibleSkills(ctx, sessionId, parentSignal, timeoutMs = SKILL_TIMEOUT_MS, userText = '') {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return []
  let catalog
  try {
    catalog = ctx?.get?.('sessionSkillCatalog')
  } catch {
    return []
  }
  if (!catalog || typeof catalog.list !== 'function') return []

  const ctl = new AbortController()
  const onParentAbort = () => { try { ctl.abort() } catch { /* ignore */ } }
  if (parentSignal) {
    if (parentSignal.aborted) return []
    parentSignal.addEventListener('abort', onParentAbort, { once: true })
  }
  let timer
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => {
      try { ctl.abort() } catch { /* ignore */ }
      resolve(null)
    }, timeoutMs)
  })
  try {
    const res = await Promise.race([
      Promise.resolve(catalog.list({ sessionId }, ctl.signal)).catch(() => null),
      timeoutPromise,
    ])
    if (!res || typeof res !== 'object' || !Array.isArray(res.skills)) return []
    return rankRelevantSkills(res.skills, userText)
  } catch {
    return []
  } finally {
    clearTimeout(timer)
    if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort)
  }
}

/** 头尾双向截取：超长消息保留前 350 字与后部，总长恒不超过 max。 */
export function sliceHeadTail(text, max) {
  if (text.length <= max) return text
  const sep = ' … '
  const headLen = Math.min(350, Math.floor((max - sep.length) / 2))
  const tailLen = max - headLen - sep.length
  return text.slice(0, headLen) + sep + text.slice(text.length - tailLen)
}

function extractToolTargetPath(args) {
  if (!args || typeof args !== 'object') return ''
  for (const k of ['path', 'file', 'filePath', 'Path', 'TargetFile', 'AbsolutePath', 'target_file']) {
    if (typeof args[k] === 'string' && args[k].trim().length > 0) {
      const p = args[k].trim()
      if (isSensitiveName(p)) return ''
      return p
    }
  }
  return ''
}

/** 从工具调用块提取简短摘要。 */
export function summarizeToolBlock(block) {
  if (block === null || typeof block !== 'object') return ''
  if (block.type !== 'tool-call' && block.type !== 'tool_use') return ''
  const name = typeof block.name === 'string' ? block.name : (typeof block.toolName === 'string' ? block.toolName : '')
  if (name === '') return ''
  const args = block.input !== undefined && block.input !== null && typeof block.input === 'object'
    ? block.input
    : (block.args !== undefined && block.args !== null && typeof block.args === 'object' ? block.args : null)
  let target = ''
  if (args !== null) {
    for (const k of ['path', 'file', 'filePath', 'Path', 'TargetFile', 'AbsolutePath', 'target_file', 'command', 'CommandLine']) {
      if (typeof args[k] === 'string' && args[k].trim().length > 0) {
        const val = args[k].trim()
        if (k !== 'command' && k !== 'CommandLine' && isSensitiveName(val)) continue
        target = ':' + val.slice(0, 60)
        break
      }
    }
  }
  return `[工具:${name}${target}]`
}

/** 从 session.deriveMessages() 同时派生权威历史与最近触达的活跃文件轨迹（最多 5 个）。 */
export function deriveSessionHistoryAndFiles(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return { history: [], recentFiles: [], cwd: undefined }
  try {
    const sessions = ctx?.get?.('sessions')
    if (sessions === undefined || typeof sessions.get !== 'function') return { history: [], recentFiles: [], cwd: undefined }
    const session = sessions.get(sessionId)
    if (session === undefined || session === null) return { history: [], recentFiles: [], cwd: undefined }
    const cwd = session.header && typeof session.header.cwd === 'string' && session.header.cwd.length > 0
      ? session.header.cwd
      : undefined
    if (typeof session.deriveMessages !== 'function') return { history: [], recentFiles: [], cwd }
    const derived = session.deriveMessages()
    if (!Array.isArray(derived)) return { history: [], recentFiles: [], cwd }

    const history = []
    const recentFiles = []
    const seenFiles = new Set()
    let budget = MAX_HISTORY_BUDGET

    for (let i = derived.length - 1; i >= 0; i--) {
      const msg = derived[i]
      if (msg === null || typeof msg !== 'object') continue
      if (msg.role !== 'user' && msg.role !== 'assistant') continue
      if (!Array.isArray(msg.content)) continue

      let text = ''
      const toolNotes = []
      for (const block of msg.content) {
        if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
          text += block.text
        } else {
          const note = summarizeToolBlock(block)
          if (note !== '' && toolNotes.length < 3) toolNotes.push(note)
          if (recentFiles.length < MAX_RECENT_FILES && block && (block.type === 'tool-call' || block.type === 'tool_use')) {
            const args = block.input && typeof block.input === 'object' ? block.input : (block.args && typeof block.args === 'object' ? block.args : null)
            const filePath = extractToolTargetPath(args)
            if (filePath && !seenFiles.has(filePath)) {
              seenFiles.add(filePath)
              recentFiles.push(filePath)
            }
          }
        }
      }

      if (history.length < MAX_HISTORY_ITEMS && budget > 0) {
        const combined = (toolNotes.length > 0 ? toolNotes.join(' ') + ' ' + text : text).trim()
        if (combined.length > 0) {
          const piece = sliceHeadTail(combined, MAX_HISTORY_ITEM_CHARS)
          history.unshift({ role: msg.role, text: piece })
          budget -= piece.length
        }
      }

      if (history.length >= MAX_HISTORY_ITEMS && recentFiles.length >= MAX_RECENT_FILES) break
    }
    return { history, recentFiles, cwd }
  } catch (err) {
    console.error('dsh-prompt-enhance: 会话历史派生失败(降级为单轮):', err)
    return { history: [], recentFiles: [], cwd: undefined }
  }
}

/** 组装不超过 1200 字的环境事实注入段（严禁诱导生成 @ 引用）。 */
function formatContextBlock({ fingerprint, skills, recentFiles }) {
  const lines = []
  if (fingerprint) {
    const label = fingerprint.pkgName ? `${fingerprint.dirName} (${fingerprint.pkgName})` : fingerprint.dirName
    lines.push(`- 工作区: \`${label}\``)
    if (fingerprint.stack.length > 0) lines.push(`- 技术栈: ${fingerprint.stack.join(', ')}`)
    if (fingerprint.deps.length > 0) lines.push(`- 核心依赖: ${fingerprint.deps.slice(0, 15).join(', ')}`)
    if (fingerprint.topEntries.length > 0) lines.push(`- 顶层结构: ${fingerprint.topEntries.slice(0, 18).join(' ')}`)
    if (fingerprint.rulesSummary) {
      lines.push(`- 项目规范(${fingerprint.rulesFile}): ${fingerprint.rulesSummary}`)
    }
  }
  if (recentFiles.length > 0) {
    lines.push(`- 最近操作文件: ${recentFiles.map((f) => `\`${f}\``).join(', ')}`)
  }
  if (skills.length > 0) {
    const skillText = skills.map((s) => (s.description ? `${s.name}(${s.description})` : s.name)).join('; ')
    lines.push(`- 可见技能: ${skillText}`)
  }
  if (lines.length === 0) return ''

  const header = [
    '【当前会话环境事实(仅供消歧锚定,勿原样背诵)】',
    '【环境隔离铁律】以下事实仅当用户输入确实在操作当前工作区代码/文件、或承接上文任务时才允许锚定；若用户输入的是独立通用指令（如清理对话产物、日常沟通、通用概念问答）或与当前代码库无关的视觉/文案创作，必须完全忽略下方工作区技术栈、依赖与目录事实，严禁强行缝合！',
  ].join('\n')
  const footer = '（铁律：引用路径仅用反引号 `path`，严禁无中生有编造 @ 引用记号；严禁对上述已知环境事实再输出【待确认】；严禁编造不存在的命令。）'
  const body = lines.join('\n')
  const full = `${header}\n${body}\n${footer}`
  if (full.length <= MAX_DIGEST_CHARS) return full

  const budget = Math.max(0, MAX_DIGEST_CHARS - header.length - footer.length - 4)
  return `${header}\n${body.slice(0, budget).trimEnd()}…\n${footer}`
}

/**
 * 搜集四维 ContextDigest。
 * 返回 { grounded, history, recentFiles, fingerprint, skills, summaryChips, promptBlock }
 */
export async function collectContextDigest(ctx, sessionId, options = {}) {
  const enabled = options.enabled !== false
  const derived = deriveSessionHistoryAndFiles(ctx, sessionId)
  if (!enabled || !sessionId) {
    return {
      grounded: false,
      history: derived.history,
      recentFiles: derived.recentFiles,
      fingerprint: null,
      skills: [],
      summaryChips: [],
      promptBlock: '',
    }
  }

  const fingerprint = derived.cwd ? readWorkspaceFingerprint(derived.cwd) : null
  const skills = await fetchVisibleSkills(ctx, sessionId, options.signal, options.skillTimeoutMs, options.userText || '')
  const promptBlock = formatContextBlock({ fingerprint, skills, recentFiles: derived.recentFiles })
  const summaryChips = []
  if (fingerprint) {
    summaryChips.push(`cwd: ${fingerprint.dirName}`)
    if (fingerprint.stack.length > 0) summaryChips.push(`stack: ${fingerprint.stack.slice(0, 2).join('/')}`)
    if (fingerprint.rulesFile) summaryChips.push(`rules: ${fingerprint.rulesFile}`)
  }
  if (derived.recentFiles.length > 0) summaryChips.push(`files: ${derived.recentFiles.length}`)
  if (skills.length > 0) summaryChips.push(`skills: ${skills.length}`)

  return {
    grounded: promptBlock.length > 0,
    history: derived.history,
    recentFiles: derived.recentFiles,
    fingerprint,
    skills,
    summaryChips,
    promptBlock,
  }
}
