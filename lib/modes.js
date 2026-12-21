// ============================================================================
// dsh-prompt-enhance · 向后兼容薄门面 (re-exports backed by lib/lenses.js)
// ----------------------------------------------------------------------------
// v1.0 起所有提示词均迁入 prompts/ 单一事实源并由 lib/lenses.js 统一驱动。
// 本文件仅保留向后兼容导出，供旧调用方与迁移期脚本无缝过渡。
// ============================================================================
import {
  LEGACY_ALIASES,
  lensIds,
  hasLens,
  defaultLens,
  getLens,
  publicLenses,
  buildSystemPrompt as buildLensPrompt,
  coreFingerprint as lensCoreFingerprint,
} from './lenses.js'

export const MODE_IDS = lensIds()
export const MODES = Object.fromEntries(MODE_IDS.map((id) => [id, getLens(id)]))
export { LEGACY_ALIASES }

export function modeIds() {
  return lensIds()
}

export function hasMode(id) {
  return hasLens(id)
}

export function defaultMode() {
  return defaultLens()
}

export function buildSystemPrompt(modeId, options) {
  return buildLensPrompt(modeId, options)
}

export function publicModes() {
  return publicLenses()
}

export function coreFingerprint() {
  return lensCoreFingerprint()
}
