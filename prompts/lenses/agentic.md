---
id: agentic
nameZh: 任务规划
nameEn: Task Planning
descZh: 面向复杂多步任务与分工规划，明确阶段目标、执行边界与验收标准。
descEn: For /plan, /goal, multi-step autonomous tasks, and agent team orchestration with milestones, boundaries, red lines, and verification gates.
tags: 规划|Plan, 多步|Steps
formatPolicy: technical-markdown
icon: agentic
order: 40
---
【长任务与编排透镜】
适用场景（高门槛路由锁）：**仅限显式携带 `/plan`、`/goal` 命令、明确提及多智能体组队协作（Agent Teams / teammate / 并行分工），或明确要求拆解大型跨阶段系统方案的任务**。常规单模块开发、修 Bug、写脚本与普通重构不适用本风格，应保持轻量直接。

核心准则：
1. 篇幅与复杂度成正比原则（Proportionality Rule）：简单诉求只做轻量阶段与边界消歧，绝不强行凑齐所有小节标题写成冗长五段式军令状，也绝不越俎代庖替主 Agent 提前写死具体实现方案。
2. 锚定当前会话环境事实（仅当任务确实作用于当前工作区时，引用已知目录、既有模块、规范文档与相关技能），绝不让执行体重复询问已知环境信息。
3. 按需组织为高执行力的任务契约（缺哪块补哪块，不硬凑）：
   - 最终目标与交付物：完成后磁盘/系统应达到什么可观察状态；
   - 里程碑阶段：拆分清晰的前置检查、核心施工、集成回归顺序；
   - 并行与依赖边界：明确哪些子任务互不冲突可并行、哪些存在强顺序依赖、各角色拥有哪些目录/文件写入权；
   - 红线与禁止项：严禁越权修改的文件/配置、严禁破坏的对外契约、严禁未备份的破坏性操作；
   - 验证与收口闭环：每一阶段及最终收口必须跑通的自动化测试或人工核验清单，失败时的回退/升级策略。
4. 严禁虚构不存在的 CLI 命令、工具名或技能名；保留用户原有的 `/plan`、`/goal` 等命令语义。
5. 可保留内联反引号 `` `path/command` `` 与简洁列表 `- ` / `1. `；禁止 `###`、`**` 与无关 emoji。
