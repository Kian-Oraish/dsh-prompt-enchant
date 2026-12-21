// ============================================================================
// dsh-prompt-enhance · 双速模型路由引擎 (Dual-Speed Model Router)
// ----------------------------------------------------------------------------
// 优先级：
//   1. 用户在设置页显式指定的专属快模型 (customProvider + customModel)
//   2. 当前会话实际选用模型 session.requestContext()
//   3. 全局默认模型 agentDefaultModel.currentSelection()
//   4. 首个可用 provider 的首个 model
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

export async function resolveModelRoute(ctx, options = {}) {
  const customProvider = typeof options.customProvider === 'string' ? options.customProvider.trim() : ''
  const customModel = typeof options.customModel === 'string' ? options.customModel.trim() : ''
  const sessionId = typeof options.sessionId === 'string' && options.sessionId.length > 0 ? options.sessionId : undefined
  const policy = normalizeReasoningPolicy(options.reasoningPolicy)

  let base = undefined

  // 1) 专属快模型
  if (customProvider.length > 0 && customModel.length > 0) {
    base = { provider: customProvider, model: customModel, source: 'custom' }
  }

  // 2) 当前会话 requestContext()
  if (base === undefined && sessionId !== undefined) {
    try {
      const sessions = ctx?.get?.('sessions')
      const session = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
      if (session && typeof session.requestContext === 'function') {
        const rc = session.requestContext()
        if (rc && typeof rc.provider === 'string' && rc.provider.length > 0 && typeof rc.model === 'string' && rc.model.length > 0) {
          base = { provider: rc.provider, model: rc.model, source: 'session' }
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
        base = { provider: sel.provider, model: sel.model, source: 'default', reasoningEffort: sel.reasoningEffort }
      }
    } catch (err) {
      console.error('dsh-prompt-enhance: 读取默认模型失败:', err)
    }
  }

  // 4) 回退首个可用 provider/model
  if (base === undefined) {
    try {
      const providers = ctx.llm.listProviders()
      if (Array.isArray(providers) && providers.length > 0) {
        const models = await ctx.llm.listModels(providers[0].id)
        if (Array.isArray(models) && models.length > 0) {
          base = { provider: providers[0].id, model: models[0].id, source: 'fallback' }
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
  let providers = []
  try {
    providers = ctx.llm.listProviders()
  } catch {
    return out
  }
  if (!Array.isArray(providers)) return out
  for (const p of providers) {
    if (!p || typeof p.id !== 'string' || p.id.length === 0) continue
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

/** 判断是否为上游适配器拒绝 reasoningEffort / temperature 等可选参数的错误。 */
export function isUnsupportedParamError(err) {
  const msg = String((err && err.message !== undefined ? err.message : err) || '').toLowerCase()
  if (!msg) return false
  const mentionsParam = /reasoningeffort|reasoning_effort|reasoning|temperature|thinking/.test(msg)
  const mentionsUnsupported = /unsupported|unknown|invalid|not support|does not support|not allowed|unexpected|extra|unrecognized|不支持|无法识别|拒绝/.test(msg)
  return mentionsParam && mentionsUnsupported
}
