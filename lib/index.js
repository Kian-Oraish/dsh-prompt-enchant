// ============================================================================
// dsh-prompt-enhance v1.0.0 · Host 半 (上下文感知型意图编译器 / Intent Compiler)
// ----------------------------------------------------------------------------
// 提供受双道鉴权栅栏保护的 5 条 HTTP API：
//   GET  /prompt-enhance/api/token           进程级令牌分发（仍过框架栅栏）
//   GET  /prompt-enhance/api/modes           透镜目录与当前配置（支持 ~/.dsh 热扩展）
//   GET  /prompt-enhance/api/models          可用 LLM provider / model 枚举
//   POST /prompt-enhance/api/enhance         同步增强（100% 兼容 dsh-need-cards 契约）
//   POST /prompt-enhance/api/enhance-stream  NDJSON 流式编译（meta / delta / done / error）
// 并注册 Agent 诊断工具 prompt_enhance_diag（零成本，默认开启）与可选自检工具。
// ============================================================================
import { readFileSync, appendFileSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomBytes, timingSafeEqual, randomUUID as nodeRandomUUID } from 'node:crypto'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { deadline } from '@deepseek-ai/dsh-timeout'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import z from '@deepseek-ai/schemastery'
import { extractRefTokens, refTokensPreserved } from './ref-guard.js'
import {
  buildSystemPrompt,
  hasLens,
  normalizeLensId,
  defaultLens,
  getLens,
  publicLenses,
  reloadLenses,
  createHeaderStripper,
  parseRouteHeaderLine,
  stripAllRouteHeaders,
} from './lenses.js'
import { collectContextDigest, sliceHeadTail } from './context-engine.js'
import {
  resolveModelRoute,
  listAvailableModels,
  normalizeReasoningPolicy,
  isUnsupportedParamError,
  isMissingModelOrProviderError,
} from './model-router.js'
import { parseSlots, stripSlotTags, capSlots } from './slots-ast.js'
import { stripSuggestTags, tidyAfterStrip } from './suggest.js'

export const name = 'dsh-prompt-enhance'

const PKG_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  } catch {
    return 'unknown'
  }
})()

export const inject = ['llm', 'webServer', 'tools', 'connection']

const FINAL_POLISH_SEGMENT = [
  '',
  '【确认后收口】本次输入已包含用户补充确认的要素。请将补充内容自然融合为最终完整提示词，严禁再输出任何【待确认】标记；若输入中仍含未作答的【待确认:…】占位符，请直接将其替换为最合理的通用默认表述。',
].join('\n')

const STRIP_UNCONFIRMED_SEGMENT = [
  '',
  '【直接定稿】本次调用为非交互式直出，请勿在输出中保留【待确认:…】占位符；对缺失但非关键的参数直接采用最合理的通用默认值。',
].join('\n')

const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/u

// ==================== 进程级令牌（纵深防御） ====================
const TOKEN_HEADER = 'x-prompt-enhance-token'
const PROCESS_TOKEN = randomBytes(32).toString('hex')

function tokenMatches(candidate) {
  if (typeof candidate !== 'string' || candidate.length === 0) return false
  const a = Buffer.from(candidate, 'utf8')
  const b = Buffer.from(PROCESS_TOKEN, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

const LLM_TIMEOUT_MS = 45000
const MAX_MODEL_INFLIGHT = 2
const MAX_HTTP_INFLIGHT = 4
const RATE_WINDOW_MS = 60000
const RATE_MAX_REQUESTS = 20

// ==================== 插件 Config（多字段 .volatile() 能力探测） ====================
function maybeVolatile(field) {
  return typeof field.volatile === 'function' ? field.volatile() : field
}

export const Config = z.object({
  mode: maybeVolatile(z.string().default(defaultLens()).description('默认风格 id（auto / coding / creative / motion / research / agentic / general，兼容 legacy generic / design）')),
  reasoningPolicy: maybeVolatile(z.string().default('low').description('推理档策略：low（默认极速）| off（关闭思维链）| inherit（跟随主模型）')),
  customProvider: maybeVolatile(z.string().default('').description('专用快模型 provider（留空则跟随当前会话）')),
  customModel: maybeVolatile(z.string().default('').description('专用快模型 model（留空则跟随当前会话）')),
  applyMode: maybeVolatile(z.string().default('direct').description('应用方式：direct（流式完自动填入）| review（先审阅后采纳）')),
  contextGrounding: maybeVolatile(z.boolean().default(true).description('启用四维环境感知（工作区指纹/规范/可见技能/活跃文件）')),
})

function normalizeApplyMode(raw) {
  return raw === 'review' ? 'review' : 'direct'
}

export function apply(ctx, config) {
  const cfg = (key, fallback) => {
    let value
    try {
      value = config === null || typeof config !== 'object' ? undefined : config[key]
      if (value !== null && value !== undefined && typeof value === 'object' && typeof value.get === 'function') {
        value = value.get()
      }
    } catch {
      value = undefined
    }
    return value === undefined ? fallback : value
  }

  const opts = {
    diagFile: typeof cfg('diagFile', '') === 'string' ? cfg('diagFile', '') : '',
    maxInputChars: Number.isFinite(cfg('maxInputChars', 20000)) ? cfg('maxInputChars', 20000) : 20000,
    maxOutputChars: Number.isFinite(cfg('maxOutputChars', 6000)) ? cfg('maxOutputChars', 6000) : 6000,
    historySanitize: cfg('historySanitize', true) !== false,
    temperature: Number.isFinite(cfg('temperature', 0.3)) ? cfg('temperature', 0.3) : 0.3,
    temperatureExplicit: Number.isFinite(cfg('temperature', undefined)),
    debugTools: cfg('debugTools', false) === true,
  }
  const MAX_INPUT_CHARS = opts.maxInputChars
  const MAX_OUTPUT_CHARS = opts.maxOutputChars

  // ==================== 设置与策略 ====================
  let modeScope = undefined
  let settingsRegistered = false
  let settingsFailed = false
  let settingsPolicy = false
  const configBound = config !== null && typeof config === 'object' && config.mode !== undefined

  function legacySettingsSchema() {
    return z.object({
      mode: z.string().description('默认透镜 id'),
      reasoningPolicy: z.string().description('推理档策略'),
      customProvider: z.string().description('专用 provider'),
      customModel: z.string().description('专用 model'),
      applyMode: z.string().description('应用方式'),
      contextGrounding: z.boolean().description('四维环境感知'),
    })
  }

  function doRegisterSettings(settingsService) {
    if (settingsRegistered || settingsFailed) return
    if (settingsService === undefined || typeof settingsService.register !== 'function') return
    try {
      modeScope = settingsService.register('prompt-enhance', legacySettingsSchema(), {
        base: {
          mode: defaultLens(),
          reasoningPolicy: 'low',
          customProvider: '',
          customModel: '',
          applyMode: 'direct',
          contextGrounding: true,
        },
        validate: (value) => {
          if (value === null || typeof value !== 'object' || !hasLens(value.mode)) {
            throw new Error(`未知的增强透镜:${value !== null && typeof value === 'object' ? String(value.mode) : String(value)}`)
          }
        },
      })
      settingsRegistered = true
      appendDiag({ stage: 'settings-register', ok: true, detail: '命名空间 prompt-enhance 已注册(旧契约)' })
    } catch (err) {
      settingsFailed = true
      console.error('dsh-prompt-enhance: 注册设置命名空间失败(降级为默认 auto 透镜):', err)
      appendDiag({ stage: 'settings-register', ok: false, detail: String(err && err.message !== undefined ? err.message : err) })
    }
  }

  function doRegisterPolicy(child) {
    if (settingsPolicy) return
    try {
      if (child === undefined || child.settings === undefined || typeof child.settings.configure !== 'function') return
      if (typeof child.effect !== 'function') return
      child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
      settingsPolicy = true
      appendDiag({ stage: 'settings-policy', ok: true, detail: 'configure({auto:false}) 已注册(自带设置栏目)' })
    } catch (err) {
      appendDiag({ stage: 'settings-policy', ok: false, detail: String(err && err.message !== undefined ? err.message : err) })
    }
  }

  try {
    ctx.inject(['settings'], (settingsCtx) => {
      doRegisterSettings(settingsCtx.settings)
      doRegisterPolicy(settingsCtx)
    })
  } catch {
    doRegisterSettings(ctx.get('settings'))
  }

  function readLegacyScope() {
    if (modeScope === undefined) return {}
    try {
      const value = modeScope.get()
      return value !== null && typeof value === 'object' ? value : {}
    } catch {
      return {}
    }
  }

  function currentMode() {
    if (configBound) {
      const live = cfg('mode', undefined)
      const norm = normalizeLensId(live)
      return norm !== undefined ? norm : defaultLens()
    }
    const legacy = readLegacyScope()
    const norm = normalizeLensId(legacy.mode)
    return norm !== undefined ? norm : defaultLens()
  }

  function currentConfigSnapshot() {
    const legacy = configBound ? {} : readLegacyScope()
    const rawPolicy = configBound || config?.reasoningPolicy !== undefined ? cfg('reasoningPolicy', 'low') : legacy.reasoningPolicy
    const rawProvider = configBound || config?.customProvider !== undefined ? cfg('customProvider', '') : legacy.customProvider
    const rawModel = configBound || config?.customModel !== undefined ? cfg('customModel', '') : legacy.customModel
    const rawApply = configBound || config?.applyMode !== undefined ? cfg('applyMode', 'direct') : legacy.applyMode
    const rawGround = configBound || config?.contextGrounding !== undefined ? cfg('contextGrounding', true) : legacy.contextGrounding
    return {
      mode: currentMode(),
      reasoningPolicy: normalizeReasoningPolicy(rawPolicy),
      customProvider: typeof rawProvider === 'string' ? rawProvider.trim() : '',
      customModel: typeof rawModel === 'string' ? rawModel.trim() : '',
      applyMode: normalizeApplyMode(rawApply),
      contextGrounding: rawGround !== false,
    }
  }

  // ==================== 路由鉴权（兼容 0.3.0+ admit 与 0.2.x requestRejection） ====================
  function writeAuthRejection(res, status) {
    res.statusCode = status
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.end(status === 401 ? 'dsh web authentication required; reopen the URL printed by dsh web.\n' : 'forbidden\n')
  }

  function isAdmittedPeer(peer) {
    return peer !== undefined && peer !== null && typeof peer === 'object'
      && peer.principal !== undefined && peer.principal !== null
      && !(peer.signal !== undefined && peer.signal !== null && peer.signal.aborted === true)
  }

  function authorizeRoute(req, res, options, peer) {
    let rejection
    if (isAdmittedPeer(peer)) {
      // DSH 0.3.0+/0.4.0+ webServer 已通过 webserver/authorize 完成来源与凭据校验并传入 live PeerScope。
      // 不再二次调用 connection.admit(req)（避免 Cordis 子服务代理因未声明 connection:authentication / connection.authentication 抛出 TypeError）。
      rejection = undefined
    } else {
      const connection = ctx.get('connection')
      const hasAdmit = connection !== undefined && typeof connection.admit === 'function'
      const hasRejection = connection !== undefined && typeof connection.requestRejection === 'function'
      if (!hasAdmit && !hasRejection) {
        appendDiag({ stage: 'route-authorize', ok: false, detail: 'connection 服务不可用,已拒绝请求(失败关闭)' })
        jsonReply(res, 503, { ok: false, code: 'AUTH_SERVICE_MISSING', error: '鉴权服务不可用,请重启 DSH 后重试' })
        return false
      }

      try {
        if (hasAdmit) {
          const admission = connection.admit(req)
          if (admission && typeof admission === 'object') {
            if (typeof admission.rejection === 'number') {
              rejection = admission.rejection
            } else if (admission.peer !== undefined) {
              rejection = undefined
            } else {
              rejection = 403
            }
          } else {
            rejection = 403
          }
        } else {
          rejection = connection.requestRejection(req)
        }
      } catch (err) {
        console.error('dsh-prompt-enhance: authorizeRoute 异常:', err)
        appendDiag({ stage: 'route-authorize', ok: false, detail: String(err && err.message !== undefined ? err.message : err) })
        jsonReply(res, 403, { ok: false, code: 'REQUEST_REJECTED', error: '请求校验失败' })
        return false
      }
    }

    if (rejection !== undefined) {
      writeAuthRejection(res, rejection)
      return false
    }

    if (options !== null && typeof options === 'object' && options.skipToken === true) return true
    if (!tokenMatches(req.headers[TOKEN_HEADER])) {
      appendDiag({ stage: 'route-authorize', ok: false, detail: '令牌缺失或不匹配' })
      jsonReply(res, 403, { ok: false, code: 'TOKEN_REQUIRED', error: '缺少有效的进程令牌' })
      return false
    }
    return true
  }

  function registerRoute(route) {
    try {
      ctx.effect(() => ctx.webServer.register(route), `prompt-enhance: ${route.path}`)
      return true
    } catch (err) {
      console.error(`dsh-prompt-enhance: 路由注册失败(${route.path}):`, err)
      appendDiag({ stage: 'route-register', ok: false, detail: String(err && err.message !== undefined ? err.message : err) })
      return false
    }
  }

  function appendDiag(entry) {
    if (opts.diagFile === '') return
    try {
      if (!existsSync(dirname(opts.diagFile))) return
      appendFileSync(opts.diagFile, JSON.stringify(entry) + '\n')
    } catch (err) {
      console.error('dsh-prompt-enhance: 写诊断日志失败:', err)
    }
  }

  // ==================== 输入解析（确定性） ====================
  function detectDominantLanguage(text) {
    let cjk = 0
    let latin = 0
    for (const ch of text) {
      const code = ch.codePointAt(0)
      if ((code >= 0x4E00 && code <= 0x9FFF) || (code >= 0x3400 && code <= 0x4DBF) || (code >= 0xF900 && code <= 0xFAFF)) cjk++
      else if ((code >= 0x41 && code <= 0x5A) || (code >= 0x61 && code <= 0x7A)) latin++
    }
    if (cjk === 0 && latin === 0) return 'other'
    return cjk >= latin ? 'zh' : 'en'
  }

  function detectQuestionInput(text) {
    if (/^(?:请?帮我|麻烦|请)?(?:编写|写一个|写一份|写个|实现|开发|生成|制作|构建|设计一个|重构|整理|统计)/.test(text)) {
      return /[?？]\s*$/.test(text)
    }
    return /[?？]|(?:[吗呢]\s*[。!！]?$)|(?:^|[，,。；;：:\s])(?:为什么|如何|怎么|什么是|有什么区别|有啥区别|是多少|有哪些|请问|请解释|请说明|请分析|请给我|请提供|请给出|请举例|请演示|请模拟|告诉我|举个例子)|(?:\b(?:what|why|how|which|when|where|who|explain|describe|analyze|compare)\b)/im.test(text)
  }

  function parseInput(rawText) {
    const text = rawText.trim()
    if (text.length === 0) throw new Error('输入为空,请先输入内容')
    if (text.length > MAX_INPUT_CHARS) throw new Error(`输入过长(超过 ${MAX_INPUT_CHARS} 字符),请精简后再试`)
    return {
      text,
      language: detectDominantLanguage(text),
      hasCodeBlock: text.includes('```'),
      hasFormatTokens: /[*_#`]|markdown|加粗|代码块|表格/i.test(text),
      hasEmoji: EMOJI_RE.test(text) || /emoji|表情包|表情符号/i.test(text),
      isQuestion: detectQuestionInput(text),
      charCount: text.length,
      refTokens: extractRefTokens(text),
    }
  }

  // ==================== 终校验与按透镜分级的格式净化 ====================
  const QUESTION_TOKEN = /[?？]|[吗呢么]|为什么|如何|怎么|什么是|啥|多少|哪些|请解释|请说明|请分析|请描述|请比较|请谈谈|请评估|请介绍|请判断|请总结|请给我|请提供|请给出|请举例|请演示|请模拟|告诉我|给我一个|给出一个|给一个|\b(what|why|how|which|when|where|who|explain|describe|analyze|compare)\b/i

  function validateOutput(enhanced, parsed, formatPolicy = 'structured-plain') {
    const languageMatch = parsed.language === 'other' || detectDominantLanguage(enhanced) === parsed.language
    const lengthOk = enhanced.length <= MAX_OUTPUT_CHARS
    const hasCodeBlock = enhanced.includes('```')
    // technical-markdown 透镜允许输出简洁代码围栏（如验证命令/接口片段）；structured-plain 维持严禁
    const codeOk = formatPolicy === 'technical-markdown' || parsed.hasCodeBlock || !hasCodeBlock
    const questionOk = !parsed.isQuestion || QUESTION_TOKEN.test(enhanced)
    const refOk = refTokensPreserved(parsed.refTokens, enhanced)
    const issues = []
    if (!languageMatch) issues.push('输出语言与输入主导语言不一致,必须与输入语言一致')
    if (!lengthOk) issues.push(`输出过长,请压缩到 ${MAX_OUTPUT_CHARS} 字符以内`)
    if (!codeOk) issues.push('非编程任务不得输出代码块')
    if (!questionOk) issues.push('输入是提问/索取型请求,输出必须仍是该请求的精确化复述,不得直接回答或直接产出所索取的内容')
    if (!refOk) issues.push('引用记号(@开头的占位符)必须逐字原样保留、顺序不变,严禁无中生有编造新的@记号')
    return { valid: issues.length === 0, languageMatch, lengthOk, codeOk, questionOk, refOk, issues }
  }

  function tidyListMarkers(text) {
    const lines = text.split('\n')
    const bullet = /^[ \t]*[-*][ \t]+/
    const out = []
    for (let i = 0; i < lines.length; i++) {
      if (!bullet.test(lines[i])) { out.push(lines[i]); continue }
      let j = i
      while (j < lines.length && bullet.test(lines[j])) j++
      const run = j - i
      for (let k = i; k < j; k++) out.push(run >= 2 ? lines[k].replace(bullet, '• ') : lines[k])
      i = j - 1
    }
    return out.join('\n')
  }

  function stripInlineBackticksOutsideFences(text) {
    const parts = text.split(/(```[\s\S]*?```)/g)
    return parts.map((part, idx) => (idx % 2 === 1 ? part : part.replace(/`([^`\n]+)`/g, '$1'))).join('')
  }

  function truncatePreservingFences(text, max) {
    if (text.length <= max) return { text, truncated: false }
    let cut = max
    const lastFence = text.lastIndexOf('```', max)
    if (lastFence !== -1) {
      const openCount = (text.slice(0, lastFence).match(/```/g) || []).length
      if (openCount % 2 === 0) cut = lastFence
    }
    return { text: text.slice(0, cut) + '…', truncated: cut < text.length }
  }

  function stripDecorativeFormatting(text, parsed, formatPolicy = 'structured-plain') {
    let t = text
    // 无条件剥离双向控制符与零宽字符
    t = t.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')

    const stripBoldAndHeading = () => {
      t = t.replace(/\*\*/g, '').replace(/(?<![A-Za-z0-9_])__([^\s_][^_\n]*?)__(?![A-Za-z0-9_])/g, (m, inner) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(inner) ? m : inner))
      t = t.replace(/^#{1,6}\s+/gm, '')
    }

    if (formatPolicy === 'technical-markdown') {
      // 工程/调研/编排透镜：保留内联反引号 `symbol`、代码围栏与列表 - / 1.；仅剥离 **、非标识符 __ 与 ### 噪音
      stripBoldAndHeading()
    } else if (!parsed.hasFormatTokens) {
      // 纯净结构块透镜（creative / general）：剥离 Markdown 装饰，转换无序列表为 •，剥离围栏外反引号
      stripBoldAndHeading()
      t = tidyListMarkers(t)
      t = stripInlineBackticksOutsideFences(t)
    }

    if (!parsed.hasEmoji) t = t.replace(EMOJI_RE, '')
    return { text: t, stripped: t !== text }
  }

  // ==================== ID / 历史 / LLM 调用 ====================
  function makeId() {
    let uuid
    try { uuid = randomUUID() } catch { uuid = undefined }
    if (typeof uuid !== 'string' || uuid.length === 0) uuid = nodeRandomUUID()
    return 'prompt-enhance-' + uuid
  }

  function sanitizeHistory(history) {
    const clean = []
    if (!Array.isArray(history)) return clean
    let budget = 6000
    for (const item of history) {
      if (clean.length >= 8 || budget <= 0) break
      if (item === null || typeof item !== 'object') continue
      if (typeof item.text !== 'string') continue
      const role = item.role === 'assistant' ? 'assistant' : 'user'
      const raw = item.text.trim()
      if (raw.length === 0) continue
      let t = raw
      if (opts.historySanitize && !raw.includes('```')) {
        t = t.replace(/\*\*/g, '').replace(/(?<![A-Za-z0-9_])__([^\s_][^_\n]*?)__(?![A-Za-z0-9_])/g, (m, inner) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(inner) ? m : inner))
        t = t.replace(/^#{1,6}\s+/gm, '')
      }
      t = sliceHeadTail(t, 800)
      clean.push({ role, text: t })
      budget -= t.length
    }
    return clean
  }

  function buildMessages(history, text) {
    const messages = history.map((h) => ({
      id: makeId(),
      role: h.role,
      content: [{ type: 'text', text: h.text }],
      source: { kind: 'plugin', plugin: 'dsh-prompt-enhance' },
    }))
    messages.push({
      id: makeId(),
      role: 'user',
      content: [{ type: 'text', text: JSON.stringify(text) }],
      source: { kind: 'plugin', plugin: 'dsh-prompt-enhance' },
    })
    return messages
  }

  function systemFeedback(text) {
    return {
      id: makeId(),
      role: 'user',
      content: [{ type: 'text', text: '[系统校验反馈,不是待增强的用户输入]' + text }],
      source: { kind: 'plugin', plugin: 'dsh-prompt-enhance' },
    }
  }

  async function callLlm(route, system, messages, purpose, signal, onChunk) {
    const baseOptions = {
      provider: route.provider,
      model: route.model,
      system,
      messages,
      maxTokens: 8000,
    }
    const effectiveEffort = purpose === 'session-title' ? undefined : route.reasoningEffort
    if (opts.temperatureExplicit || effectiveEffort === undefined) {
      baseOptions.temperature = opts.temperature
    }
    if (effectiveEffort !== undefined) {
      baseOptions.reasoningEffort = effectiveEffort
    }
    const effectivePurpose = purpose !== undefined ? purpose : route.purpose
    if (effectivePurpose !== undefined) {
      baseOptions.purpose = effectivePurpose
    }

    if (!acquireModelSlot()) throw new Error('模型调用并发已达上限,请稍后再试')
    try {
      return await callLlmAttempts(baseOptions)
    } finally {
      releaseModelSlot()
    }

    async function callLlmAttempts(options) {
      const TIMEOUT_ERROR = '增强超时(45 秒),请重试'
      let strippedParamsOnce = false
      for (let attempt = 0; attempt < 2; attempt++) {
        let textOut = ''
        let finish = undefined
        const d = deadline(signal, LLM_TIMEOUT_MS, 'PROMPT_ENHANCE_TIMEOUT')
        let timedOut = false
        const expiry = new Promise((_, reject) => {
          const onAbort = () => {
            timedOut = true
            reject(new Error(TIMEOUT_ERROR))
          }
          if (d.signal.aborted) onAbort()
          else d.signal.addEventListener('abort', onAbort, { once: true })
        })
        const consume = (async () => {
          for await (const chunk of ctx.llm.stream(Object.assign({}, options, { signal: d.signal }))) {
            if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
              textOut += chunk.text
              if (typeof onChunk === 'function') onChunk(chunk.text)
            }
            if (chunk.type === 'finish') finish = chunk
          }
        })()
        expiry.catch(() => {})
        try {
          await Promise.race([consume, expiry])
        } catch (err) {
          if (signal !== undefined && signal.aborted === true) throw new Error('增强已取消')
          if (timedOut) {
            if (attempt === 0) continue
            throw new Error(TIMEOUT_ERROR)
          }
          // 参数不兼容自动无感降级重试一次（剥离 reasoningEffort 与 temperature）
          if (!strippedParamsOnce && isUnsupportedParamError(err) && (options.reasoningEffort !== undefined || options.temperature !== undefined)) {
            strippedParamsOnce = true
            const fallbackOpts = Object.assign({}, options)
            delete fallbackOpts.reasoningEffort
            delete fallbackOpts.temperature
            options = fallbackOpts
            continue
          }
          throw err
        } finally {
          d[Symbol.dispose]()
        }

        if (finish === undefined) throw new Error('增强调用未正常结束')
        const reason = finish.reason
        if (reason !== undefined && reason.kind === 'stop') {
          const out = textOut.trim()
          if (out.length === 0) throw new Error('模型未返回增强结果,请重试')
          return { text: out, truncated: false, empty: false }
        }
        if (reason !== undefined && reason.kind === 'max-tokens') {
          const out = textOut.trim()
          return { text: out, truncated: true, empty: out.length === 0 }
        }
        if (reason !== undefined && (reason.kind === 'error' || reason.kind === 'aborted')) {
          const msg = reason.failure !== undefined && typeof reason.failure.message === 'string' && reason.failure.message.length > 0
            ? reason.failure.message
            : '模型调用失败'
          const failureErr = new Error(msg)
          if (reason.failure !== undefined && typeof reason.failure.code === 'string' && reason.failure.code.length > 0) {
            failureErr.code = reason.failure.code
          }
          if (!strippedParamsOnce && isUnsupportedParamError(failureErr) && (options.reasoningEffort !== undefined || options.temperature !== undefined)) {
            strippedParamsOnce = true
            const fallbackOpts = Object.assign({}, options)
            delete fallbackOpts.reasoningEffort
            delete fallbackOpts.temperature
            options = fallbackOpts
            continue
          }
          throw failureErr
        }
        throw new Error('增强调用异常结束(' + String(reason !== undefined ? reason.kind : 'unknown') + ')')
      }
      throw new Error(TIMEOUT_ERROR)
    }
  }

  // ==================== 统一编译内核 ====================
  async function compilePrompt(rawText, rawHistory, options = {}) {
    if (typeof rawText !== 'string') throw new Error('请求缺少文本内容')
    const o = options !== null && typeof options === 'object' ? options : {}
    const signal = o.signal
    const sessionId = typeof o.sessionId === 'string' && o.sessionId.length > 0 ? o.sessionId : undefined
    const cfgSnap = currentConfigSnapshot()

    const parsed = parseInput(rawText)
    let route = await resolveModelRoute(ctx, {
      sessionId,
      reasoningPolicy: cfgSnap.reasoningPolicy,
      customProvider: cfgSnap.customProvider,
      customModel: cfgSnap.customModel,
    })
    if (route === undefined) throw new Error('未找到可用的默认模型,请在模型选择器中确认已配置模型')

    // 四维环境感知（传入 userText 供技能相关性检索）
    const groundingEnabled = o.contextGrounding !== undefined ? o.contextGrounding !== false : cfgSnap.contextGrounding
    const digest = await collectContextDigest(ctx, sessionId, { enabled: groundingEnabled, signal, userText: parsed.text })
    const history = sanitizeHistory(Array.isArray(rawHistory) ? rawHistory : digest.history)
    const messages = buildMessages(history, parsed.text)

    // 确定本次请求的透镜（请求显式指定 > 全局默认）
    const requestedRaw = typeof o.lens === 'string' && o.lens.length > 0
      ? o.lens
      : (typeof o.mode === 'string' && o.mode.length > 0 ? o.mode : cfgSnap.mode)
    const requestedLens = normalizeLensId(requestedRaw) || defaultLens()
    const isAuto = requestedLens === 'auto'

    const extraSegments = []
    if (o.finalPolish === true) extraSegments.push(FINAL_POLISH_SEGMENT)
    else if (o.stripUnconfirmed === true) extraSegments.push(STRIP_UNCONFIRMED_SEGMENT)

    const system = buildSystemPrompt(requestedLens, {
      contextBlock: digest.promptBlock,
      extraSegments,
    })

    // 解析状态跟踪
    let resolvedLens = isAuto ? 'general' : requestedLens
    let resolvedIntent = parsed.isQuestion ? 'question' : 'fill'
    let metaEmitted = false

    const emitMeta = () => {
      if (metaEmitted || typeof o.onMeta !== 'function') return
      metaEmitted = true
      o.onMeta({
        type: 'meta',
        lens: resolvedLens,
        intent: resolvedIntent,
        contextGrounded: digest.grounded,
        contextSummary: digest.summaryChips,
        model: route.model,
        provider: route.provider,
        reasoningPolicy: route.reasoningPolicy,
      })
    }

    // 非 auto 模式：在流开始前即可先发 meta
    if (!isAuto) emitMeta()

    const stripper = isAuto ? createHeaderStripper(hasLens) : null
    const handleChunk = typeof o.onDelta === 'function' || isAuto
      ? (chunk) => {
          if (stripper) {
            const res = stripper.push(chunk)
            if (res.headerChanged && res.header) {
              if (res.header.lens && res.header.lens !== 'auto') resolvedLens = res.header.lens
              if (res.header.intent) resolvedIntent = res.header.intent
              emitMeta()
            }
            if (res.text && typeof o.onDelta === 'function') {
              emitMeta()
              o.onDelta(res.text)
            }
          } else if (typeof o.onDelta === 'function') {
            o.onDelta(chunk)
          }
        }
      : undefined

    const resolveFormatPolicy = (lensId) => {
      const obj = getLens(lensId)
      return obj && obj.formatPolicy !== 'auto' ? obj.formatPolicy : 'structured-plain'
    }

    const extractAndCleanOutput = (raw) => {
      if (isAuto && typeof raw === 'string') {
        const trimmed = raw.trimStart()
        const nl = trimmed.indexOf('\n')
        const firstLine = nl >= 0 ? trimmed.slice(0, nl) : trimmed
        const header = parseRouteHeaderLine(firstLine, hasLens)
        if (header) {
          if (header.lens && header.lens !== 'auto') resolvedLens = header.lens
          if (header.intent) resolvedIntent = header.intent
        }
      }
      const t = stripAllRouteHeaders(raw)
      const s = stripSuggestTags(t)
      return tidyAfterStrip(s.text)
    }

    let call
    try {
      call = await callLlm(route, system, messages, undefined, signal, handleChunk)
    } catch (err) {
      if (route.source === 'custom' && isMissingModelOrProviderError(err)) {
        const fallbackRoute = await resolveModelRoute(ctx, {
          sessionId,
          reasoningPolicy: cfgSnap.reasoningPolicy,
          customProvider: '',
          customModel: '',
        })
        if (fallbackRoute !== undefined && (fallbackRoute.provider !== route.provider || fallbackRoute.model !== route.model)) {
          console.warn(`dsh-prompt-enhance: 专属模型 "${route.provider}/${route.model}" 运行时不可用，自动回退至 "${fallbackRoute.provider}/${fallbackRoute.model}"`)
          route = fallbackRoute
          call = await callLlm(route, system, messages, undefined, signal, handleChunk)
        } else {
          throw err
        }
      } else {
        throw err
      }
    }
    if (stripper) {
      const flushed = stripper.flush()
      if (flushed.headerChanged && flushed.header) {
        if (flushed.header.lens && flushed.header.lens !== 'auto') resolvedLens = flushed.header.lens
        if (flushed.header.intent) resolvedIntent = flushed.header.intent
      }
      emitMeta()
      if (flushed.text && typeof o.onDelta === 'function') o.onDelta(flushed.text)
    }

    let output = extractAndCleanOutput(call.text)
    let warning = undefined

    if (call.truncated) {
      if (call.empty) {
        const retry = await callLlm(route, system, messages.concat([
          systemFeedback('你上次因思考过程过长而未输出正文。请直接给出简洁完整的增强结果,不要任何解释。'),
        ]), 'session-title', signal)
        output = extractAndCleanOutput(retry.text)
        if (retry.truncated) warning = '模型输出仍被截断'
      } else {
        const retry = await callLlm(route, system, messages.concat([
          { id: makeId(), role: 'assistant', content: [{ type: 'text', text: output }], source: { kind: 'plugin', plugin: 'dsh-prompt-enhance' } },
          systemFeedback('你的输出被长度上限截断。请把增强结果压缩得简洁完整后重新输出,不要任何解释。'),
        ]), undefined, signal)
        output = extractAndCleanOutput(retry.text)
        if (retry.truncated) warning = '模型输出仍被截断'
      }
    }

    let formatPolicy = resolveFormatPolicy(resolvedLens)

    let validation = validateOutput(output, parsed, formatPolicy)
    if (!validation.valid) {
      const retry = await callLlm(route, system, messages.concat([
        { id: makeId(), role: 'assistant', content: [{ type: 'text', text: output }], source: { kind: 'plugin', plugin: 'dsh-prompt-enhance' } },
        systemFeedback('你的上次输出未通过校验:' + validation.issues.join(';') + '。请直接输出修正后的完整文本,不要任何解释。'),
      ]), undefined, signal)
      output = extractAndCleanOutput(retry.text)
      formatPolicy = resolveFormatPolicy(resolvedLens)
      if (retry.truncated) warning = warning === undefined ? '模型输出仍被截断' : warning + ';模型输出仍被截断'
      validation = validateOutput(output, parsed, formatPolicy)
    }

    if (!validation.codeOk) {
      output = output.replace(/```[\s\S]*?```/g, '')
      warning = warning === undefined ? '已剔除误输出的代码块' : warning + ';已剔除误输出的代码块'
    }

    const cleaned = stripDecorativeFormatting(output, parsed, formatPolicy)
    output = cleaned.text

    if (output.length > MAX_OUTPUT_CHARS) {
      const cut = truncatePreservingFences(output, MAX_OUTPUT_CHARS)
      output = cut.text
      warning = warning === undefined ? '输出超长已截断' : warning + ';输出超长已截断'
    }
    if (!validation.languageMatch) {
      warning = warning === undefined ? '语言一致性校验未完全通过' : warning + ';语言一致性校验未完全通过'
    }
    if (o.finalPolish === true) {
      output = stripSlotTags(output, 'remove')
    } else if (o.stripUnconfirmed === true) {
      output = stripSlotTags(output, 'first')
    } else {
      output = capSlots(output, 2)
    }
    output = output.trim()

    // @引用 保序硬回退（绝对底线）
    if (parsed.refTokens.length > 0 && !refTokensPreserved(parsed.refTokens, output)) {
      output = parsed.text
      warning = warning === undefined
        ? '引用记号(@...)未能原样保留,已回退为原文,请人工确认后重试'
        : warning + ';引用记号(@...)未能原样保留,已回退为原文'
    }

    if (output.length === 0) throw new Error('模型未返回增强结果,请重试')

    const slots = o.finalPolish === true || o.stripUnconfirmed === true ? [] : parseSlots(output)

    const result = {
      ok: true,
      enhanced: output,
      suggestedMode: null,
      lens: resolvedLens,
      intent: resolvedIntent,
      slots,
      contextGrounded: digest.grounded,
      contextSummary: digest.summaryChips,
      formatPolicy,
    }
    if (warning !== undefined) result.warning = warning
    return result
  }

  // ==================== HTTP 工具与成本闸门 ====================
  async function readBody(req, limit) {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > limit) throw new Error('请求体过大')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks).toString('utf8')
  }

  function jsonReply(res, status, payload) {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.end(JSON.stringify(payload))
  }

  let httpInflight = 0
  let modelInflight = 0
  let requestTimestamps = []

  function acquireModelSlot() {
    if (modelInflight >= MAX_MODEL_INFLIGHT) return false
    modelInflight++
    return true
  }
  function releaseModelSlot() {
    if (modelInflight > 0) modelInflight--
  }
  function rateLimited() {
    const now = Date.now()
    requestTimestamps = requestTimestamps.filter((t) => now - t < RATE_WINDOW_MS)
    if (requestTimestamps.length >= RATE_MAX_REQUESTS) return true
    requestTimestamps.push(now)
    return false
  }

  // 稳定 12 个错误码白名单（兼容 dsh-need-cards，优先识别 DSH 0.3.0+ LlmError.code）
  const KNOWN_MODEL_ERROR_CODES = new Set([
    'AUTH', 'MISSING_CREDENTIAL', 'INVALID_CREDENTIAL',
    'ACCOUNT_SIGN_IN_REQUIRED', 'ACCOUNT_TOKEN_INVALID',
    'QUOTA', 'ACCOUNT_QUOTA', 'RATE_LIMIT',
    'SERVER', 'TRANSPORT', 'STREAM_CLOSED', 'PI_AI_ERROR',
    'INVALID_REQUEST', 'INVALID_RESPONSE', 'MALFORMED_RESPONSE',
    'CONTEXT_WINDOW_EXCEEDED', 'CONTENT_REFUSED',
    'UNSUPPORTED_OPTION', 'UNSUPPORTED_REASONING_EFFORT', 'MODEL_UNSUPPORTED',
  ])

  function errorPayload(err) {
    const errCode = err && typeof err === 'object' && typeof err.code === 'string' ? err.code : ''
    const raw = String(err && err.message !== undefined ? err.message : err)
    if (errCode === 'ABORTED' || raw.includes('增强已取消') || raw.includes('PROMPT_ENHANCE_ABORTED')) return { code: 'CANCELLED', error: '增强已取消', status: 499 }
    if (errCode === 'TIMEOUT' || raw.includes('超时')) return { code: 'TIMEOUT', error: '增强超时,请重试', status: 504 }
    if (raw.includes('输入过长')) return { code: 'INPUT_TOO_LONG', error: `输入过长(超过 ${MAX_INPUT_CHARS} 字符),请精简后再试`, status: 400 }
    if (raw.includes('输入为空')) return { code: 'EMPTY_INPUT', error: '输入为空,请先输入内容', status: 400 }
    if (raw.includes('合法 JSON')) return { code: 'BAD_JSON', error: '请求体不是合法 JSON', status: 400 }
    if (raw.includes('请求体过大')) return { code: 'BODY_TOO_LARGE', error: '请求体过大', status: 413 }
    if (raw.includes('缺少文本')) return { code: 'MISSING_TEXT', error: '请求缺少文本内容', status: 400 }
    if (errCode === 'NO_ADAPTER' || errCode === 'UNKNOWN_MODEL' || isMissingModelOrProviderError(err)) {
      return { code: 'NO_MODEL', error: '所选优化模型当前不可用,请在设置页切换为「跟随当前对话模型」或有效模型', status: 503 }
    }
    if (raw.includes('未找到可用的默认模型')) return { code: 'NO_MODEL', error: '未找到可用的默认模型,请在模型选择器中确认已配置模型', status: 503 }
    if (raw.includes('模型调用并发已达上限')) return { code: 'MODEL_BUSY', error: '模型调用并发已达上限,请稍后再试', status: 429 }
    if (errCode === 'EMPTY_RESPONSE' || raw.includes('模型未返回增强结果')) return { code: 'EMPTY_MODEL_OUTPUT', error: '模型未返回增强结果,请重试', status: 502 }
    if (KNOWN_MODEL_ERROR_CODES.has(errCode)) {
      return { code: 'MODEL_ERROR', error: '模型调用失败,请检查当前模型配置与凭据后重试', status: 502 }
    }
    if (raw.includes('未正常结束') || raw.includes('异常结束') || raw.includes('模型调用失败')) return { code: 'MODEL_ERROR', error: '模型调用失败,请重试', status: 502 }
    return { code: 'INTERNAL', error: '增强失败,请重试', status: 500 }
  }

  function validateEnhancePost(req, res, peer) {
    if (!authorizeRoute(req, res, undefined, peer)) return false
    if (req.method !== 'POST') { jsonReply(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '仅支持 POST' }); return false }
    const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
    if (ct !== 'application/json') { jsonReply(res, 415, { ok: false, code: 'BAD_CONTENT_TYPE', error: 'Content-Type 必须为 application/json' }); return false }
    if (rateLimited()) { jsonReply(res, 429, { ok: false, code: 'RATE_LIMITED', error: `请求过于频繁(每分钟上限 ${RATE_MAX_REQUESTS} 次),请稍后再试` }); return false }
    if (httpInflight >= MAX_HTTP_INFLIGHT) { jsonReply(res, 429, { ok: false, code: 'TOO_MANY_INFLIGHT', error: '请求过于频繁,请稍后再试' }); return false }
    return true
  }

  function attachDisconnectAbort(res) {
    const controller = new AbortController()
    const onResClose = () => {
      if (res.writableEnded === true) return
      try { controller.abort() } catch { /* settled */ }
    }
    res.on('close', onResClose)
    const abortOnDisconnect = new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => {
        reject(new Error('增强已取消'))
      }, { once: true })
    })
    abortOnDisconnect.catch(() => {})
    return { controller, onResClose, abortOnDisconnect }
  }

  // ==================== 路由 1：同步增强（兼容 dsh-need-cards） ====================
  registerRoute({
    kind: 'exact',
    path: '/prompt-enhance/api/enhance',
    auth: 'required',
    handler: async (req, res, peer) => {
      if (!validateEnhancePost(req, res, peer)) return
      httpInflight++
      const { controller, onResClose, abortOnDisconnect } = attachDisconnectAbort(res)
      try {
        const body = await readBody(req, 4 * 1024 * 1024)
        let args = {}
        try { args = JSON.parse(body) } catch { throw new Error('请求体不是合法 JSON') }
        const sessionId = typeof args.sessionId === 'string' && args.sessionId.length > 0 ? args.sessionId : undefined
        const result = await Promise.race([
          compilePrompt(args.text, args.history, {
            sessionId,
            lens: args.lens,
            mode: args.mode,
            finalPolish: args.finalPolish === true,
            stripUnconfirmed: args.stripUnconfirmed === true,
            contextGrounding: args.contextGrounding,
            signal: controller.signal,
          }),
          abortOnDisconnect,
        ])
        jsonReply(res, 200, result)
      } catch (err) {
        if (res.writableEnded === false && controller.signal.aborted === true) {
          appendDiag({ stage: 'enhance', ok: false, code: 'CLIENT_DISCONNECTED', detail: '客户端断开,已中止' })
        } else {
          const payload = errorPayload(err)
          console.error('dsh-prompt-enhance: 增强请求失败:', payload.code, String(err && err.message !== undefined ? err.message : err))
          appendDiag({ stage: 'enhance', ok: false, code: payload.code, detail: String(err && err.message !== undefined ? err.message : err).slice(0, 300) })
          jsonReply(res, payload.status, { ok: false, code: payload.code, error: payload.error })
        }
      } finally {
        res.removeListener('close', onResClose)
        httpInflight--
      }
    },
  })

  // ==================== 路由 2：NDJSON 流式增强 ====================
  registerRoute({
    kind: 'exact',
    path: '/prompt-enhance/api/enhance-stream',
    auth: 'required',
    handler: async (req, res, peer) => {
      if (!validateEnhancePost(req, res, peer)) return
      httpInflight++
      const { controller, onResClose, abortOnDisconnect } = attachDisconnectAbort(res)
      let headersSent = false
      const writeNdjson = (obj) => {
        if (res.writableEnded === true || controller.signal.aborted === true) return
        if (!headersSent) {
          headersSent = true
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.setHeader('X-Content-Type-Options', 'nosniff')
          if (typeof res.flushHeaders === 'function') {
            try { res.flushHeaders() } catch { /* ignore */ }
          }
        }
        try { res.write(JSON.stringify(obj) + '\n') } catch { /* disconnected */ }
      }

      try {
        const body = await readBody(req, 4 * 1024 * 1024)
        let args = {}
        try { args = JSON.parse(body) } catch { throw new Error('请求体不是合法 JSON') }
        const sessionId = typeof args.sessionId === 'string' && args.sessionId.length > 0 ? args.sessionId : undefined
        const result = await Promise.race([
          compilePrompt(args.text, args.history, {
            sessionId,
            lens: args.lens,
            mode: args.mode,
            finalPolish: args.finalPolish === true,
            stripUnconfirmed: args.stripUnconfirmed === true,
            contextGrounding: args.contextGrounding,
            signal: controller.signal,
            onMeta: (meta) => writeNdjson(meta),
            onDelta: (text) => writeNdjson({ type: 'delta', text }),
          }),
          abortOnDisconnect,
        ])
        writeNdjson(Object.assign({ type: 'done' }, result))
        if (!res.writableEnded) res.end()
      } catch (err) {
        if (res.writableEnded === false && controller.signal.aborted === true) {
          appendDiag({ stage: 'enhance-stream', ok: false, code: 'CLIENT_DISCONNECTED', detail: '客户端断开,已中止' })
        } else {
          const payload = errorPayload(err)
          console.error('dsh-prompt-enhance: 流式增强失败:', payload.code, String(err && err.message !== undefined ? err.message : err))
          appendDiag({ stage: 'enhance-stream', ok: false, code: payload.code, detail: String(err && err.message !== undefined ? err.message : err).slice(0, 300) })
          if (headersSent) {
            writeNdjson({ type: 'error', ok: false, code: payload.code, error: payload.error })
            if (!res.writableEnded) res.end()
          } else {
            jsonReply(res, payload.status, { ok: false, code: payload.code, error: payload.error })
          }
        }
      } finally {
        res.removeListener('close', onResClose)
        httpInflight--
      }
    },
  })

  // ==================== 路由 3：透镜目录与配置 ====================
  registerRoute({
    kind: 'exact',
    path: '/prompt-enhance/api/modes',
    auth: 'required',
    handler: (req, res, peer) => {
      if (!authorizeRoute(req, res, undefined, peer)) return
      if (req.method !== 'GET') { jsonReply(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '仅支持 GET' }); return }
      reloadLenses()
      const snap = currentConfigSnapshot()
      jsonReply(res, 200, { ok: true, modes: publicLenses(), current: snap.mode, config: snap })
    },
  })

  // ==================== 路由 4：可用模型枚举 ====================
  registerRoute({
    kind: 'exact',
    path: '/prompt-enhance/api/models',
    auth: 'required',
    handler: async (req, res, peer) => {
      if (!authorizeRoute(req, res, undefined, peer)) return
      if (req.method !== 'GET') { jsonReply(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '仅支持 GET' }); return }
      const providers = await listAvailableModels(ctx)
      jsonReply(res, 200, { ok: true, providers })
    },
  })

  // ==================== 路由 5：进程令牌分发 ====================
  registerRoute({
    kind: 'exact',
    path: '/prompt-enhance/api/token',
    auth: 'required',
    handler: (req, res, peer) => {
      if (!authorizeRoute(req, res, { skipToken: true }, peer)) return
      if (req.method !== 'GET') { jsonReply(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '仅支持 GET' }); return }
      jsonReply(res, 200, { ok: true, token: PROCESS_TOKEN })
    },
  })

  // ==================== 诊断 / 可选自检工具 ====================
  const SELFTEST_CASES = {
    vague: { label: '模糊需求', text: '帮我写个周报,给老板看的那种,数据要清楚一点,别太长' },
    question: { label: '提问', text: '什么是RAG,它和微调有啥区别' },
    coding: { label: '工程修复', text: '帮我把设置页的保存报错修一下,补个测试' },
    creative_image: { label: '视觉·文生图', text: '帮我画个图,一个女孩在雨里撑伞,要那种很唯美的感觉' },
    creative_anim: { label: '代码动画', text: '用 WebGL 做一个 10 秒的产品发布片头动画' },
    research: { label: '调研交付', text: '对比一下市面上几个主流 AI 编程工具的优缺点,做一份给老板看的汇报' },
    agentic: { label: '长任务编排', text: '/plan 把这个仓库拆成多模块并行重构,不要动生产配置' },
  }

  function defineToolSafe(options, label) {
    try {
      return defineTool(options)
    } catch (err) {
      console.error(`dsh-prompt-enhance: 工具定义失败(${label}):`, err)
      appendDiag({ stage: 'tool-define', ok: false, detail: `${label}: ${String(err && err.message !== undefined ? err.message : err)}` })
      return undefined
    }
  }
  function registerToolSafe(tool, label) {
    try {
      ctx.tools.register(tool)
    } catch (err) {
      console.error(`dsh-prompt-enhance: 工具注册失败(${label}):`, err)
      appendDiag({ stage: 'tool-register', ok: false, detail: `${label}: ${String(err && err.message !== undefined ? err.message : err)}` })
    }
  }

  const selftestTool = opts.debugTools
    ? defineToolSafe({
        name: 'prompt_enhance_selftest',
        description: '意图编译器自检工具（需 debugTools: true 开启，每个用例触发真实模型调用）。',
        parameters: {
          case: { type: 'string', description: '用例名,缺省跑全部' },
          text: { type: 'string', description: '任意输入文本,优先于 case' },
        },
        timeoutMs: 600000,
        output: {
          schema: { type: 'object', additionalProperties: true },
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        execute: async (args, exec) => {
          const signal = exec !== null && exec !== undefined ? exec.signal : undefined
          const a = args !== null && typeof args === 'object' ? args : {}
          const cancelled = () => signal !== undefined && signal.aborted === true
          if (typeof a.text === 'string' && a.text.length > 0) {
            try {
              const result = await compilePrompt(a.text, undefined, { signal })
              return { cases: [{ input: a.text, ok: true, lens: result.lens, intent: result.intent, enhanced: result.enhanced, slots: result.slots, warning: result.warning }] }
            } catch (err) {
              return { cases: [{ input: a.text, ok: false, error: String(err && err.message !== undefined ? err.message : err) }] }
            }
          }
          const results = []
          const names = typeof a.case === 'string' && SELFTEST_CASES[a.case] !== undefined ? [a.case] : Object.keys(SELFTEST_CASES)
          for (const caseName of names) {
            if (cancelled()) {
              results.push({ case: caseName, ok: false, error: '已取消' })
              break
            }
            const c = SELFTEST_CASES[caseName]
            try {
              const result = await compilePrompt(c.text, undefined, { signal })
              results.push({ case: caseName, label: c.label, ok: true, lens: result.lens, intent: result.intent, enhanced: result.enhanced, slots: result.slots, warning: result.warning })
            } catch (err) {
              results.push({ case: caseName, label: c.label, ok: false, error: String(err && err.message !== undefined ? err.message : err) })
              if (cancelled()) break
            }
          }
          return { cases: results, cancelled: cancelled() }
        },
      }, 'prompt_enhance_selftest')
    : undefined
  if (selftestTool !== undefined) registerToolSafe(selftestTool, 'prompt_enhance_selftest')

  const diagTool = defineToolSafe({
    name: 'prompt_enhance_diag',
    description: '意图编译器内部诊断:检查安全栅栏、路由、透镜目录、环境感知服务与设置状态。零模型调用。',
    parameters: {},
    timeoutMs: 15000,
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    execute: async () => {
      const snap = currentConfigSnapshot()
      const conn = (() => { try { return ctx.get('connection') } catch { return undefined } })()
      return {
        version: PKG_VERSION,
        routes: [
          '/prompt-enhance/api/enhance',
          '/prompt-enhance/api/enhance-stream',
          '/prompt-enhance/api/modes',
          '/prompt-enhance/api/models',
          '/prompt-enhance/api/token',
        ],
        security: {
          fence: typeof conn?.admit === 'function' || typeof conn?.requestRejection === 'function',
          fenceMode: typeof conn?.admit === 'function' ? 'admit' : (typeof conn?.requestRejection === 'function' ? 'requestRejection' : 'missing'),
          token: 'enabled',
        },
        limits: {
          modelInflight,
          maxModelInflight: MAX_MODEL_INFLIGHT,
          httpInflight,
          maxHttpInflight: MAX_HTTP_INFLIGHT,
          rateWindowMs: RATE_WINDOW_MS,
          rateMaxRequests: RATE_MAX_REQUESTS,
        },
        sessions: (() => { try { return typeof ctx.get('sessions')?.get === 'function' } catch { return false } })(),
        sessionSkillCatalog: (() => { try { return typeof ctx.get('sessionSkillCatalog')?.list === 'function' } catch { return false } })(),
        settings: {
          service: (() => { try { return ctx.get('settings') !== undefined } catch { return false } })(),
          configBound,
          policy: settingsPolicy,
          registered: settingsRegistered,
          failed: settingsFailed,
          mode: snap.mode,
          modes: publicLenses().map((m) => m.id),
          reasoningPolicy: snap.reasoningPolicy,
          applyMode: snap.applyMode,
          contextGrounding: snap.contextGrounding,
        },
        debugTools: opts.debugTools === true,
        selftestRegistered: selftestTool !== undefined,
        diagFile: opts.diagFile === '' ? 'off' : opts.diagFile,
      }
    },
  }, 'prompt_enhance_diag')
  if (diagTool !== undefined) registerToolSafe(diagTool, 'prompt_enhance_diag')

  appendDiag({ stage: 'host-apply', ok: true, detail: `Intent Compiler v${PKG_VERSION} 已激活, 透镜: ${currentMode()}` })
}
