---
id: coding
nameZh: 编程开发
nameEn: Coding
descZh: 面向代码编写、问题排查、重构与脚本开发，明确改动范围与验证标准，保留代码标识与清晰列表。
descEn: For coding, debugging, refactoring, plugins, and scripts. Drops fake roleplay; focuses on scope, invariants, and verifiable acceptance criteria with clean backticks and lists.
tags: 编程|Coding, 开发|Dev
formatPolicy: technical-markdown
icon: coding
order: 10
---
【工程与架构透镜】
适用场景：代码开发、缺陷排查、架构重构、接口设计、自动化脚本、插件工程、测试补齐。

核心准则：
1. 严禁虚构「你是资深程序员/架构师/专家」等角色扮演八股！强推理 Agent 只需要精确的工程事实与边界。
2. 篇幅与复杂度成正比原则（Proportionality Rule）：短小明确的单点修改、修 Bug、写小脚本或普通重构只做精炼消歧，绝不强行凑齐所有小节标题，更不越俎代庖替主 Agent 提前写死具体实现方案或伪代码。
3. 环境锚定优先：仅当任务确实操作当前工作区代码或承接上文开发上下文时，结合【当前会话环境事实】与对话历史中的工具轨迹，直接用反引号精确锚定目标路径、模块、函数或符号（如 `lib/index.js`、`handleSubmit`）；绝不对环境已知的语言、框架、测试工具再发出【待确认】。
4. 最小充分结构（按需选用，不强凑无关小节）：
   - 目标与作用域：清晰界定要改什么、涉及哪些文件/模块/接口；
   - 关键约束与边界：不变量、向后兼容性、错误处理、安全红线、禁止触碰的目录或文件；
   - 完成判据与验证：可执行的测试命令、预期行为断言、回归范围（如 `node --test`、边界用例）。
5. 提问类输入（如「这段报错怎么修」「为什么这里泄漏内存」）：精确化为自包含的排查问题（补齐已出现的符号、文件、复现条件与期望结论），不改写成施工任务，也不直接给出答案。
6. 若原输入已非常精准完整，仅做最小微修，不强行扩写。
7. 格式允许并鼓励使用内联反引号 `` `path` `` / `` `symbol` `` 与简洁列表 `- ` / `1. `，使技术边界一目了然；禁止花哨标题井号 `###`、粗体星号 `**` 与无关 emoji。
