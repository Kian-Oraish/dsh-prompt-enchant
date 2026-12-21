<p align="center">
  <img src="assets/logo.svg" alt="dsh-prompt-enhance" width="88" height="88">
</p>

<h1 align="center">dsh-prompt-enhance · 提示词增强 (v1.2)</h1>

<p align="center">
  面向 <strong>DeepSeek Harness (DSH) 0.3.0+</strong> 的零构建原生提示词增强插件。<br>
  一键把口语化需求转化为清晰、精准、贴合上下文的可执行指令。
</p>

<p align="center">
  <a href="./README.md"><strong>简体中文</strong></a> · <a href="./README.en.md">English</a> · <a href="./CHANGELOG.md">更新日志</a>
</p>

---

## 视觉演示

<p align="center">
  <img src="assets/screenshots/demo-v12-flow.gif" alt="v1.2 核心流程演示" width="760">
  <br>
  <sub>核心体验：输入简短口语 → 原位显示「优化中…」且零顶栏打扰 → 回填专业提示词并浮现「↩ 还原」 → 点选补充细节胶囊后抽屉自动收起</sub>
</p>

| 设置面板 · 浅色主题 | 设置面板 · 深色主题 |
| :---: | :---: |
| <img src="assets/screenshots/v12-settings-light.png" alt="设置面板浅色主题" width="420"> | <img src="assets/screenshots/v12-settings-dark.png" alt="设置面板深色主题" width="420"> |
| 左侧粒子星导航图标，右侧完整呈现七种优化风格、思考深度与智能上下文开关 | 严格跟随 DSH 原生明暗主题令牌，浅深色视觉质感浑然一体 |

| 常态零顶栏 · 原位无损交互 | 右键原生毛玻璃微菜单 |
| :---: | :---: |
| <img src="assets/screenshots/v12-inplace-revert.png" alt="常态零顶栏与原位还原" width="420"> | <img src="assets/screenshots/v12-context-menu.png" alt="右键微菜单" width="420"> |
| 无待补充项时输入框上方保持 0px，保留 `@utils/date.ts` 引用芯片与「↩ 还原」胶囊 | 右键星星图标即可查看修改对比、重新优化或临时切换当前对话优化风格 |

| 按需内嵌薄抽屉 · 可点选补充细节 | 按需内嵌薄抽屉 · 查看修改对比 |
| :---: | :---: |
| <img src="assets/screenshots/v12-slot-drawer.png" alt="待选参数内嵌抽屉" width="420"> | <img src="assets/screenshots/v12-diff-drawer.png" alt="修改对比内嵌抽屉" width="420"> |
| 与输入框卡片同宽贴合（最多 2 项），点选 0ms 原地替换，选完 350ms 自动收起 | 按需展开红删绿增词块级对照，清晰呈现优化前后的结构差异 |

---

## 核心亮点

### 1. 零打扰原生交互
- **常态零顶栏**：平时输入框右下角只留 1 枚干净的 `28×28` 星星图标按钮，上方不常驻任何横幅工具栏。
- **原位反馈**：点击优化后原位出现柔和呼吸图标与 `优化中…`，流式完成后一次性平滑回填草稿框。
- **单键无损还原 / 恢复**：优化完成后星星紧左侧浮现原生胶囊 **`↩ 还原`**。即使你在优化稿上手动改过文字，点击 `↩ 还原` 切回最初原稿时，手改稿也会被静默保护；再点 **`↪ 恢复`** 即可无损找回，双向零丢失。
- **快捷键与右键微菜单**：`⌘⇧E`（Windows/Linux `Ctrl+Shift+E`）触发优化，`Esc` 取消请求；右键点击星星图标可打开原生毛玻璃微菜单，执行 `⇄ 查看修改对比`、`↻ 重新优化` 或临时切换当前对话风格。

### 2. 按需内嵌补充抽屉
- **严丝合缝贴合输入框**：基于 `conversation.input.dock`（`order: 99`）与 DSH 原生输入框宽度变量（`--dsh-composer-*`），仅在「存在待补充细节」「主动打开修改对比」或「优化报错」时轻柔展开，其余时刻严格返回 `null`。
- **追问严格封顶 `≤ 2` 项**：提示词准则与确定性代码兜底 `capSlots(text, 2)` 双重把关，常规细节直接采用行业最优默认值，避免无意义的多轮追问打断心流。
- **0ms 本地替换 + 自动收起**：点选候选胶囊（或填写 `自定义…`）直接在本地替换草稿文本并同步重算 `@引用` 芯片坐标；全部待选参数选完后延迟 `350ms` 自动收起抽屉，可直接回车发送。

### 3. 满血自动识别与六大内置风格
默认 **`自动识别 (auto)`** 采用零跳单次流式路由，**对所有内置风格无截断注入完整专业准则**（彻底告别摘要截断），根据输入自动匹配最合适的风格与格式策略：

| 风格 ID | 名称 | 格式策略 | 适用场景 |
| :--- | :--- | :--- | :--- |
| `auto` | **自动识别**（默认） | 自适应 | 自动识别意图并装载下方任意内置或自定义风格完整准则 |
| `coding` | **编程开发** | `technical-markdown` | 代码编写、问题排查、重构与脚本开发；保留反引号标识与简洁列表，篇幅与复杂度成正比 |
| `creative` | **视觉创作** | `structured-plain` | AI 绘画与视频生成（文生图 / 图生图 / 交互编辑 / 文生视频 / 图生视频 / 首尾帧），采用五步公式与纯净中文方括号块 |
| `motion` | **代码动画** | `technical-markdown` | SVG / Canvas 2D / WebGL2 (`GLSL 300 es`) / Three.js / Remotion 与交互视觉展台，兼顾逐拍分镜、缓动曲线与图形工程反引号 |
| `research` | **深度调研** | `technical-markdown` | 行业调研、竞品对比、数据分析与汇报报告，明确口径、对比维度与受众规格 |
| `agentic` | **任务规划** | `technical-markdown` | 高门槛触发：仅限 `/plan`、`/goal`、多智能体协作或大型跨阶段系统拆解 |
| `general` | **日常通用** | `structured-plain` | 轻度润色并按需补齐缺失细节，适用于日常提问、写作与沟通 |

- **向后兼容旧别名**：配置或接口传入 `generic` 自动映射为 `general`，`design` 自动映射为 `creative`。
- **自定义风格热扩展**：在 `~/.dsh/prompt-enhance/lenses/` 下放入带 YAML frontmatter 的 `.md` 文件即可扩展私人风格，打开设置页或调用 `GET /prompt-enhance/api/modes` 自动热加载（单份上限 `1500` 字安全预算）。

### 4. 智能项目背景与隐私安全
- **相关性技能匹配**：基于本地英文技术词（含版本号词干如 `webgl2 → webgl`）与中文二元词组打分，仅注入得分 `> 0` 的 **Top 4** 相关技能（总预算 `≤ 300` 字）；无关指令零技能注入、零噪音。
- **环境隔离铁律**：工作区指纹、规范摘要（`AGENTS.md` / `CLAUDE.md` 前 450 字）与最近操作文件仅在任务确实操作当前代码库或承接上文时用于消歧锚定；独立通用指令或无关视觉创作绝不强行缝合技术名词。
- **严格隐私红线**：非递归浅读工作区顶层目录，严禁读取 `.env*`、`*credential*`、`*secret*`、`*.pem`、`*.key`、私钥或业务代码正文；引用路径仅用反引号 `` `path` ``，绝不无中生有编造 `@` 引用。
- **双道鉴权栅栏**：所有 HTTP 接口均强制经过框架同源/会话凭据校验（兼容 DSH 0.3.0+ live peer 与 0.2.x `requestRejection`）以及内存态随机进程令牌（`X-Prompt-Enhance-Token`）。
- **无损保留命令与引用**：完整保护 `/plan`、`/goal` 等斜杠命令声明与 `@file` Lexical 引用芯片，优化结果丢失引用时硬回退保护原文。

---

## 自定义风格示例

在 `~/.dsh/prompt-enhance/lenses/` 下新建 `official-doc.md`：

```markdown
---
id: official-doc
nameZh: 公文写作
nameEn: Official Docs
descZh: 面向正式汇报、通知与会议纪要
descEn: For formal memos, notices, and meeting minutes
tags: 写作|Writing
formatPolicy: structured-plain
icon: sparkle
order: 80
---
【公文写作准则】
结论前置，表述庄重凝练，按需保留背景、核心事项与落款信息。
```

---

## 速度与模型配置

打开 DSH **设置 → 提示词增强** 即可按需调整：
- **默认优化风格**：默认 `自动识别`，也可固定为任意内置或自定义风格。
- **思考深度**：`极速（推荐）`（关闭冗余思考，响应最快） / `均衡`（轻量思考） / `深度思考`（跟随主模型）。上游适配器若不支持某参数，自动剥离无感重试一次。
- **优化模型**：默认 `跟随当前对话模型`，也可通过下拉框指定专用快模型。
- **结合当前项目背景**：默认开启，自动参考当前工作区结构、相关技能与近期对话上下文。

---

## HTTP API 契约（向下兼容 `dsh-need-cards`）

| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` | `/prompt-enhance/api/token` | 分发进程级内存令牌（仍需框架同源与会话 Cookie 校验） |
| `GET` | `/prompt-enhance/api/modes` | 热刷新并返回可用风格目录、当前默认风格及配置快照 |
| `GET` | `/prompt-enhance/api/models` | 枚举当前可用 LLM Provider 与模型列表 |
| `POST` | `/prompt-enhance/api/enhance` | 同步增强（100% 兼容 `dsh-need-cards` 两步调用与全部 12 个错误码） |
| `POST` | `/prompt-enhance/api/enhance-stream` | NDJSON 流式增强（`meta` / `delta` / `done` / `error`，断开即 abort） |

兼容的 12 个稳定错误码：`CANCELLED`、`TIMEOUT`、`INPUT_TOO_LONG`、`EMPTY_INPUT`、`BAD_JSON`、`BODY_TOO_LARGE`、`MISSING_TEXT`、`NO_MODEL`、`MODEL_BUSY`、`EMPTY_MODEL_OUTPUT`、`MODEL_ERROR`、`INTERNAL`。

---

## 安装、体检与兼容性

- **环境要求**：`DeepSeek Harness >= 0.2.1-rc.2 < 0.4.0`（已在 `0.3.0-rc.4` 桌面版完成契约哨兵与静态兼容体检），`Node.js >= 20`。
- **零构建依赖**：纯原生 ESM Host 模块 + 单文件预置 `lib/client.js`，无打包步骤，零第三方运行时依赖。

```bash
# 挂载检查（默认面向 ~/.dsh/profiles/desktop）
./install.sh --check

# 运行全套单元测试与 DSH 0.3.0-rc.4 框架契约哨兵
NODE="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
"$NODE" --test tests/*.test.mjs
"$NODE" tests/contract-sentinel.mjs
```

> 更新或安装完成后，请**手动重启一次 `DeepSeek Harness.app`** 以加载新版宿主模块与客户端 Bundle。
