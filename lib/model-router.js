// ============================================================================
// dsh-prompt-enhance · 双速模型路由引擎 (Dual-Speed Model Router)
// ----------------------------------------------------------------------------
// 优先级（均校验 provider/model 可用性，失效自动向后无缝回退）：
//   1. 用户在设置页显式指定的专属快模型 (customProvider + customModel)
//   2. 当前会话实际选用模型 session.requestContext()
//   3. 全局默认模型 agentDefaultModel.currentSelection()
//   4. 遍历所有可用 provider，取首个有非空模型列表的 provider/model
//
// 推理档策略 (reasoningPolicy)：
//   - 'low' (默认)：强制钳制 reasoningEffort='low'，避免继承主模型 high 空想 12s+
//   - 'off'       ：不传 reasoningEffort 并附 purpose='session-title' 关闭思维链
//   - 'inherit'   ：原样透传主模型推理档
// ============================================================================

export function normalizeReasoningPolicy(raw) {
  if (raw === 'off' || raw === 'low' || raw === 'inherit') return raw
  return 'low'
}

function normalizeProviderList(ctx) {
  try {
    const raw = ctx?.llm?.listProviders?.()
    return Array.isArray(raw) ? raw.filter((p) => p && typeof p.id === 'string' && p.id.length > 0) : []
  } catch {
    return []
  }
}

export async function resolveModelRoute(ctx, options = {}) {
  const customProvider = typeof options.customProvider === 'string' ? options.customProvider.trim() : ''
  const customModel = typeof options.customModel === 'string' ? options.customModel.trim() : ''
  const sessionId = typeof options.sessionId === 'string' && options.sessionId.length > 0 ? options.sessionId : undefined
  const policy = normalizeReasoningPolicy(options.reasoningPolicy)

  const providers = normalizeProviderList(ctx)
  const availableProviders = new Set(providers.map((p) => p.id))
  const modelListCache = new Map()

  async function listModelsCached(providerId) {
    if (modelListCache.has(providerId)) return modelListCache.get(providerId)
    if (typeof ctx?.llm?.listModels !== 'function') return null
    try {
      const raw = await ctx.llm.listModels(providerId)
      const list = Array.isArray(raw) ? raw.filter((m) => m && typeof m.id === 'string' && m.id.length > 0) : []
      modelListCache.set(providerId, list)
      return list
    } catch {
      modelListCache.set(providerId, null)
      return null
    }
  }

  async function isCandidateAvailable(provider, model, checkModelList = true) {
    if (!provider || !model) return false
    if (availableProviders.size > 0 && !availableProviders.has(provider)) return false
    if (checkModelList && availableProviders.has(provider)) {
      const models = await listModelsCached(provider)
      if (Array.isArray(models) && models.length > 0 && !models.some((m) => m.id === model)) {
        return false
      }
    }
    return true
  }

  let base = undefined

  // 1) 专属快模型（若已从 provider/model 配置中移除，告警并无缝回退）
  if (customProvider.length > 0 && customModel.length > 0) {
    if (await isCandidateAvailable(customProvider, customModel, true)) {
      base = { provider: customProvider, model: customModel, source: 'custom' }
    } else {
      console.warn(`dsh-prompt-enhance: 已保存的专属模型 "${customProvider}/${customModel}" 当前不可用，自动回退至会话/默认模型`)
    }
  }

  // 2) 当前会话 requestContext()
  if (base === undefined && sessionId !== undefined) {
    try {
      const sessions = ctx?.get?.('sessions')
      const session = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
      if (session && typeof session.requestContext === 'function') {
        const rc = session.requestContext()
        if (rc && typeof rc.provider === 'string' && rc.provider.length > 0 && typeof rc.model === 'string' && rc.model.length > 0) {
          if (await isCandidateAvailable(rc.provider, rc.model, false)) {
            base = { provider: rc.provider, model: rc.model, source: 'session' }
          }
        }
      }
    } catch { /* fallback */ }
  }

  // 3) 全局默认模型 agentDefaultModel
  const defaultModel = ctx?.get?.('agentDefaultModel')
  let defaultEffort = undefined
  if (defaultModel !== undefined && typeof defaultModel.currentSelection === 'function') {
    try {
      const sel = defaultModel.currentSelection()
      if (sel && sel.reasoningEffort !== undefined) defaultEffort = sel.reasoningEffort
      if (base === undefined && sel && typeof sel.provider === 'string' && sel.provider.length > 0 && typeof sel.model === 'string' && sel.model.length > 0) {
        if (await isCandidateAvailable(sel.provider, sel.model, false)) {
          base = { provider: sel.provider, model: sel.model, source: 'default', reasoningEffort: sel.reasoningEffort }
        }
      }
    } catch (err) {
      console.error('dsh-prompt-enhance: 读取默认模型失败:', err)
    }
  }

  // 4) 遍历全部可用 provider，回退首个有非空模型列表的 provider/model
  if (base === undefined) {
    try {
      for (const p of providers) {
        const models = await listModelsCached(p.id)
        if (Array.isArray(models) && models.length > 0) {
          base = { provider: p.id, model: models[0].id, source: 'fallback' }
          break
        }
      }
    } catch (err) {
      console.error('dsh-prompt-enhance: 回退模型路由失败:', err)
    }
  }

  if (base === undefined) return undefined

  const route = {
    provider: base.provider,
    model: base.model,
    source: base.source,
    reasoningPolicy: policy,
  }

  if (policy === 'off') {
    route.purpose = 'session-title'
    // 刻意不设置 reasoningEffort
  } else if (policy === 'low') {
    route.reasoningEffort = 'low'
  } else {
    // inherit
    const inherited = base.reasoningEffort !== undefined ? base.reasoningEffort : defaultEffort
    if (inherited !== undefined) route.reasoningEffort = inherited
  }

  return route
}

/** 枚举当前可用 providers 与 models（供设置页下拉选择）。 */
export async function listAvailableModels(ctx) {
  const out = []
  const providers = normalizeProviderList(ctx)
  for (const p of providers) {
    let models = []
    try {
      const raw = await ctx.llm.listModels(p.id)
      if (Array.isArray(raw)) {
        models = raw
          .filter((m) => m && typeof m.id === 'string' && m.id.length > 0)
          .map((m) => ({
            id: m.id,
            name: typeof m.name === 'string' && m.name.length > 0 ? m.name : m.id,
          }))
      }
    } catch {
      models = []
    }
    out.push({
      id: p.id,
      name: typeof p.name === 'string' && p.name.length > 0 ? p.name : p.id,
      models,
    })
  }
  return out
}

/** 判断是否为 provider 或 model 不存在/未注册的错误（支持结构化 LlmError.code）。 */
export function isMissingModelOrProviderError(err) {
  const code = err && typeof err === 'object' && typeof err.code === 'string' ? err.code : ''
  if (code === 'NO_ADAPTER' || code === 'UNKNOWN_MODEL') return true
  const msg = String((err && err.message !== undefined ? err.message : err) || '')
  return /no adapter registered|does not own provider|unknown model|has no configured model/i.test(msg)
}

/** 判断是否为上游适配器拒绝 reasoningEffort / temperature 等可选参数的错误。 */
export function isUnsupportedParamError(err) {
  const code = err && typeof err === 'object' && typeof err.code === 'string' ? err.code : ''
  if (code === 'UNSUPPORTED_REASONING_EFFORT' || code === 'UNSUPPORTED_OPTION') return true
  const msg = String((err && err.message !== undefined ? err.message : err) || '').toLowerCase()
  if (!msg) return false
  const mentionsParam = /reasoningeffort|reasoning_effort|reasoning|temperature|thinking/.test(msg)
  const mentionsUnsupported = /unsupported|unknown|invalid|not support|does not support|not allowed|unexpected|extra|unrecognized|不支持|无法识别|拒绝/.test(msg)
  return mentionsParam && mentionsUnsupported
}
