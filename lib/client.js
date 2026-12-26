// ============================================================================
// dsh-prompt-enhance v1.1.0 · Client 半 (Zero-Dock 原位交互 + 原生按需抽屉)
// ----------------------------------------------------------------------------
// 零构建单文件 web bundle，仅 require('react')，全内联 currentColor SVG 与 CSS。
// 挂载三个官方槽位（均在 DSH 0.3.0-rc.4 CLIENT_SLOT_API 核实）：
//   1. conversation.input.right  → EnhanceButton（干净星标 + 原位优化中 / 还原恢复乒乓 + 右键微菜单）
//   2. conversation.input.dock   → IntentDock（order: 99，仅在待选参数 / 修改对比 / 报错时按需出现）
//   3. settings.section          → PweSettingsSection（默认优化风格 / 响应速度与模型 / 智能上下文）
// ============================================================================
window.__ModuleLoader__.load({
  id: 'dsh-prompt-enhance',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')

    const SETTINGS_NS = 'prompt-enhance'
    const MAX_VERSION_FRAMES = 5
    const SLOT_AUTOCLOSE_MS = 350
    const DEFAULT_LENSES_FALLBACK = [
      { id: 'auto', name: { zh: '自动识别', en: 'Auto Detect' }, description: { zh: '根据输入内容自动匹配编程开发、视觉创作、代码动画、深度调研、任务规划或日常通用风格。', en: 'Automatically matches the best optimization style for your input.' }, tags: [{ zh: '推荐', en: 'Recommended' }], formatPolicy: 'auto', icon: 'genstar', builtin: true },
      { id: 'coding', name: { zh: '编程开发', en: 'Coding' }, description: { zh: '面向代码编写、问题排查、重构与脚本开发，明确改动范围与验证标准，保留代码标识与清晰列表。', en: 'Clear scope, constraints, and verification for coding tasks.' }, tags: [{ zh: '编程', en: 'Coding' }, { zh: '开发', en: 'Dev' }], formatPolicy: 'technical-markdown', icon: 'coding', builtin: true },
      { id: 'creative', name: { zh: '视觉创作', en: 'Visual Creation' }, description: { zh: '面向 AI 绘画与视频生成，按五步法将口语描述转化为结构清晰的画面、构图、光影与镜头表达。', en: 'Structured visuals, composition, lighting, and camera cues for AI image and video generation.' }, tags: [{ zh: '图像', en: 'Image' }, { zh: '视频', en: 'Video' }], formatPolicy: 'structured-plain', icon: 'design', builtin: true },
      { id: 'motion', name: { zh: '代码动画', en: 'Code Animation' }, description: { zh: '面向 SVG、Canvas、WebGL2/Three.js、Remotion 与交互视觉展台，兼顾导演级分镜运镜与图形工程精度。', en: 'Storyboard timing, easing curves, and technical precision for code animation and WebGL/3D showcases.' }, tags: [{ zh: '动效', en: 'Motion' }, { zh: 'WebGL', en: '3D' }], formatPolicy: 'technical-markdown', icon: 'motion', builtin: true },
      { id: 'research', name: { zh: '深度调研', en: 'Deep Research' }, description: { zh: '面向行业调研、竞品分析、数据解读与汇报文档，理清信息范围、对比维度与输出规格。', en: 'Sources, dimensions, and deliverable specs for research tasks.' }, tags: [{ zh: '调研', en: 'Research' }, { zh: '报告', en: 'Report' }], formatPolicy: 'technical-markdown', icon: 'research', builtin: true },
      { id: 'agentic', name: { zh: '任务规划', en: 'Task Planning' }, description: { zh: '面向复杂多步任务与分工规划，明确阶段目标、执行边界与验收标准。', en: 'Milestones, boundaries, and acceptance checks for multi-step tasks.' }, tags: [{ zh: '规划', en: 'Plan' }, { zh: '多步', en: 'Steps' }], formatPolicy: 'technical-markdown', icon: 'agentic', builtin: true },
      { id: 'general', name: { zh: '日常通用', en: 'Everyday General' }, description: { zh: '轻度润色并按需补齐缺失细节，适用于日常提问、写作与沟通。', en: 'Light polish and targeted clarification for everyday prompts.' }, tags: [{ zh: '通用', en: 'General' }], formatPolicy: 'structured-plain', icon: 'sparkle', builtin: true },
    ]

    const LEGACY_ALIASES = { generic: 'general', design: 'creative' }

    function normalizeLensIdClient(id) {
      if (typeof id !== 'string') return 'auto'
      const k = id.trim().toLowerCase()
      if (!k) return 'auto'
      return LEGACY_ALIASES[k] || k
    }

    const CSS = [
      'body { --pwe-accent: #0071e3; --pwe-accent-soft: rgba(0, 113, 227, .12); --pwe-accent-border: rgba(0, 113, 227, .35); --pwe-surface: rgba(255, 255, 255, .92); --pwe-surface-2: rgba(244, 245, 248, .92); --pwe-border: rgba(15, 23, 42, .10); --pwe-text: #1d1d1f; --pwe-muted: #6e6e73; --pwe-del-bg: rgba(229, 72, 77, .14); --pwe-del-fg: #c92a2a; --pwe-add-bg: rgba(26, 156, 90, .14); --pwe-add-fg: #0b7a43; }',
      'body[data-ds-dark-theme] { --pwe-accent: #0a84ff; --pwe-accent-soft: rgba(10, 132, 255, .20); --pwe-accent-border: rgba(10, 132, 255, .45); --pwe-surface: rgba(28, 30, 36, .92); --pwe-surface-2: rgba(40, 43, 52, .92); --pwe-border: rgba(255, 255, 255, .10); --pwe-text: #f2f4f7; --pwe-muted: #98a0ad; --pwe-del-bg: rgba(255, 99, 105, .20); --pwe-del-fg: #ff8b90; --pwe-add-bg: rgba(52, 199, 123, .18); --pwe-add-fg: #6ee7a8; }',

      // ===== 输入框右侧原位工具组（conversation.input.right）=====
      '.pwe-wrap { display: inline-flex; align-items: center; gap: 4px; height: 100%; position: relative; }',
      '.pwe-btn { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border-radius: var(--dsw-radius-sm, 8px); border: none; background: transparent; cursor: pointer; color: var(--dsw-alias-label-secondary, var(--pwe-muted)); transition: background .16s ease, color .16s ease, opacity .16s ease, transform .14s ease; }',
      '.pwe-btn:hover:not(:disabled) { color: var(--dsw-alias-label-primary, var(--pwe-text)); background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.14)); }',
      '.pwe-btn:active:not(:disabled) { transform: scale(.94); background: var(--dsw-alias-interactive-bg-active, rgba(128,128,128,.22)); }',
      '.pwe-btn:disabled { opacity: .36; cursor: not-allowed; }',
      '.pwe-btn.pwe-busy .pwe-icon { animation: pwe-breathe 1.2s ease-in-out infinite, pwe-flicker 1.2s ease-in-out infinite; }',
      '.pwe-btn.pwe-busy { color: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); animation: pwe-glow 1.2s ease-in-out infinite; }',
      '.pwe-btn.pwe-error { color: var(--dsw-alias-state-error-primary, #e5484d); }',
      '.pwe-icon { width: 16px; height: 16px; display: block; flex: none; }',
      '.pwe-inline-status { border: none; background: transparent; padding: 0 2px; font-size: 12px; line-height: 1; font-family: inherit; color: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); white-space: nowrap; cursor: pointer; animation: pwe-shimmer 1.3s ease-in-out infinite, pwe-slide-in .16s ease; }',
      '.pwe-revert-pill { display: inline-flex; align-items: center; justify-content: center; height: 26px; padding: 0 8px; border-radius: 999px; border: none; background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12)); color: var(--dsw-alias-label-secondary, var(--pwe-muted)); font-size: 12px; line-height: 1; font-family: inherit; cursor: pointer; white-space: nowrap; transition: background .15s ease, color .15s ease, transform .14s ease; animation: pwe-slide-in .16s ease; }',
      '.pwe-revert-pill:hover { background: var(--dsw-alias-interactive-bg-active, rgba(128,128,128,.20)); color: var(--dsw-alias-label-primary, var(--pwe-text)); }',
      '.pwe-revert-pill:active { transform: scale(.96); }',
      '.pwe-btn[data-tooltip]::after { content: attr(data-tooltip); position: absolute; bottom: calc(100% + 8px); left: 50%; transform: translateX(-50%) translateY(3px); background: var(--dsw-alias-tooltip-bg, rgba(24, 26, 31, .95)); color: #fff; font-size: 11.5px; line-height: 1.25; padding: 5px 9px; border-radius: 6px; white-space: nowrap; opacity: 0; pointer-events: none; transition: opacity .15s ease, transform .15s ease; z-index: 80; }',
      '.pwe-btn[data-tooltip]:hover::after, .pwe-btn[data-tooltip]:focus-visible::after { opacity: 1; transform: translateX(-50%) translateY(0); }',

      // 右键微菜单（原生菜单令牌）
      '.pwe-menu { position: absolute; right: 0; bottom: calc(100% + 8px); z-index: 120; width: 188px; padding: 5px; border-radius: var(--dsw-radius-lg, 12px); background: var(--dsw-specific-menu, var(--pwe-surface)); backdrop-filter: var(--dsw-menu-backdrop-filter, blur(16px)); border: 0.5px solid var(--dsw-alias-border-l1, var(--pwe-border)); box-shadow: var(--dsw-elevation-prominent, var(--dsw-shadow-lv3, 0 12px 32px rgba(0,0,0,.18))); display: flex; flex-direction: column; gap: 2px; animation: pwe-dock-in .14s ease; }',
      '.pwe-menu-title { padding: 4px 8px 2px; font-size: 11px; color: var(--dsw-alias-label-tertiary, var(--pwe-muted)); letter-spacing: .1px; }',
      '.pwe-menu-sep { height: 0.5px; background: var(--dsw-alias-border-l1, var(--pwe-border)); margin: 3px 6px; }',
      '.pwe-menu-item { display: flex; align-items: center; gap: 8px; width: 100%; border: none; background: transparent; color: var(--dsw-alias-label-primary, var(--pwe-text)); padding: 6px 8px; border-radius: var(--dsw-radius-sm, 8px); font-size: 12.5px; text-align: left; cursor: pointer; font-family: inherit; transition: background .12s ease; }',
      '.pwe-menu-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12)); }',
      '.pwe-menu-item.pwe-active { color: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); font-weight: 540; }',
      '.pwe-menu-check { margin-left: auto; font-size: 11.5px; color: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); }',

      '@keyframes pwe-breathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.22); } }',
      '@keyframes pwe-flicker { 0%, 100% { opacity: 1; } 50% { opacity: .72; } }',
      '@keyframes pwe-glow { 0%, 100% { box-shadow: 0 0 0 0 rgba(0, 113, 227, 0); } 50% { box-shadow: 0 0 9px 1px var(--pwe-accent-soft); } }',
      '@keyframes pwe-shimmer { 0%, 100% { opacity: .6; } 50% { opacity: 1; } }',
      '@keyframes pwe-slide-in { from { opacity: 0; transform: translateX(4px); } to { opacity: 1; transform: translateX(0); } }',
      '@keyframes pwe-dock-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }',

      // ===== 按需内嵌抽屉（严格复刻 DSH 0.3.0-rc.4 QueueDock.module.css 几何）=====
      '.pwe-dock-outer { box-sizing: border-box; flex: none; width: calc(100% - var(--dsh-composer-side-clearance, 32px) - var(--dsh-composer-side-clearance, 32px) - var(--dsh-composer-dock-inset, 12px) - var(--dsh-composer-dock-inset, 12px)); max-width: calc(var(--dsh-composer-card-max-width, 760px) - var(--dsh-composer-dock-inset, 12px) - var(--dsh-composer-dock-inset, 12px)); margin: 0 auto calc(0px - var(--dsh-composer-stack-gap, 8px) - 3px); padding: 0 var(--dsh-composer-dock-inset, 12px); animation: pwe-dock-in .16s cubic-bezier(.22, 1, .36, 1); }',
      '.pwe-dock-panel { position: relative; isolation: isolate; overflow: hidden; box-sizing: border-box; width: 100%; padding: 9px 12px 16px; border-radius: var(--dsw-radius-lg, 12px) var(--dsw-radius-lg, 12px) 0 0; background: var(--dsw-specific-menu, var(--pwe-surface)); backdrop-filter: var(--dsw-menu-backdrop-filter, blur(16px)); border: 0.5px solid var(--dsw-alias-border-l1, var(--pwe-border)); border-bottom: none; color: var(--dsw-alias-label-primary, var(--pwe-text)); font-size: 12.5px; display: flex; flex-direction: column; gap: 7px; }',
      '.pwe-dock-head { display: flex; align-items: center; gap: 8px; min-height: 22px; }',
      '.pwe-dock-hint { font-size: 12px; color: var(--dsw-alias-label-tertiary, var(--pwe-muted)); }',
      '.pwe-dock-error { font-size: 12px; color: var(--dsw-alias-state-error-primary, #e5484d); }',
      '.pwe-dock-spacer { flex: 1 1 auto; }',
      '.pwe-dock-btn { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 9px; border-radius: var(--dsw-radius-sm, 8px); border: 0.5px solid var(--dsw-alias-border-l1, var(--pwe-border)); background: transparent; color: var(--dsw-alias-label-primary, var(--pwe-text)); font-size: 12px; font-family: inherit; cursor: pointer; white-space: nowrap; transition: background .14s ease; }',
      '.pwe-dock-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12)); }',
      '.pwe-dock-btn.pwe-primary { background: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); border-color: transparent; color: var(--dsw-alias-label-primary-foreground, #fff); font-weight: 540; }',
      '.pwe-dock-btn.pwe-primary:hover:not(:disabled) { filter: brightness(1.06); }',
      '.pwe-dock-close { width: 22px; height: 22px; padding: 0; justify-content: center; border: none; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-tertiary, var(--pwe-muted)); cursor: pointer; display: inline-flex; align-items: center; font-size: 15px; line-height: 1; }',
      '.pwe-dock-close:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12)); color: var(--dsw-alias-label-primary, var(--pwe-text)); }',

      // 待补充参数胶囊
      '.pwe-slots { display: flex; flex-direction: column; gap: 6px; }',
      '.pwe-slot-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.pwe-slot-label { font-size: 12px; color: var(--dsw-alias-label-secondary, var(--pwe-muted)); min-width: 44px; }',
      '.pwe-pill { display: inline-flex; align-items: center; height: 24px; padding: 0 10px; border-radius: 999px; border: 0.5px solid var(--dsw-alias-border-l2, var(--pwe-border)); background: transparent; color: var(--dsw-alias-label-primary, var(--pwe-text)); font-size: 12px; font-family: inherit; cursor: pointer; transition: background .14s ease, border-color .14s ease, color .14s ease; }',
      '.pwe-pill:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12)); border-color: var(--dsw-alias-border-l1, var(--pwe-border)); }',
      '.pwe-pill.pwe-selected { background: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); border-color: transparent; color: var(--dsw-alias-label-primary-foreground, #fff); font-weight: 520; }',
      '.pwe-slot-custom { height: 24px; padding: 0 9px; width: 128px; border-radius: 999px; border: 0.5px solid var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); background: var(--dsw-alias-bg-layer-2, var(--pwe-surface)); color: var(--dsw-alias-label-primary, var(--pwe-text)); font-size: 12px; font-family: inherit; outline: none; }',

      // 内联修改对比
      '.pwe-diff { max-height: 150px; overflow-y: auto; padding: 8px 10px; border-radius: var(--dsw-radius-md, 10px); background: var(--dsw-alias-interactive-bg-hover, var(--pwe-surface-2)); border: 0.5px solid var(--dsw-alias-border-l1, var(--pwe-border)); font-size: 12.5px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; }',
      '.pwe-diff-del { background: var(--pwe-del-bg); color: var(--pwe-del-fg); text-decoration: line-through; border-radius: 3px; padding: 0 1px; }',
      '.pwe-diff-add { background: var(--pwe-add-bg); color: var(--pwe-add-fg); border-radius: 3px; padding: 0 1px; }',

      // ===== 设置后台面板 =====
      '.pwe-panel { display: flex; flex-direction: column; gap: 20px; }',
      '.pwe-panel-section { display: flex; flex-direction: column; gap: 10px; }',
      '.pwe-panel-head { display: flex; flex-direction: column; gap: 3px; }',
      '.pwe-panel-title { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: -0.2px; color: var(--dsw-alias-label-primary, var(--pwe-text)); }',
      '.pwe-panel-sub { margin: 0; font-size: 12.5px; color: var(--dsw-alias-label-tertiary, var(--pwe-muted)); }',
      '.pwe-modes { display: flex; flex-direction: column; gap: 8px; }',
      '.pwe-mode-row { position: relative; display: flex; align-items: flex-start; gap: 11px; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--dsw-alias-border-l1, var(--pwe-border)); background: var(--dsw-alias-bg-layer-2, #fff); cursor: pointer; transition: border-color .2s ease, background .2s ease; }',
      'body[data-ds-dark-theme] .pwe-mode-row { background: #1e1f22; border-color: rgba(255, 255, 255, .10); }',
      '.pwe-mode-row:hover { background: var(--dsw-alias-interactive-bg-hover, #f7f8fa); }',
      '.pwe-mode-row.pwe-mode-current { border-color: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); background: var(--pwe-accent-soft); }',
      'body[data-ds-dark-theme] .pwe-mode-row.pwe-mode-current { border-color: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0a84ff)); background: #23272e; }',
      '.pwe-mode-row.pwe-mode-disabled { opacity: .55; cursor: not-allowed; }',
      '.pwe-mode-radio { position: absolute; opacity: 0; width: 1px; height: 1px; }',
      '.pwe-mode-dot { flex-shrink: 0; width: 18px; height: 18px; margin-top: 2px; border-radius: 50%; border: 1.5px solid rgba(120, 120, 128, .38); display: flex; align-items: center; justify-content: center; transition: border-color .18s ease; }',
      '.pwe-mode-dot::after { content: ""; width: 9px; height: 9px; border-radius: 50%; background: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); transform: scale(0); transition: transform .2s ease; }',
      '.pwe-mode-row.pwe-mode-current .pwe-mode-dot { border-color: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); }',
      '.pwe-mode-row.pwe-mode-current .pwe-mode-dot::after { transform: scale(1); }',
      '.pwe-mode-icon { flex-shrink: 0; width: 16px; height: 16px; margin-top: 3px; color: var(--dsw-alias-label-primary, var(--pwe-text)); }',
      '.pwe-mode-main { flex: 1; min-width: 0; }',
      '.pwe-mode-name { font-size: 14px; font-weight: 590; color: var(--dsw-alias-label-primary, var(--pwe-text)); }',
      '.pwe-mode-desc { display: block; margin-top: 3px; font-size: 12.5px; line-height: 1.45; color: var(--dsw-alias-label-tertiary, var(--pwe-muted)); }',
      '.pwe-mode-tags { flex-shrink: 0; display: flex; gap: 5px; flex-wrap: wrap; margin-top: 2px; }',
      '.pwe-mode-tag { font-size: 11px; color: var(--dsw-alias-label-secondary, var(--pwe-muted)); background: var(--dsw-alias-interactive-bg-hover, rgba(120, 120, 128, .12)); padding: 2px 8px; border-radius: 999px; white-space: nowrap; }',
      '.pwe-mode-check { flex-shrink: 0; margin-top: 2px; width: 18px; height: 18px; border-radius: 50%; background: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); color: var(--dsw-alias-label-primary-foreground, #fff); display: flex; align-items: center; justify-content: center; font-size: 11px; opacity: 0; transform: scale(.5); transition: opacity .18s ease, transform .2s ease; }',
      '.pwe-mode-row.pwe-mode-current .pwe-mode-check { opacity: 1; transform: scale(1); }',

      '.pwe-card { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; border-radius: 14px; border: 1px solid var(--dsw-alias-border-l1, var(--pwe-border)); background: var(--dsw-alias-bg-layer-2, #fff); }',
      'body[data-ds-dark-theme] .pwe-card { background: #1e1f22; border-color: rgba(255, 255, 255, .10); }',
      '.pwe-field-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.pwe-field-label { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 180px; }',
      '.pwe-field-name { font-size: 13.5px; font-weight: 560; color: var(--dsw-alias-label-primary, var(--pwe-text)); }',
      '.pwe-field-hint { font-size: 12px; color: var(--dsw-alias-label-tertiary, var(--pwe-muted)); }',
      '.pwe-seg { display: inline-flex; padding: 2px; border-radius: 9px; background: var(--dsw-alias-interactive-bg-hover, rgba(120, 120, 128, .12)); gap: 2px; }',
      '.pwe-seg-btn { border: none; background: transparent; color: var(--dsw-alias-label-secondary, var(--pwe-muted)); font-size: 12px; font-family: inherit; padding: 5px 10px; border-radius: 7px; cursor: pointer; transition: all .15s ease; white-space: nowrap; }',
      '.pwe-seg-btn.pwe-active { background: var(--dsw-alias-bg-layer-2, var(--pwe-surface)); color: var(--dsw-alias-label-primary, var(--pwe-text)); font-weight: 560; box-shadow: 0 1px 3px rgba(0,0,0,.12); }',
      '.pwe-select { min-width: 200px; height: 32px; padding: 0 10px; border-radius: var(--dsw-radius-sm, 8px); border: 1px solid var(--dsw-alias-border-l1, var(--pwe-border)); background: var(--dsw-alias-bg-layer-2, var(--pwe-surface)); color: var(--dsw-alias-label-primary, var(--pwe-text)); font-size: 12.5px; font-family: inherit; }',
      '.pwe-toggle { width: 40px; height: 22px; border-radius: 999px; border: none; background: rgba(120, 120, 128, .3); position: relative; cursor: pointer; transition: background .18s ease; padding: 0; }',
      '.pwe-toggle.pwe-on { background: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); }',
      '.pwe-toggle::after { content: ""; position: absolute; left: 2px; top: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.22); transition: transform .18s ease; }',
      '.pwe-toggle.pwe-on::after { transform: translateX(18px); background: var(--dsw-alias-label-primary-foreground, #fff); }',

      '.pwe-statusbar { display: flex; align-items: center; gap: 6px; padding: 10px 2px 0; border-top: 0.5px solid var(--dsw-alias-border-l1, var(--pwe-border)); font-size: 12.5px; color: var(--dsw-alias-label-tertiary, var(--pwe-muted)); }',
      '.pwe-statusbar b { color: var(--dsw-alias-label-primary, var(--pwe-text)); font-weight: 590; }',
      '.pwe-status-ok { color: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #0071e3)); font-weight: 600; }',
      '.pwe-statusbar b.pwe-status-error { color: var(--dsw-alias-state-error-primary, #e5484d); }',
      '.pwe-nav-star { width: 16px; height: 16px; display: block; flex: none; }',
      '@media (prefers-reduced-motion: reduce) { .pwe-dock-outer, .pwe-menu, .pwe-inline-status, .pwe-revert-pill, .pwe-mode-row, .pwe-mode-dot::after, .pwe-mode-check, .pwe-btn, .pwe-pill, .pwe-toggle::after { transition: none !important; animation: none !important; } }',
    ].join('\n')

    // ==================== 内联 SVG 图标集（currentColor） ====================
    const SPARKLE_PATH = "M883.2,512.0 L861.2,524.2 L821.1,533.6 L790.0,541.2 L767.2,547.9 L749.1,553.8 L734.1,559.2 L721.4,564.2 L710.7,569.0 L700.9,573.4 L692.3,577.6 L684.5,581.7 L677.4,585.7 L671.3,589.7 L665.5,593.6 L659.7,597.2 L654.5,601.1 L649.6,604.8 L644.9,608.6 L640.5,612.4 L636.0,616.1 L631.7,619.8 L627.6,623.7 L623.8,627.8 L620.0,631.9 L616.0,635.9 L612.2,640.2 L608.5,644.8 L604.8,649.6 L600.9,654.3 L597.1,659.4 L593.6,665.4 L589.8,671.5 L585.9,678.0 L581.9,684.9 L577.6,692.3 L573.3,700.5 L568.9,710.4 L564.1,721.0 L559.1,733.7 L553.7,748.7 L547.8,766.7 L541.2,789.6 L533.6,821.0 L524.2,861.6 L512.0,883.2 L499.8,861.2 L490.4,821.1 L482.8,790.0 L476.1,767.2 L470.2,749.1 L464.8,734.1 L459.8,721.4 L455.0,710.7 L450.6,700.9 L446.4,692.3 L442.3,684.5 L438.3,677.4 L434.3,671.3 L430.4,665.5 L426.7,659.8 L422.9,654.5 L419.2,649.6 L415.4,644.9 L411.6,640.5 L407.9,636.0 L404.2,631.7 L400.3,627.6 L396.2,623.8 L392.1,620.0 L388.1,616.0 L383.8,612.2 L379.2,608.5 L374.4,604.8 L369.7,600.9 L364.4,597.2 L358.6,593.6 L352.5,589.8 L346.0,585.9 L339.1,581.9 L331.7,577.6 L323.5,573.3 L313.6,568.9 L303.0,564.1 L290.3,559.1 L275.3,553.7 L257.3,547.8 L234.4,541.2 L203.0,533.6 L162.4,524.2 L140.8,512.0 L162.8,499.8 L202.9,490.4 L234.0,482.8 L256.8,476.1 L274.9,470.2 L289.9,464.8 L302.6,459.8 L313.3,455.0 L323.1,450.6 L331.7,446.4 L339.5,442.3 L346.6,438.3 L352.7,434.3 L358.5,430.4 L364.3,426.8 L369.5,422.9 L374.4,419.2 L379.1,415.4 L383.5,411.6 L388.0,407.9 L392.3,404.2 L396.4,400.3 L400.2,396.2 L404.0,392.1 L408.0,388.1 L411.8,383.8 L415.5,379.2 L419.2,374.4 L423.1,369.7 L426.9,364.6 L430.4,358.6 L434.2,352.5 L438.1,346.0 L442.1,339.1 L446.4,331.7 L450.7,323.5 L455.1,313.6 L459.9,303.0 L464.9,290.3 L470.3,275.3 L476.2,257.3 L482.8,234.4 L490.4,203.0 L499.8,162.4 L512.0,140.8 L524.2,162.8 L533.6,202.9 L541.2,234.0 L547.9,256.8 L553.8,274.9 L559.2,289.9 L564.2,302.6 L569.0,313.3 L573.4,323.1 L577.6,331.7 L581.7,339.5 L585.7,346.6 L589.7,352.7 L593.6,358.5 L597.2,364.3 L601.1,369.5 L604.8,374.4 L608.6,379.1 L612.4,383.5 L616.1,388.0 L619.8,392.3 L623.7,396.4 L627.8,400.2 L631.9,404.0 L635.9,408.0 L640.2,411.8 L644.8,415.5 L649.6,419.2 L654.3,423.1 L659.4,426.9 L665.4,430.4 L671.5,434.2 L678.0,438.1 L684.9,442.1 L692.3,446.4 L700.5,450.7 L710.4,455.1 L721.0,459.9 L733.7,464.9 L748.7,470.3 L766.7,476.2 L789.6,482.8 L821.0,490.4 L861.6,499.8 Z"
    const DESIGN_PATH = "M506 117L521 117L538 130L555 162L584 231L605 271L636 317L669 352L711 385L761 413L886 460L904 473L911 488L909 503L896 519L869 534L790 567L736 596L683 635L658 659L642 679L658 696L667 701L678 685L712 656L740 642L770 634L787 632L821 634L856 647L875 662L883 672L890 687L893 708L889 730L881 748L866 768L851 780L856 789L856 798L848 816L839 825L819 836L789 839L768 831L760 821L728 821L701 814L675 799L660 782L653 762L633 750L609 728L585 776L542 886L533 898L520 905L503 903L487 886L439 768L419 729L394 692L363 729L331 760L298 785L270 800L275 831L275 849L268 857L262 856L257 851L239 809L226 809L209 802L200 792L194 778L195 750L200 741L216 728L208 698L213 688L204 686L194 677L187 660L187 637L193 606L199 606L209 613L225 629L235 646L237 668L234 677L227 685L237 687L250 724L261 723L269 726L281 718L326 677L345 655L351 644L319 616L273 586L225 562L135 523L120 510L114 496L117 479L132 464L164 450L237 425L281 405L325 378L363 346L391 315L412 285L442 231L485 135L495 123L506 117Z M401 444L385 450L378 457L371 473L371 487L376 500L386 511L395 515L408 516L419 512L431 501L436 490L437 474L432 460L424 451L413 445L401 444Z M619 444L606 448L596 457L589 474L589 486L594 500L603 510L613 515L627 516L639 511L649 501L654 489L655 475L651 462L641 450L631 445L619 444Z M445 533L438 538L437 547L452 565L475 578L504 585L530 584L554 577L574 565L589 548L587 536L577 533L571 537L567 545L547 558L525 564L502 564L473 555L457 542L455 536L445 533Z M766 660L750 666L740 681L742 692L748 698L759 702L770 702L784 697L796 683L795 672L788 664L778 660L766 660Z M699 734L688 740L684 747L684 755L689 763L702 766L709 764L717 757L720 745L714 736L699 734Z M842 682L835 684L829 690L827 701L835 711L849 713L860 707L863 694L857 685L842 682Z M749 762L736 769L733 782L740 791L755 793L764 788L768 774L761 764L749 762Z M817 731L805 739L804 752L814 760L829 760L838 752L838 740L830 732L817 731Z"
    const GENSTAR_PATH = "M662 219L675 290L689 338L713 389L739 425L767 452L811 480L868 502L908 511L849 528L804 548L763 575L733 605L706 645L690 681L674 737L663 805L646 721L626 665L621 655L616 658L607 658L602 653L602 644L611 636L599 619L591 630L585 632L577 629L573 624L574 611L580 606L587 606L586 602L575 596L570 587L563 598L559 600L548 598L543 592L542 585L545 578L552 572L540 562L532 569L518 567L513 559L515 548L512 546L510 555L504 563L500 565L487 563L482 557L480 548L483 541L490 535L478 528L473 527L471 530L462 531L452 526L446 518L441 525L430 528L422 524L417 514L420 504L428 498L437 498L446 507L450 501L461 495L476 498L489 491L481 482L481 473L489 463L500 462L506 465L511 473L510 481L514 480L513 468L520 459L532 458L540 465L552 455L543 447L543 437L549 430L560 429L567 434L570 440L580 428L586 425L573 416L573 405L578 399L587 397L596 403L598 409L610 392L602 385L603 374L608 370L617 370L620 373L623 367L633 344L648 295L662 219Z M460 463L471 464L479 474L477 486L467 493L456 491L449 480L452 469L460 463Z M459 533L473 535L479 544L477 555L466 563L456 561L449 551L451 540L459 533Z M431 463L439 465L446 474L443 487L435 492L424 490L418 482L420 470L431 463Z M429 533L441 536L445 543L445 552L442 557L432 562L424 560L418 552L419 540L429 533Z M522 572L533 573L539 581L539 590L531 599L520 599L513 592L513 580L522 572Z M522 429L531 429L539 437L539 448L529 456L519 454L513 447L513 438L522 429Z M492 430L503 432L509 442L506 452L499 457L487 455L482 448L483 437L492 430Z M460 570L471 571L477 578L478 585L475 592L467 597L458 596L451 587L453 575L460 570Z M494 570L502 572L508 580L507 591L498 598L486 595L482 589L484 576L494 570Z M396 499L406 500L413 510L412 519L403 526L396 526L387 518L387 508L396 499Z M461 431L471 433L477 440L475 452L468 457L460 457L452 449L452 439L461 431Z M399 533L407 535L413 546L411 553L403 559L394 558L387 549L390 538L399 533Z M396 467L406 468L413 478L411 487L404 492L396 492L388 484L388 475L396 467Z M551 605L561 606L567 614L565 625L558 630L547 628L542 620L544 610L551 605Z M427 570L440 572L444 580L442 589L433 595L423 592L419 585L420 576L427 570Z M428 432L439 434L444 441L442 451L434 457L425 455L420 449L420 440L428 432Z M551 399L559 399L567 407L567 415L559 423L551 423L543 416L543 407L551 399Z M366 500L376 503L380 510L377 521L369 525L360 522L356 515L358 506L366 500Z M522 606L531 607L537 615L535 625L528 630L522 630L514 623L514 614L522 606Z M491 605L498 605L506 612L505 623L496 629L488 627L483 620L485 610L491 605Z M368 468L376 471L380 478L378 487L372 492L361 490L357 484L359 473L368 468Z M364 534L373 534L379 540L380 548L372 557L361 555L357 549L357 542L364 534Z M461 604L471 606L475 612L473 623L467 627L457 626L453 621L453 611L461 604Z M521 400L532 402L536 408L534 418L527 423L519 422L513 414L514 406L521 400Z M490 401L499 401L505 407L506 415L499 423L490 423L483 416L483 409L490 401Z M334 501L344 503L348 510L347 518L340 524L334 524L326 517L326 509L334 501Z M460 401L469 402L474 408L473 419L465 424L458 423L452 414L454 406L460 401Z M397 566L405 567L411 574L411 581L404 588L396 588L389 581L391 570L397 566Z M396 438L407 440L411 447L409 455L403 460L396 460L389 453L389 445L396 438Z M430 605L439 607L443 614L441 623L434 627L426 626L421 619L423 609L430 605Z M581 369L590 371L594 378L592 386L585 391L575 388L572 382L574 374L581 369Z M430 402L438 404L442 409L441 419L434 424L427 423L422 418L422 409L430 402Z M581 638L586 638L593 644L592 654L585 659L580 659L573 653L574 643L581 638Z M367 566L373 567L378 573L378 581L371 587L363 586L358 578L361 569L367 566Z M364 440L372 440L378 446L378 453L373 459L366 460L359 455L358 447L364 440Z M304 503L311 503L317 510L317 516L312 522L303 522L297 516L299 506L304 503Z M334 536L344 538L347 543L347 549L342 555L335 556L328 551L327 543L334 536Z M334 470L341 470L347 476L347 483L341 489L334 489L328 484L328 476L334 470Z M397 409L405 410L409 414L409 423L404 428L396 428L391 424L390 416L397 409Z M396 599L404 599L408 602L410 610L407 616L397 618L392 615L390 607L396 599Z M550 370L557 370L562 374L563 382L557 389L550 389L544 384L544 376L550 370Z M551 639L559 641L562 645L562 652L556 658L547 657L543 650L545 643L551 639Z M461 638L467 639L472 646L471 653L466 657L457 656L453 649L454 643L461 638Z M491 639L498 640L502 645L502 653L496 658L490 658L484 652L485 643L491 639Z M520 371L526 371L532 376L532 385L526 390L517 388L514 383L514 378L520 371Z M364 600L372 600L376 603L377 613L374 617L361 616L359 605L364 600Z M304 536L311 537L316 543L314 552L309 555L300 553L297 547L298 541L304 536Z M520 640L526 640L532 646L531 655L524 659L517 657L514 653L514 646L520 640Z M274 503L279 504L284 511L283 518L278 522L272 522L266 517L267 507L274 503Z M491 371L499 373L502 377L502 384L494 390L487 388L484 383L485 376L491 371Z M303 471L312 472L316 478L314 486L309 489L302 488L298 483L298 476L303 471Z M368 408L377 414L375 424L369 427L362 425L359 420L361 411L368 408Z M459 371L465 371L471 377L471 383L465 389L459 389L454 385L454 376L459 371Z M335 441L343 442L347 448L345 456L340 459L333 458L329 453L329 447L335 441Z M335 567L342 568L346 573L346 579L340 585L333 584L329 579L329 573L335 567Z M273 537L283 540L284 549L279 554L273 554L267 548L269 539L273 537Z M302 571L309 571L314 576L314 582L308 588L301 587L297 582L297 576L302 571Z M272 472L279 472L284 479L282 486L278 489L272 489L267 484L267 477L272 472Z M428 375L435 375L440 381L439 388L434 392L427 391L423 386L423 381L428 375Z M398 379L406 381L409 387L408 392L403 396L397 396L392 391L392 384L398 379Z M303 437L308 437L313 441L313 450L308 454L299 452L297 448L298 441L303 437Z M239 505L246 505L251 511L246 521L239 521L234 515L239 505Z M333 406L340 407L344 412L343 419L337 423L328 418L328 411L333 406Z M334 600L339 601L344 609L338 617L333 617L327 612L328 604L334 600Z M428 643L434 643L439 648L438 656L433 659L428 659L423 654L423 648L428 643Z M398 630L404 631L408 636L408 641L403 646L397 646L392 642L392 635L398 630Z M581 340L590 344L590 352L586 356L579 356L575 352L575 345L581 340Z M366 376L373 377L376 381L376 386L372 391L364 391L361 388L361 380L366 376Z M580 673L585 673L590 678L590 683L585 688L579 688L575 683L575 678L580 673Z M239 472L248 475L249 482L246 486L236 485L234 478L239 472Z M239 539L244 539L249 544L248 551L243 554L236 552L234 547L239 539Z M366 636L374 638L376 642L375 647L369 651L364 650L361 646L361 640L366 636Z M489 675L497 676L499 679L497 687L491 689L486 686L485 679L489 675Z M269 569L275 571L277 575L273 583L266 583L263 579L264 572L269 569Z M271 412L277 412L281 416L281 421L277 425L268 422L267 417L271 412Z M273 600L278 601L281 605L281 610L276 614L268 611L268 604L273 600Z M489 342L495 342L499 346L499 351L495 355L489 355L486 352L486 345L489 342Z M266 442L271 442L275 446L272 455L265 455L262 451L262 446L266 442Z M520 341L528 345L528 351L523 355L518 354L515 349L516 344L520 341Z M459 676L467 680L467 685L463 689L457 689L454 686L454 680L459 676Z M519 675L525 675L528 678L528 684L524 688L516 685L515 680L519 675Z M207 507L214 507L217 510L217 516L214 519L207 519L204 516L207 507Z M550 675L557 679L557 685L552 689L545 685L545 679L550 675Z M457 339L466 341L465 350L457 351L454 348L457 339Z M550 341L557 345L557 350L553 354L545 351L545 345L550 341Z M301 632L307 632L310 636L309 641L305 644L299 643L297 639L301 632Z M333 348L338 348L342 352L340 359L333 360L330 357L330 351L333 348Z M302 381L307 382L310 386L307 393L298 391L298 384L302 381Z M241 638L248 643L244 650L236 648L236 641L241 638Z M399 348L406 352L403 360L397 360L394 357L395 350L399 348Z M333 663L341 665L340 673L330 672L330 666L333 663Z M213 574L220 578L220 583L216 586L210 585L208 581L213 574Z M399 667L406 671L403 679L397 679L394 675L394 671L399 667Z M238 376L247 378L248 382L245 386L236 385L238 376Z M154 507L162 511L159 518L153 518L150 514L154 507Z M211 441L219 443L218 451L213 452L209 449L211 441Z M611 678L619 681L616 689L609 687L608 682L611 678Z M613 339L619 342L616 350L609 347L609 342L613 339Z M429 340L436 343L433 350L426 347L429 340Z M181 476L188 478L187 485L179 484L178 479L181 476Z M180 538L187 539L186 547L182 548L178 545L180 538Z M115 508L122 511L118 518L112 515L112 510L115 508Z M491 309L497 311L497 317L494 319L488 316L491 309Z M490 711L497 714L494 721L488 719L490 711Z M156 442L163 444L161 451L154 449L156 442Z M547 309L554 310L555 314L552 318L546 317L547 309Z M548 713L554 714L554 721L546 720L548 713Z M159 574L163 576L162 583L156 583L154 580L159 574Z M428 697L435 701L431 706L425 703L428 697Z"

    const LENS_ICONS = {
      auto: { d: GENSTAR_PATH, fillRule: 'evenodd' },
      genstar: { d: GENSTAR_PATH, fillRule: 'evenodd' },
      coding: { d: 'M360 260 L120 512 L360 764 L416 708 L230 512 L416 316 Z M664 260 L608 316 L794 512 L608 708 L664 764 L904 512 Z M548 220 L432 804 L504 804 L620 220 Z', fillRule: undefined },
      creative: { d: DESIGN_PATH, fillRule: 'evenodd' },
      design: { d: DESIGN_PATH, fillRule: 'evenodd' },
      motion: { d: 'M160 208 L864 208 L864 816 L160 816 Z M232 280 L232 744 L792 744 L792 280 Z M416 368 L672 512 L416 656 Z', fillRule: 'evenodd' },
      research: { d: 'M512 128 L660 400 L904 512 L660 624 L512 896 L364 624 L120 512 L364 400 Z M512 368 A144 144 0 1 0 512 656 A144 144 0 1 0 512 368 Z', fillRule: 'evenodd' },
      agentic: { d: 'M512 170 A110 110 0 1 0 512 390 A110 110 0 1 0 512 170 Z M240 650 A100 100 0 1 0 240 850 A100 100 0 1 0 240 650 Z M784 650 A100 100 0 1 0 784 850 A100 100 0 1 0 784 650 Z M472 372 L276 664 L334 700 L530 408 Z M552 372 L494 408 L690 700 L748 664 Z M336 720 L336 784 L688 784 L688 720 Z', fillRule: undefined },
      general: { d: SPARKLE_PATH, fillRule: undefined },
      sparkle: { d: SPARKLE_PATH, fillRule: undefined },
      generic: { d: SPARKLE_PATH, fillRule: undefined },
    }

    function iconDefFor(lensId) {
      const k = normalizeLensIdClient(lensId)
      return LENS_ICONS[k] || LENS_ICONS.sparkle
    }

    function LensIcon(props) {
      const def = (props && props.def) || iconDefFor(props && props.lensId)
      const size = (props && typeof props.size === 'number') ? props.size : 16
      const pathProps = { d: def.d, fill: 'currentColor' }
      if (def.fillRule) pathProps.fillRule = def.fillRule
      return React.createElement('svg', {
        viewBox: '0 0 1024 1024',
        width: size,
        height: size,
        className: (props && props.className) || 'pwe-icon',
        'aria-hidden': 'true',
      }, React.createElement('path', pathProps))
    }

    function pickLocale(obj) {
      if (typeof obj === 'string') return obj
      if (obj && typeof obj === 'object') {
        const lang = typeof document !== 'undefined' && document.documentElement && typeof document.documentElement.lang === 'string' && /^en/i.test(document.documentElement.lang) ? 'en' : 'zh'
        return obj[lang] || obj.zh || obj.en || ''
      }
      return ''
    }

    // ==================== 纯函数：待选参数解析、0ms 替换、Diff、NDJSON、版本栈 ====================
    const SLOT_RE = /【待确认(?:[:：]([^()（）【】]*))?(?:[（(]([^【】]*)[）)])?】|待确认[:：]\s*([^()（）【】]*)(?:[（(]([^()（）【】]*)[）)])?|待确认\s*[（(]([^()（）【】]*)[）)]/g

    function parseSlotsClient(text) {
      if (typeof text !== 'string' || !text) return []
      const items = []
      SLOT_RE.lastIndex = 0
      let m
      while ((m = SLOT_RE.exec(text)) !== null) {
        const name = (m[1] !== undefined ? m[1] : (m[3] !== undefined ? m[3] : '')).trim()
        const candRaw = m[2] !== undefined ? m[2] : (m[4] !== undefined ? m[4] : (m[5] !== undefined ? m[5] : ''))
        const candidates = candRaw.split(/[\/、,，]/).map((s) => s.trim()).filter(Boolean)
        let element = name
        if (!element) {
          const before = text.slice(Math.max(0, m.index - 12), m.index)
          element = before.replace(/[\s(（,，。;；:：、-]+$/g, '').trim() || '该要素'
        }
        items.push({
          id: 'slot-' + items.length,
          index: items.length,
          element,
          candidates,
          raw: m[0],
          start: m.index,
          end: m.index + m[0].length,
          currentText: m[0],
          chosen: null,
        })
      }
      return items
    }

    function applySlotChoice(text, slots, slotId, chosenValue, refs) {
      const idx = slots.findIndex((s) => s.id === slotId)
      if (idx < 0) return { ok: false, reason: 'slot-not-found', text, slots, refs }
      const slot = slots[idx]
      const currentRaw = slot.currentText || slot.raw
      let start = slot.start
      let end = slot.end
      if (text.slice(start, end) !== currentRaw) {
        const fallback = text.indexOf(currentRaw)
        if (fallback < 0) return { ok: false, reason: 'slot-text-missing', text, slots, refs }
        start = fallback
        end = fallback + currentRaw.length
      }
      const delta = chosenValue.length - (end - start)

      let nextRefs = refs
      if (Array.isArray(refs) && refs.length > 0) {
        const relocated = []
        for (const r of refs) {
          const rStart = typeof r.tpStart === 'number' ? r.tpStart : r.offset
          const rLen = typeof r.tpEnd === 'number' ? (r.tpEnd - r.tpStart) : r.length
          const rEnd = rStart + rLen
          if (start < rEnd && end > rStart) {
            return { ok: false, reason: 'overlaps-ref', text, slots, refs }
          }
          const shift = rStart >= end ? delta : 0
          const copy = Object.assign({}, r)
          if (typeof copy.tpStart === 'number') {
            copy.tpStart = copy.tpStart + shift
            copy.tpEnd = copy.tpEnd + shift
          }
          if (typeof copy.offset === 'number') {
            copy.offset = copy.offset + shift
          }
          relocated.push(copy)
        }
        nextRefs = relocated
      }

      const nextText = text.slice(0, start) + chosenValue + text.slice(end)
      const nextSlots = slots.map((s, i) => {
        if (i === idx) {
          return Object.assign({}, s, { start, end: start + chosenValue.length, currentText: chosenValue, chosen: chosenValue })
        }
        if (s.start >= end) {
          return Object.assign({}, s, { start: s.start + delta, end: s.end + delta })
        }
        return s
      })
      return { ok: true, text: nextText, slots: nextSlots, refs: nextRefs, delta }
    }

    /** 底层 5 帧非破坏性版本栈：始终钉住 frames[0]（原始草稿），超出上限时淘汰最旧中间帧。 */
    function pushVersionFrame(frames, frame, maxFrames = MAX_VERSION_FRAMES) {
      const list = Array.isArray(frames) ? frames.slice() : []
      if (list.length > 0 && list[list.length - 1].textPart === frame.textPart && list[list.length - 1].label === frame.label) {
        return list
      }
      list.push(frame)
      while (list.length > maxFrames) {
        list.splice(1, 1)
      }
      return list
    }

    /** 切换版本帧前自动保护手改内容：若当前草稿不在栈中，先静默压栈为「手改稿」再切换。 */
    function switchVersionFrame(frames, currentTextPart, targetId, meta = {}) {
      let nextFrames = Array.isArray(frames) ? frames.slice() : []
      const exists = nextFrames.some((f) => f.textPart === currentTextPart)
      if (typeof currentTextPart === 'string' && currentTextPart.length > 0 && !exists) {
        nextFrames = pushVersionFrame(nextFrames, {
          id: 'edit-' + Date.now() + '-' + nextFrames.length,
          label: '手改稿',
          textPart: currentTextPart,
          cmdPrefix: meta.cmdPrefix || '',
          claimed: !!meta.claimed,
          structuredRefs: meta.structuredRefs || null,
          isManualEdit: true,
        })
      }
      const target = nextFrames.find((f) => f.id === targetId) || null
      return { frames: nextFrames, target }
    }

    function tokenizeForDiff(text) {
      if (typeof text !== 'string' || !text) return []
      return text.match(/[A-Za-z0-9_./:@-]+|\s+|./g) || []
    }

    function computeInlineDiff(oldText, newText) {
      const a = tokenizeForDiff(oldText)
      const b = tokenizeForDiff(newText)
      if (a.length * b.length > 180_000) {
        return [{ type: 'del', text: oldText }, { type: 'add', text: newText }]
      }
      const m = a.length
      const n = b.length
      const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
      for (let i = m - 1; i >= 0; i--) {
        for (let j = n - 1; j >= 0; j--) {
          if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1
          else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1]
        }
      }
      const raw = []
      let i = 0
      let j = 0
      while (i < m && j < n) {
        if (a[i] === b[j]) { raw.push({ type: 'eq', text: a[i] }); i++; j++ }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { raw.push({ type: 'del', text: a[i] }); i++ }
        else { raw.push({ type: 'add', text: b[j] }); j++ }
      }
      while (i < m) raw.push({ type: 'del', text: a[i++] })
      while (j < n) raw.push({ type: 'add', text: b[j++] })

      const merged = []
      for (const seg of raw) {
        const last = merged[merged.length - 1]
        if (last && last.type === seg.type) last.text += seg.text
        else merged.push({ type: seg.type, text: seg.text })
      }
      return merged
    }

    async function parseNdjsonStream(body, onEvent) {
      if (!body || typeof body.getReader !== 'function') return
      const reader = body.getReader()
      const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null
      let buf = ''
      const flushLines = (final) => {
        const lines = buf.split('\n')
        buf = final ? '' : (lines.pop() || '')
        for (const line of lines) {
          const t = line.trim()
          if (!t) continue
          try {
            const evt = JSON.parse(t)
            if (evt && typeof evt === 'object') onEvent(evt)
          } catch { /* skip malformed line */ }
        }
      }
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder ? decoder.decode(value, { stream: true }) : String(value)
        flushLines(false)
      }
      if (decoder) buf += decoder.decode()
      flushLines(true)
    }

    // ==================== @引用 保护工具 ====================
    function locateTokens(tokens, text) {
      if (!Array.isArray(tokens) || typeof text !== 'string') return null
      const spans = []
      let from = 0
      for (const t of tokens) {
        const i = text.indexOf(t, from)
        if (i === -1) return null
        spans.push([i, i + t.length])
        from = i + t.length
      }
      return spans
    }

    function buildRefs(draft, textPart, cmdPrefixLen, occurrences) {
      if (!Array.isArray(occurrences) || occurrences.length === 0) return { refs: [], ok: true }
      const refs = []
      for (const o of occurrences) {
        if (o === null || typeof o !== 'object') return { refs: null, ok: false }
        if (typeof o.offset !== 'number' || typeof o.length !== 'number' || o.length <= 0) return { refs: null, ok: false }
        const tpStart = o.offset - cmdPrefixLen
        const tpEnd = tpStart + o.length
        if (tpStart < 0 || tpEnd > textPart.length) return { refs: null, ok: false }
        refs.push({ text: textPart.slice(tpStart, tpEnd), tpStart, tpEnd, raw: o })
      }
      refs.sort((a, b) => a.tpStart - b.tpStart)
      return { refs, ok: true }
    }

    function canRestoreStructuredRefs(refs) {
      return Array.isArray(refs) && refs.length > 0 && refs.every((r) => r.raw !== null && typeof r.raw === 'object' && typeof r.raw.clipboardText === 'string')
    }

    function applyStructuredRefDraft(actions, cmdPrefix, claimed, refs, targetTextPart) {
      const spans = locateTokens(refs.map((r) => r.text), targetTextPart)
      if (spans === null) return false
      const relocated = refs.map((r, idx) => Object.assign({}, r.raw, {
        offset: cmdPrefix.length + spans[idx][0],
        length: spans[idx][1] - spans[idx][0],
      }))
      const snapshot = { text: cmdPrefix + targetTextPart, references: relocated }
      if (claimed && cmdPrefix.length > 0) snapshot.command = { token: cmdPrefix }
      actions.setDraft(snapshot)
      return true
    }

    function applyGapEdits(actions, draftNow, cmdPrefixLen, textPartLen, refs, enhanced) {
      const spans = locateTokens(refs.map((r) => r.text), enhanced)
      if (spans === null) return false
      const n = refs.length
      for (let i = n; i >= 0; i--) {
        const gsTp = i === 0 ? 0 : refs[i - 1].tpEnd
        const geTp = i === n ? textPartLen : refs[i].tpStart
        const es = i === 0 ? 0 : spans[i - 1][1]
        const ee = i === n ? enhanced.length : spans[i][0]
        const gapText = enhanced.slice(es, ee)
        const gs = cmdPrefixLen + gsTp
        const ge = cmdPrefixLen + geTp
        if (draftNow.slice(gs, ge) === gapText) continue
        draftNow = draftNow.slice(0, gs) + gapText + draftNow.slice(ge)
        actions.setDraft(draftNow)
      }
      return true
    }

    function writeDraftPreservingRefs(actions, targetTextPart, frameCtx) {
      if (!actions || typeof actions.setDraft !== 'function') return
      const cmdPrefix = frameCtx.cmdPrefix || ''
      const claimed = !!frameCtx.claimed
      const refs = frameCtx.structuredRefs
      if (Array.isArray(refs) && refs.length > 0) {
        if (canRestoreStructuredRefs(refs)) {
          applyStructuredRefDraft(actions, cmdPrefix, claimed, refs, targetTextPart)
          return
        }
        if (typeof frameCtx.draftNow === 'string' && applyGapEdits(actions, frameCtx.draftNow, cmdPrefix.length, frameCtx.textPartNow.length, refs, targetTextPart)) {
          return
        }
      }
      actions.setDraft(cmdPrefix + targetTextPart)
    }

    // ==================== 进程令牌与流式 RPC ====================
    var tokenState = { value: null, inflight: null }
    function fetchToken() {
      if (tokenState.value !== null) return Promise.resolve(tokenState.value)
      if (tokenState.inflight !== null) return tokenState.inflight
      tokenState.inflight = fetch('/prompt-enhance/api/token', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      }).then((res) => {
        if (!res.ok) throw new Error('令牌请求失败: HTTP ' + res.status)
        return res.json()
      }).then((payload) => {
        if (!payload || typeof payload.token !== 'string' || !payload.token) throw new Error('令牌响应格式异常')
        tokenState.value = payload.token
        return payload.token
      }).finally(() => { tokenState.inflight = null })
      return tokenState.inflight
    }
    function resetToken() { tokenState.value = null }

    async function enhanceStreamRpc(payload, externalSignal, onEvent) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
      const timeoutId = setTimeout(() => { if (controller) controller.abort() }, 120000)
      var signal = controller ? controller.signal : undefined
      if (externalSignal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function' && signal) {
        signal = AbortSignal.any([signal, externalSignal])
      }
      try {
        const token = await fetchToken()
        const res = await fetch('/prompt-enhance/api/enhance-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Prompt-Enhance-Token': token },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
          signal,
        })
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            resetToken()
            throw new Error('鉴权失败（HTTP ' + res.status + '），请刷新页面重试')
          }
          let code = ''
          try { code = (await res.json()).code || '' } catch { /* ignore */ }
          throw new Error('优化服务返回 HTTP ' + res.status + (code ? ' [' + code + ']' : ''))
        }
        if (res.body && typeof res.body.getReader === 'function') {
          let doneEvent = null
          let errorEvent = null
          await parseNdjsonStream(res.body, (evt) => {
            if (evt.type === 'done') doneEvent = evt
            else if (evt.type === 'error') errorEvent = evt
            onEvent(evt)
          })
          if (errorEvent) throw new Error(errorEvent.error || errorEvent.code || '优化失败')
          return doneEvent
        }
        const json = await res.json()
        onEvent(Object.assign({ type: 'done' }, json))
        return json
      } finally {
        clearTimeout(timeoutId)
      }
    }

    // ==================== 全局共享状态店（跨 Button ⇄ Dock ⇄ Settings） ====================
    const autoCloseTimers = new Map()
    function clearAutoCloseTimer(sessionId) {
      const key = sessionId || '__default__'
      const tid = autoCloseTimers.get(key)
      if (tid !== undefined) {
        clearTimeout(tid)
        autoCloseTimers.delete(key)
      }
    }

    const emptySessionState = () => ({
      status: 'idle', // 'idle' | 'streaming' | 'ready' | 'error'
      activeLens: null,
      intent: null,
      error: '',
      errorDraft: '',
      slots: [],
      slotsDismissed: false,
      currentText: '',
      cmdPrefix: '',
      claimed: false,
      structuredRefs: null,
      frames: [],
      activeFrameId: null,
      pingPongView: 'optimized', // 'optimized' (显示 ↩ 还原) | 'original' (显示 ↪ 恢复)
      restorableFrame: null,
      diffOpen: false,
      lockedLens: null,
      controller: null,
    })

    let globalState = {
      defaultMode: 'auto',
      reasoningPolicy: 'low',
      customProvider: '',
      customModel: '',
      contextGrounding: true,
      lenses: DEFAULT_LENSES_FALLBACK,
      sessions: {},
    }
    const listeners = new Set()
    const store = {
      getSnapshot: () => globalState,
      subscribe: (cb) => { listeners.add(cb); return () => { listeners.delete(cb) } },
      emit() {
        for (const cb of [...listeners]) { try { cb() } catch { /* ignore */ } }
      },
      setGlobal(patch) {
        globalState = Object.assign({}, globalState, patch)
        this.emit()
      },
      getSession(sessionId) {
        const key = sessionId || '__default__'
        return globalState.sessions[key] || emptySessionState()
      },
      updateSession(sessionId, patch) {
        const key = sessionId || '__default__'
        const prev = globalState.sessions[key] || emptySessionState()
        const next = Object.assign({}, prev, typeof patch === 'function' ? patch(prev) : patch)
        globalState = Object.assign({}, globalState, {
          sessions: Object.assign({}, globalState.sessions, { [key]: next }),
        })
        this.emit()
        return next
      },
      resetSession(sessionId) {
        const key = sessionId || '__default__'
        clearAutoCloseTimer(key)
        const prev = globalState.sessions[key]
        if (prev && prev.controller) {
          try { prev.controller.abort() } catch { /* ignore */ }
        }
        const next = Object.assign(emptySessionState(), {
          lockedLens: prev ? prev.lockedLens : null,
        })
        globalState = Object.assign({}, globalState, {
          sessions: Object.assign({}, globalState.sessions, { [key]: next }),
        })
        this.emit()
      },
    }

    function lensLabel(lensId) {
      const id = normalizeLensIdClient(lensId)
      const hit = globalState.lenses.find((l) => l.id === id)
      return hit ? pickLocale(hit.name) : id
    }

    // 统一启动一次优化（直接流式完成后一次性无感回填输入框）
    async function runCompile({ sessionId, draft, textPart, cmdPrefix, claimed, refs, actions, overrideLens, baseFrameText }) {
      clearAutoCloseTimer(sessionId)
      const prev = store.getSession(sessionId)
      if (prev.controller) {
        try { prev.controller.abort() } catch { /* ignore */ }
      }
      const sourceText = typeof baseFrameText === 'string' && baseFrameText.length > 0 ? baseFrameText : textPart
      if (!sourceText || !sourceText.trim()) return

      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
      const chosenLens = overrideLens || prev.lockedLens || globalState.defaultMode || 'auto'

      // 原始草稿永远钉在 frames[0]
      let frames = Array.isArray(prev.frames) ? prev.frames.slice() : []
      if (frames.length === 0) {
        frames = [{
          id: 'v0',
          label: '原始草稿',
          textPart: sourceText,
          cmdPrefix,
          claimed,
          structuredRefs: refs && refs.length > 0 ? refs : null,
        }]
      }

      store.updateSession(sessionId, {
        status: 'streaming',
        activeLens: chosenLens === 'auto' ? null : chosenLens,
        error: '',
        errorDraft: '',
        slots: [],
        slotsDismissed: false,
        cmdPrefix,
        claimed,
        structuredRefs: refs && refs.length > 0 ? refs : null,
        frames,
        activeFrameId: prev.activeFrameId || 'v0',
        diffOpen: false,
        controller: ctl,
      })

      const body = { text: sourceText, lens: chosenLens }
      if (sessionId) body.sessionId = sessionId

      try {
        const done = await enhanceStreamRpc(body, ctl ? ctl.signal : undefined, (evt) => {
          if (ctl && ctl.signal.aborted) return
          if (evt.type === 'meta') {
            store.updateSession(sessionId, {
              activeLens: evt.lens || chosenLens,
              intent: evt.intent || 'fill',
            })
          }
        })

        if (ctl && ctl.signal.aborted) return
        if (!done || done.ok !== true || typeof done.enhanced !== 'string' || !done.enhanced.trim()) {
          throw new Error((done && done.error) || '未返回有效优化结果')
        }
        const enhanced = done.enhanced
        if (refs && refs.length > 0 && locateTokens(refs.map((r) => r.text), enhanced) === null) {
          throw new Error('优化结果未能保留 @ 引用，已保护原稿')
        }

        const resolvedLens = done.lens || (chosenLens === 'auto' ? 'general' : chosenLens)
        const slots = Array.isArray(done.slots) && done.slots.length > 0
          ? done.slots.map((s) => Object.assign({}, s, { currentText: s.raw, chosen: null }))
          : parseSlotsClient(enhanced)

        const cur = store.getSession(sessionId)
        const frameId = 'v' + Date.now()
        const newFrame = {
          id: frameId,
          label: lensLabel(resolvedLens),
          textPart: enhanced,
          cmdPrefix,
          claimed,
          structuredRefs: refs && refs.length > 0 ? refs : null,
          lens: resolvedLens,
        }
        const nextFrames = pushVersionFrame(cur.frames, newFrame)

        writeDraftPreservingRefs(actions, enhanced, { cmdPrefix, claimed, structuredRefs: refs, draftNow: draft, textPartNow: textPart })
        store.updateSession(sessionId, {
          status: 'ready',
          currentText: enhanced,
          activeLens: resolvedLens,
          intent: done.intent || cur.intent,
          error: '',
          errorDraft: '',
          slots,
          slotsDismissed: false,
          frames: nextFrames,
          activeFrameId: frameId,
          pingPongView: 'optimized',
          restorableFrame: newFrame,
          controller: null,
        })
      } catch (err) {
        const isAbort = err && (err.name === 'AbortError' || String(err).includes('aborted') || String(err).includes('取消'))
        if (ctl && ctl.signal.aborted && isAbort) {
          store.updateSession(sessionId, (s) => ({
            status: s.frames.length > 1 ? 'ready' : 'idle',
            controller: null,
          }))
          return
        }
        store.updateSession(sessionId, {
          status: 'error',
          error: isAbort ? '优化超时，请重试' : (err instanceof Error ? err.message : String(err)),
          errorDraft: draft,
          controller: null,
        })
      }
    }

    /** 单键无损乒乓切换：↩ 还原 ⇄ ↪ 恢复（手改内容自动保护，双向零丢失）。 */
    function togglePingPong(sessionId, comp) {
      const sSnap = store.getSession(sessionId)
      if (!Array.isArray(sSnap.frames) || sSnap.frames.length < 2) return null
      const original = sSnap.frames[0]
      if (sSnap.pingPongView !== 'original') {
        const res = switchVersionFrame(sSnap.frames, comp.textPart, original.id, {
          cmdPrefix: comp.cmdPrefix,
          claimed: comp.claimed,
          structuredRefs: comp.refs || sSnap.structuredRefs,
        })
        const restorableFrame = {
          id: 'restore-' + Date.now(),
          label: '优化稿',
          textPart: comp.textPart,
          cmdPrefix: comp.cmdPrefix || '',
          claimed: !!comp.claimed,
          structuredRefs: comp.refs || sSnap.structuredRefs,
        }
        writeDraftPreservingRefs(comp.actions, original.textPart, {
          cmdPrefix: original.cmdPrefix || comp.cmdPrefix,
          claimed: !!original.claimed,
          structuredRefs: original.structuredRefs || comp.refs,
          draftNow: comp.draft,
          textPartNow: comp.textPart,
        })
        return store.updateSession(sessionId, {
          status: 'ready',
          pingPongView: 'original',
          frames: res.frames,
          activeFrameId: original.id,
          restorableFrame,
          currentText: original.textPart,
          slots: parseSlotsClient(original.textPart),
          slotsDismissed: true,
        })
      }
      const target = sSnap.restorableFrame || sSnap.frames[sSnap.frames.length - 1]
      if (!target) return null
      writeDraftPreservingRefs(comp.actions, target.textPart, {
        cmdPrefix: target.cmdPrefix || comp.cmdPrefix,
        claimed: !!target.claimed,
        structuredRefs: target.structuredRefs || comp.refs,
        draftNow: comp.draft,
        textPartNow: comp.textPart,
      })
      return store.updateSession(sessionId, {
        status: 'ready',
        pingPongView: 'optimized',
        activeFrameId: target.id,
        currentText: target.textPart,
        slots: parseSlotsClient(target.textPart),
      })
    }

    /** 0ms 原地替换待选参数并同步重算 @引用 偏移；全部选完后延迟 350ms 自动无感收起。 */
    function pickSlotChoice(sessionId, comp, slotId, chosenValue) {
      clearAutoCloseTimer(sessionId)
      const sSnap = store.getSession(sessionId)
      const baseRefs = comp.refs || sSnap.structuredRefs
      const res = applySlotChoice(comp.textPart, sSnap.slots, slotId, chosenValue, baseRefs)
      if (!res.ok) return { ok: false, reason: res.reason }

      writeDraftPreservingRefs(comp.actions, res.text, {
        cmdPrefix: sSnap.cmdPrefix || comp.cmdPrefix,
        claimed: sSnap.claimed || comp.claimed,
        structuredRefs: baseRefs,
        draftNow: comp.draft,
        textPartNow: comp.textPart,
      })
      const nextRestorable = sSnap.restorableFrame
        ? Object.assign({}, sSnap.restorableFrame, { textPart: res.text, structuredRefs: res.refs })
        : {
            id: 'restore-' + Date.now(),
            label: '优化稿',
            textPart: res.text,
            cmdPrefix: sSnap.cmdPrefix || comp.cmdPrefix,
            claimed: !!(sSnap.claimed || comp.claimed),
            structuredRefs: res.refs,
          }
      const nextState = store.updateSession(sessionId, {
        currentText: res.text,
        slots: res.slots,
        structuredRefs: res.refs,
        restorableFrame: nextRestorable,
      })

      if (res.slots.length > 0 && res.slots.every((s) => s.chosen !== null) && !nextState.diffOpen) {
        const key = sessionId || '__default__'
        const tid = setTimeout(() => {
          autoCloseTimers.delete(key)
          const cur = store.getSession(sessionId)
          if (cur.slots.length > 0 && cur.slots.every((s) => s.chosen !== null) && !cur.diffOpen) {
            store.updateSession(sessionId, { slotsDismissed: true })
          }
        }, SLOT_AUTOCLOSE_MS)
        if (tid && typeof tid.unref === 'function') tid.unref()
        autoCloseTimers.set(key, tid)
      }
      return { ok: true, result: res }
    }

    function readComposer(props) {
      const hooked = typeof props.useInput === 'function' ? props.useInput((s) => s) : undefined
      const inputState = hooked && typeof hooked === 'object' ? hooked : (props.input || null)
      const draft = inputState && typeof inputState.draft === 'string' ? inputState.draft : ''
      const phase = inputState && typeof inputState.phase === 'string' ? inputState.phase : 'plain'
      const claim = inputState && inputState.claim && typeof inputState.claim.token === 'string' ? inputState.claim : null
      const claimed = phase === 'claimed' && claim !== null
      let cmdPrefix = ''
      let cmdBroken = false
      if (claimed) {
        if (draft.startsWith(claim.token)) cmdPrefix = claim.token
        else cmdBroken = true
      }
      const textPart = claimed && !cmdBroken ? draft.slice(cmdPrefix.length) : draft
      const occurrences = inputState && Array.isArray(inputState.occurrences) ? inputState.occurrences : []
      const refsBuild = buildRefs(draft, textPart, cmdPrefix.length, occurrences)
      const refs = refsBuild.ok ? refsBuild.refs : null
      const hasQuotes = inputState && Array.isArray(inputState.quotes) && inputState.quotes.length > 0
      const refGuardBlocked = (occurrences.length > 0 && refs === null) || hasQuotes
      const sessionId = typeof props.pweSessionId === 'string' && props.pweSessionId.length > 0
        ? props.pweSessionId
        : (typeof props.sessionId === 'string' ? props.sessionId : undefined)
      return { inputState, draft, phase, claimed, cmdPrefix, cmdBroken, textPart, refs, refGuardBlocked, sessionId, actions: props.inputActions }
    }

    // ==================== 槽位 1：conversation.input.right ====================
    function EnhanceButton(props) {
      const comp = readComposer(props)
      const gSnap = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
      const sSnap = store.getSession(comp.sessionId)
      const [menuOpen, setMenuOpen] = React.useState(false)
      const wrapRef = React.useRef(null)

      const busy = sSnap.status === 'streaming'
      const hasOptimized = !busy && Array.isArray(sSnap.frames) && sSnap.frames.length > 1
      const effectiveLens = sSnap.lockedLens || gSnap.defaultMode || 'auto'
      const disabled = !busy && (
        comp.draft.trim().length === 0
        || (comp.phase !== 'plain' && comp.phase !== 'claimed')
        || comp.cmdBroken
        || comp.refGuardBlocked
        || (comp.claimed && comp.textPart.trim().length === 0)
      )

      // 发送清空草稿 → 自动重置隐藏
      React.useEffect(() => {
        if (comp.draft === '' && !busy && (sSnap.status !== 'idle' || sSnap.frames.length > 0)) {
          store.resetSession(comp.sessionId)
        }
      }, [comp.draft, busy, sSnap.status, sSnap.frames.length, comp.sessionId])

      // 报错后用户编辑草稿 → 自动收起错误提示
      React.useEffect(() => {
        if (sSnap.status === 'error' && comp.draft !== sSnap.errorDraft) {
          store.updateSession(comp.sessionId, (s) => ({
            status: s.frames.length > 1 ? 'ready' : 'idle',
            error: '',
            errorDraft: '',
          }))
        }
      }, [comp.draft, sSnap.status, sSnap.errorDraft, comp.sessionId])

      // 外部点击关闭右键微菜单
      React.useEffect(() => {
        if (!menuOpen || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return
        const onDocMouseDown = (e) => {
          const el = wrapRef.current
          if (el && e && e.target && typeof el.contains === 'function' && el.contains(e.target)) return
          setMenuOpen(false)
        }
        document.addEventListener('mousedown', onDocMouseDown)
        return () => {
          if (typeof document.removeEventListener === 'function') {
            document.removeEventListener('mousedown', onDocMouseDown)
          }
        }
      }, [menuOpen])

      // 全局快捷键：Cmd/Ctrl+Shift+E 触发优化；Esc 取消或关闭微菜单
      const latestRef = React.useRef({ comp, busy, disabled, sSnap })
      latestRef.current = { comp, busy, disabled, sSnap }
      React.useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
        const onKeyDown = (e) => {
          if (!e || e.isComposing) return
          const cur = latestRef.current
          if ((e.metaKey || e.ctrlKey) && e.shiftKey && String(e.key).toLowerCase() === 'e') {
            if (cur.busy) {
              if (cur.sSnap.controller) { try { cur.sSnap.controller.abort() } catch { /* ignore */ } }
              e.preventDefault()
              return
            }
            if (!cur.disabled) {
              e.preventDefault()
              runCompile(cur.comp)
            }
          } else if (e.key === 'Escape' && cur.busy && cur.sSnap.controller) {
            e.preventDefault()
            try { cur.sSnap.controller.abort() } catch { /* ignore */ }
          } else if (e.key === 'Escape' && menuOpen) {
            setMenuOpen(false)
          }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [menuOpen])

      const onWandClick = () => {
        if (busy) {
          if (sSnap.controller) { try { sSnap.controller.abort() } catch { /* ignore */ } }
          return
        }
        if (disabled) return
        setMenuOpen(false)
        runCompile(comp)
      }

      const tooltip = busy
        ? '正在优化… (点击或按 Esc 取消)'
        : sSnap.error
          ? sSnap.error + '（点击重试）'
          : comp.cmdBroken
            ? '当前命令形态暂不支持优化'
            : comp.refGuardBlocked
              ? '当前草稿引用块暂不支持优化'
              : '优化提示词 (⌘⇧E)'

      const v0 = sSnap.frames && sSnap.frames.length > 0 ? sSnap.frames[0] : null
      const selectedStyleId = sSnap.lockedLens ? normalizeLensIdClient(sSnap.lockedLens) : 'auto'

      const onSelectStyle = (styleId) => {
        const nextLocked = styleId === 'auto' ? null : styleId
        store.updateSession(comp.sessionId, { lockedLens: nextLocked })
        setMenuOpen(false)
        if (comp.textPart.trim().length > 0 && !comp.cmdBroken && !comp.refGuardBlocked) {
          runCompile(Object.assign({}, comp, {
            overrideLens: styleId,
            baseFrameText: v0 ? v0.textPart : comp.textPart,
            refs: (v0 && v0.structuredRefs) || comp.refs,
          }))
        }
      }

      const menu = menuOpen
        ? React.createElement('div', { className: 'pwe-menu', role: 'menu' },
            hasOptimized
              ? React.createElement(React.Fragment, {},
                  React.createElement('button', {
                    type: 'button',
                    className: 'pwe-menu-item',
                    onClick: () => {
                      store.updateSession(comp.sessionId, { diffOpen: !sSnap.diffOpen })
                      setMenuOpen(false)
                    },
                  }, sSnap.diffOpen ? '⇄ 收起修改对比' : '⇄ 查看修改对比'),
                  React.createElement('button', {
                    type: 'button',
                    className: 'pwe-menu-item',
                    onClick: () => {
                      setMenuOpen(false)
                      runCompile(Object.assign({}, comp, {
                        baseFrameText: v0 ? v0.textPart : comp.textPart,
                        refs: (v0 && v0.structuredRefs) || comp.refs,
                      }))
                    },
                  }, '↻ 重新优化'),
                  React.createElement('div', { className: 'pwe-menu-sep' }),
                )
              : null,
            React.createElement('div', { className: 'pwe-menu-title' }, '当前对话优化风格'),
            gSnap.lenses.map((l) => {
              const isSelected = selectedStyleId === l.id
              const labelText = l.id === 'auto' && !sSnap.lockedLens
                ? '自动识别（默认）'
                : pickLocale(l.name)
              return React.createElement('button', {
                key: l.id,
                type: 'button',
                role: 'menuitemradio',
                'aria-checked': isSelected,
                className: 'pwe-menu-item' + (isSelected ? ' pwe-active' : ''),
                onClick: () => onSelectStyle(l.id),
              },
                React.createElement('span', {}, labelText),
                isSelected ? React.createElement('span', { className: 'pwe-menu-check', 'aria-hidden': 'true' }, '✓') : null,
              )
            }),
          )
        : null

      return React.createElement('span', { className: 'pwe-wrap', ref: wrapRef },
        busy
          ? React.createElement('button', {
              type: 'button',
              className: 'pwe-inline-status',
              onClick: onWandClick,
              title: '点击或按 Esc 取消',
            }, '优化中…')
          : hasOptimized
            ? React.createElement('button', {
                type: 'button',
                className: 'pwe-revert-pill',
                onClick: () => togglePingPong(comp.sessionId, comp),
              }, sSnap.pingPongView === 'original' ? '↪ 恢复' : '↩ 还原')
            : null,
        React.createElement('button', {
          type: 'button',
          className: 'pwe-btn' + (busy ? ' pwe-busy' : '') + (sSnap.status === 'error' ? ' pwe-error' : ''),
          'aria-label': '优化提示词',
          'data-tooltip': tooltip,
          disabled,
          onClick: onWandClick,
          onContextMenu: (e) => { e.preventDefault(); setMenuOpen((v) => !v) },
        },
          React.createElement(LensIcon, { lensId: sSnap.activeLens || effectiveLens }),
        ),
        menu,
      )
    }

    // ==================== 槽位 2：conversation.input.dock（order: 99 按需内嵌抽屉） ====================
    function IntentDock(props) {
      const comp = readComposer(props)
      const sSnap = store.getSession(comp.sessionId)
      const [customOpenId, setCustomOpenId] = React.useState(null)
      const [customVal, setCustomVal] = React.useState('')

      const showSlots = sSnap.status === 'ready' && sSnap.slots.length > 0 && !sSnap.slotsDismissed
      const showDiff = sSnap.status === 'ready' && sSnap.diffOpen === true && sSnap.frames.length > 0
      const showError = sSnap.status === 'error' && Boolean(sSnap.error)

      // 平时、优化中、无待选参数且未打开对比时严格返回 null（0px）
      if (!showSlots && !showDiff && !showError) return null

      // 报错态：单行极简提示 + 重试 + ×
      if (showError) {
        return React.createElement('div', { className: 'pwe-dock-outer' },
          React.createElement('div', { className: 'pwe-dock-panel', role: 'alert' },
            React.createElement('div', { className: 'pwe-dock-head' },
              React.createElement('span', { className: 'pwe-dock-error' }, sSnap.error),
              React.createElement('span', { className: 'pwe-dock-spacer' }),
              React.createElement('button', {
                type: 'button',
                className: 'pwe-dock-btn pwe-primary',
                onClick: () => runCompile(comp),
              }, '重试'),
              React.createElement('button', {
                type: 'button',
                className: 'pwe-dock-close',
                'aria-label': '关闭提示',
                onClick: () => store.updateSession(comp.sessionId, (s) => ({
                  status: s.frames.length > 1 ? 'ready' : 'idle',
                  error: '',
                  errorDraft: '',
                })),
              }, '×'),
            ),
          ),
        )
      }

      const v0 = sSnap.frames[0] || { textPart: comp.textPart }
      const onPickSlot = (slotId, value) => {
        const out = pickSlotChoice(comp.sessionId, comp, slotId, value)
        if (out && out.ok) {
          setCustomOpenId(null)
          setCustomVal('')
        }
      }

      const slotsUi = showSlots
        ? React.createElement('div', { className: 'pwe-slots' },
            sSnap.slots.map((slot) => React.createElement('div', { key: slot.id, className: 'pwe-slot-row' },
              React.createElement('span', { className: 'pwe-slot-label' }, slot.element),
              slot.candidates.map((cand) => React.createElement('button', {
                key: cand,
                type: 'button',
                className: 'pwe-pill' + (slot.chosen === cand ? ' pwe-selected' : ''),
                onClick: () => onPickSlot(slot.id, cand),
              }, cand)),
              customOpenId === slot.id
                ? React.createElement('input', {
                    type: 'text',
                    className: 'pwe-slot-custom',
                    placeholder: '输入自定义值…',
                    value: customVal,
                    autoFocus: true,
                    onChange: (e) => setCustomVal(e.target.value),
                    onKeyDown: (e) => {
                      if (e.key === 'Enter' && customVal.trim()) { e.preventDefault(); onPickSlot(slot.id, customVal.trim()) }
                      else if (e.key === 'Escape') { setCustomOpenId(null); setCustomVal('') }
                    },
                  })
                : React.createElement('button', {
                    type: 'button',
                    className: 'pwe-pill',
                    onClick: () => { setCustomOpenId(slot.id); setCustomVal(slot.chosen || '') },
                  }, '自定义…'),
            )),
          )
        : null

      const diffSegments = showDiff ? computeInlineDiff(v0.textPart, comp.textPart) : null
      const diffUi = diffSegments
        ? React.createElement('div', { className: 'pwe-diff' },
            diffSegments.map((seg, i) => seg.type === 'del'
              ? React.createElement('span', { key: i, className: 'pwe-diff-del' }, seg.text)
              : seg.type === 'add'
                ? React.createElement('span', { key: i, className: 'pwe-diff-add' }, seg.text)
                : React.createElement('span', { key: i }, seg.text)),
          )
        : null

      return React.createElement('div', { className: 'pwe-dock-outer' },
        React.createElement('div', { className: 'pwe-dock-panel' },
          React.createElement('div', { className: 'pwe-dock-head' },
            React.createElement('span', { className: 'pwe-dock-hint' }, showSlots ? '可点选补充细节' : '修改对比'),
            React.createElement('span', { className: 'pwe-dock-spacer' }),
            React.createElement('button', {
              type: 'button',
              className: 'pwe-dock-close',
              'aria-label': '关闭',
              onClick: () => {
                clearAutoCloseTimer(comp.sessionId)
                store.updateSession(comp.sessionId, { slotsDismissed: true, diffOpen: false })
              },
            }, '×'),
          ),
          slotsUi,
          diffUi,
        ),
      )
    }

    // ==================== 槽位 3：settings.section ====================
    function resolveSettingsScope(ctx) {
      try {
        const forms = ctx.get('configForms')
        if (forms && typeof forms.get === 'function') {
          const form = forms.get(SETTINGS_NS)
          if (form && typeof form.getSnapshot === 'function' && typeof form.set === 'function') return form
        }
      } catch { /* fallback */ }
      try {
        const legacy = ctx.get('settingsScope')
        if (legacy && typeof legacy.bind === 'function') {
          const bound = legacy.bind({ namespace: SETTINGS_NS })
          if (bound && typeof bound.getSnapshot === 'function' && typeof bound.set === 'function') return bound
        }
      } catch { /* unavailable */ }
      return undefined
    }

    function mountSettingsCard(ctx, slots) {
      if (resolveSettingsScope(ctx) === undefined) return false
      let mounted = false
      let disposed = false
      let scope = undefined
      let unsubScope = undefined
      let panelSnap = {
        status: 'loading',
        options: [],
        providers: [],
        mode: 'auto',
        reasoningPolicy: 'low',
        customProvider: '',
        customModel: '',
        contextGrounding: true,
        writable: true,
        saving: false,
        error: '',
      }
      const pListeners = new Set()
      const publish = (patch) => {
        panelSnap = Object.assign({}, panelSnap, patch)
        for (const cb of [...pListeners]) { try { cb() } catch { /* ignore */ } }
      }
      const pStore = {
        getSnapshot: () => panelSnap,
        subscribe: (cb) => { pListeners.add(cb); return () => { pListeners.delete(cb) } },
      }

      const tryMount = () => {
        if (mounted || disposed) return
        const bound = resolveSettingsScope(ctx)
        if (!bound) return
        scope = bound

        const refresh = () => {
          const s = scope.getSnapshot()
          const v = s && s.value && typeof s.value === 'object' ? s.value : {}
          const modeNow = normalizeLensIdClient(v.mode || 'auto')
          const reasoningPolicy = v.reasoningPolicy === 'off' || v.reasoningPolicy === 'inherit' ? v.reasoningPolicy : 'low'
          const customProvider = typeof v.customProvider === 'string' ? v.customProvider : ''
          const customModel = typeof v.customModel === 'string' ? v.customModel : ''
          const contextGrounding = v.contextGrounding !== false
          publish({
            status: s && s.status === 'ready' ? 'ready' : (s && s.status === 'unavailable' ? 'unavailable' : panelSnap.status),
            mode: modeNow,
            reasoningPolicy,
            customProvider,
            customModel,
            contextGrounding,
            writable: !(s && s.writable === false),
          })
          store.setGlobal({ defaultMode: modeNow, reasoningPolicy, customProvider, customModel, contextGrounding })
        }
        try { unsubScope = scope.subscribe(refresh) } catch { /* ignore */ }
        refresh()

        let catalogTimer = undefined
        const loadCatalog = (attempt = 0) => {
          if (disposed || typeof fetch !== 'function') return
          if (catalogTimer !== undefined) { clearTimeout(catalogTimer); catalogTimer = undefined }
          fetchToken()
            .then((token) => Promise.all([
              fetch('/prompt-enhance/api/modes', { headers: { Accept: 'application/json', 'X-Prompt-Enhance-Token': token }, credentials: 'same-origin' })
                .then((r) => {
                  if (!r.ok) {
                    const err = new Error('HTTP ' + r.status)
                    err.status = r.status
                    throw err
                  }
                  return r.json()
                }),
              fetch('/prompt-enhance/api/models', { headers: { Accept: 'application/json', 'X-Prompt-Enhance-Token': token }, credentials: 'same-origin' })
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null),
            ]))
            .then(([modesData, modelsData]) => {
              if (disposed) return
              const modes = modesData && Array.isArray(modesData.modes) ? modesData.modes : DEFAULT_LENSES_FALLBACK
              const providers = modelsData && Array.isArray(modelsData.providers) ? modelsData.providers : []
              publish({ options: modes, providers, error: '' })
              store.setGlobal({ lenses: modes })
            })
            .catch((err) => {
              if (disposed) return
              const detail = err instanceof Error ? err.message : String(err)
              const isAuthErr = (err && (err.status === 401 || err.status === 403)) || /HTTP\s+(401|403)\b/.test(detail)
              if (isAuthErr) resetToken()
              const isTransient503 = (err && err.status === 503) || /HTTP\s+503\b/.test(detail)
              if (isTransient503 && attempt < 2) {
                catalogTimer = setTimeout(() => { catalogTimer = undefined; loadCatalog(attempt + 1) }, (attempt + 1) * 1200)
                return
              }
              publish({
                options: DEFAULT_LENSES_FALLBACK,
                error: detail ? `优化风格加载失败（${detail}），已使用内置列表` : '优化风格加载失败，已使用内置列表',
              })
            })
        }
        loadCatalog(0)
        ctx.effect(() => () => { if (catalogTimer !== undefined) { clearTimeout(catalogTimer); catalogTimer = undefined } })

        const setField = (key, val) => {
          if (!scope) return
          publish({ saving: true, error: '' })
          Promise.resolve(scope.set(key, val)).then(
            () => publish({ saving: false }),
            () => publish({ saving: false, error: '保存失败，请重试' }),
          )
        }

        function PweSettingsSection() {
          const st = React.useSyncExternalStore(pStore.subscribe, pStore.getSnapshot)
          React.useEffect(() => { loadCatalog(0) }, [])
          const disabled = st.saving || !st.writable
          const options = st.options.length > 0 ? st.options : DEFAULT_LENSES_FALLBACK
          const modelChoice = st.customProvider && st.customModel ? `${st.customProvider}::${st.customModel}` : ''

          return React.createElement('div', { className: 'pwe-panel' },
            // 组 1：默认优化风格
            React.createElement('div', { className: 'pwe-panel-section' },
              React.createElement('div', { className: 'pwe-panel-head' },
                React.createElement('p', { className: 'pwe-panel-title' }, '默认优化风格'),
                React.createElement('p', { className: 'pwe-panel-sub' }, '根据输入内容自动匹配编程、视觉创作、深度调研或通用润色风格；也可在输入框右下角右键星星图标临时切换。'),
              ),
              React.createElement('div', { className: 'pwe-modes', role: 'radiogroup' },
                options.map((opt) => {
                  const isCurrent = st.mode === opt.id
                  const tags = Array.isArray(opt.tags) ? opt.tags : []
                  return React.createElement('label', {
                    key: opt.id,
                    className: 'pwe-mode-row' + (isCurrent ? ' pwe-mode-current' : '') + (disabled ? ' pwe-mode-disabled' : ''),
                  },
                    React.createElement('input', {
                      type: 'radio',
                      name: 'pwe-mode',
                      className: 'pwe-mode-radio',
                      checked: isCurrent,
                      disabled,
                      onChange: () => setField('mode', opt.id),
                    }),
                    React.createElement('span', { className: 'pwe-mode-dot' }),
                    React.createElement(LensIcon, { lensId: opt.id, size: 16, className: 'pwe-mode-icon' }),
                    React.createElement('span', { className: 'pwe-mode-main' },
                      React.createElement('span', { className: 'pwe-mode-name' }, pickLocale(opt.name)),
                      React.createElement('span', { className: 'pwe-mode-desc' }, pickLocale(opt.description)),
                    ),
                    React.createElement('span', { className: 'pwe-mode-tags' },
                      tags.map((t) => React.createElement('span', { key: pickLocale(t), className: 'pwe-mode-tag' }, pickLocale(t))),
                    ),
                    React.createElement('span', { className: 'pwe-mode-check', 'aria-hidden': 'true' }, '✓'),
                  )
                }),
              ),
            ),

            // 组 2：响应速度与模型
            React.createElement('div', { className: 'pwe-panel-section' },
              React.createElement('div', { className: 'pwe-panel-head' },
                React.createElement('p', { className: 'pwe-panel-title' }, '响应速度与模型'),
                React.createElement('p', { className: 'pwe-panel-sub' }, '调低思考深度可大幅缩短等待时间，推荐保持「极速」或「均衡」。'),
              ),
              React.createElement('div', { className: 'pwe-card' },
                React.createElement('div', { className: 'pwe-field-row' },
                  React.createElement('div', { className: 'pwe-field-label' },
                    React.createElement('span', { className: 'pwe-field-name' }, '思考深度'),
                    React.createElement('span', { className: 'pwe-field-hint' }, '调低思考深度可大幅缩短等待时间，推荐保持「极速」或「均衡」'),
                  ),
                  React.createElement('div', { className: 'pwe-seg', role: 'group' },
                    [['off', '极速（推荐）'], ['low', '均衡'], ['inherit', '深度思考']].map(([id, label]) =>
                      React.createElement('button', {
                        key: id,
                        type: 'button',
                        disabled,
                        className: 'pwe-seg-btn' + (st.reasoningPolicy === id ? ' pwe-active' : ''),
                        onClick: () => setField('reasoningPolicy', id),
                      }, label),
                    ),
                  ),
                ),
                React.createElement('div', { className: 'pwe-field-row' },
                  React.createElement('div', { className: 'pwe-field-label' },
                    React.createElement('span', { className: 'pwe-field-name' }, '优化模型'),
                    React.createElement('span', { className: 'pwe-field-hint' }, '默认跟随当前对话模型，也可指定更快的专用模型'),
                  ),
                  React.createElement('select', {
                    className: 'pwe-select',
                    disabled,
                    value: modelChoice,
                    onChange: (e) => {
                      const val = e.target.value
                      if (!val) {
                        setField('customProvider', '')
                        setField('customModel', '')
                      } else {
                        const [p, m] = val.split('::')
                        setField('customProvider', p || '')
                        setField('customModel', m || '')
                      }
                    },
                  },
                    React.createElement('option', { value: '' }, '跟随当前对话模型'),
                    modelChoice && st.providers.length > 0 && !st.providers.some((p) => (p.models || []).some((m) => `${p.id}::${m.id}` === modelChoice))
                      ? React.createElement('option', { value: modelChoice }, `已失效：${st.customProvider} · ${st.customModel}（自动跟随当前对话模型）`)
                      : null,
                    st.providers.flatMap((p) => (p.models || []).map((m) =>
                      React.createElement('option', { key: `${p.id}::${m.id}`, value: `${p.id}::${m.id}` }, `${p.name} · ${m.name}`),
                    )),
                  ),
                ),
              ),
            ),

            // 组 3：智能上下文
            React.createElement('div', { className: 'pwe-panel-section' },
              React.createElement('div', { className: 'pwe-panel-head' },
                React.createElement('p', { className: 'pwe-panel-title' }, '智能上下文'),
              ),
              React.createElement('div', { className: 'pwe-card' },
                React.createElement('div', { className: 'pwe-field-row' },
                  React.createElement('div', { className: 'pwe-field-label' },
                    React.createElement('span', { className: 'pwe-field-name' }, '结合当前项目背景'),
                    React.createElement('span', { className: 'pwe-field-hint' }, '自动参考当前工作区目录结构与近期对话上下文，减少不必要的追问'),
                  ),
                  React.createElement('button', {
                    type: 'button',
                    role: 'switch',
                    'aria-checked': st.contextGrounding,
                    disabled,
                    className: 'pwe-toggle' + (st.contextGrounding ? ' pwe-on' : ''),
                    onClick: () => setField('contextGrounding', !st.contextGrounding),
                  }),
                ),
              ),
            ),

            React.createElement('div', { className: 'pwe-statusbar' },
              st.saving
                ? React.createElement('b', {}, '正在保存…')
                : st.error
                  ? React.createElement(React.Fragment, {},
                      React.createElement('b', { className: 'pwe-status-error' }, st.error),
                      React.createElement('button', {
                        type: 'button',
                        className: 'pwe-dock-btn',
                        onClick: () => loadCatalog(0),
                      }, '重试'),
                    )
                  : React.createElement(React.Fragment, {},
                      React.createElement('span', {}, '当前默认风格:'),
                      React.createElement('b', {}, lensLabel(st.mode)),
                      React.createElement('span', { className: 'pwe-status-ok', 'aria-hidden': 'true' }, '✓'),
                    ),
            ),
          )
        }

        try {
          slots.inject('settings.section', () => slots.register(
            { name: 'settings.section', id: 'prompt-enhance', order: 19, label: '提示词增强' },
            () => React.createElement(PweSettingsSection),
          ))
          mounted = true
        } catch {
          mounted = false
        }
      }

      tryMount()
      if (!mounted) {
        const schedule = typeof ctx.setTimeout === 'function' ? (fn, ms) => ctx.setTimeout(fn, ms) : (fn, ms) => setTimeout(fn, ms)
        ;[300, 1000, 2500, 5000].forEach((delay) => {
          try { schedule(() => { if (!mounted && !disposed) tryMount() }, delay) } catch { /* ignore */ }
        })
        try {
          if (typeof ctx.inject === 'function') {
            ctx.inject(['slots'], () => { if (!mounted && !disposed) tryMount() })
          }
        } catch { /* ignore */ }
      }
      ctx.effect(() => () => {
        disposed = true
        if (typeof unsubScope === 'function') { try { unsubScope() } catch { /* ignore */ } }
      })
      return true
    }

    // ==================== 设置导航图标（16x16 自愈粒子星） ====================
    function mountSettingsNavIcon(ctx) {
      if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return false
      const SETTINGS_LABEL = '提示词增强'
      let timer = undefined
      let bodyObserver = undefined
      let panelObserver = undefined
      let closePoll = undefined

      function buildNavSvg() {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        svg.setAttribute('viewBox', '0 0 1024 1024')
        svg.setAttribute('class', 'pwe-nav-star')
        svg.setAttribute('aria-hidden', 'true')
        svg.setAttribute('width', '16')
        svg.setAttribute('height', '16')
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.setAttribute('d', GENSTAR_PATH)
        path.setAttribute('fill-rule', 'evenodd')
        path.setAttribute('fill', 'currentColor')
        svg.appendChild(path)
        return svg
      }

      function swapOnce() {
        const panel = document.querySelector('div[role="dialog"]')
        if (panel === null) return
        const buttons = panel.querySelectorAll('nav button')
        for (const btn of buttons) {
          const spans = btn.querySelectorAll('span')
          let labelHit = false
          for (const sp of spans) {
            if (sp.textContent === SETTINGS_LABEL) { labelHit = true; break }
          }
          if (!labelHit) continue
          const first = btn.firstElementChild
          if (first !== null && typeof first.classList === 'object' && first.classList.contains('pwe-nav-star')
            && first.getAttribute('width') === '16' && first.getAttribute('height') === '16') continue
          if (first !== null && typeof first.tagName === 'string' && first.tagName.toLowerCase() === 'svg') {
            first.replaceWith(buildNavSvg())
          }
        }
      }

      const schedule = () => {
        if (timer !== undefined) return
        timer = setTimeout(() => {
          timer = undefined
          try { swapOnce() } catch { /* ignore */ }
        }, 120)
      }

      const stopPanelWatch = () => {
        if (panelObserver !== undefined) { try { panelObserver.disconnect() } catch { /* ignore */ } }
        panelObserver = undefined
        if (closePoll !== undefined) { clearInterval(closePoll); closePoll = undefined }
      }
      const startPanelWatch = (panel) => {
        if (panelObserver !== undefined) return
        try {
          panelObserver = new MutationObserver(schedule)
          panelObserver.observe(panel, { childList: true, subtree: true })
        } catch { panelObserver = undefined }
        closePoll = setInterval(() => {
          if (document.querySelector('div[role="dialog"]') === null) stopPanelWatch()
        }, 500)
        schedule()
      }
      const onBodyMutation = () => {
        const panel = document.querySelector('div[role="dialog"]')
        if (panel === null) { stopPanelWatch(); return }
        startPanelWatch(panel)
      }
      try {
        bodyObserver = new MutationObserver(onBodyMutation)
        bodyObserver.observe(document.body, { childList: true })
        onBodyMutation()
      } catch {
        return false
      }
      ctx.effect(() => () => {
        if (timer !== undefined) clearTimeout(timer)
        stopPanelWatch()
        if (bodyObserver !== undefined) { try { bodyObserver.disconnect() } catch { /* ignore */ } }
      })
      return true
    }

    function apply(ctx) {
      const slots = ctx.get('slots')
      if (slots === undefined) return
      const styleEl = document.createElement('style')
      styleEl.textContent = CSS
      document.head.appendChild(styleEl)
      ctx.effect(() => () => { if (styleEl.parentNode !== null) styleEl.parentNode.removeChild(styleEl) })

      slots.inject('conversation.input.dock', () => slots.register(
        { name: 'conversation.input.dock', id: 'prompt-enhance-dock', order: 99, label: '优化提示词' },
        (props) => React.createElement(IntentDock, props),
      ))

      slots.inject('conversation.input.right', () => slots.register(
        { name: 'conversation.input.right', id: 'prompt-enhance', order: 0, label: '优化提示词' },
        (props) => React.createElement(EnhanceButton, props),
      ))

      try { mountSettingsCard(ctx, slots) } catch (err) {
        console.error('dsh-prompt-enhance: 设置栏目挂载失败:', err)
      }
      try { mountSettingsNavIcon(ctx) } catch (err) {
        console.error('dsh-prompt-enhance: 导航图标替换失败:', err)
      }
    }

    exports.apply = apply
    exports.__test__ = {
      parseSlotsClient,
      applySlotChoice,
      pushVersionFrame,
      switchVersionFrame,
      computeInlineDiff,
      parseNdjsonStream,
      normalizeLensIdClient,
      store,
      IntentDock,
      EnhanceButton,
      LENS_ICONS,
      togglePingPong,
      pickSlotChoice,
      runCompile,
    }
    return module.exports
  },
})
