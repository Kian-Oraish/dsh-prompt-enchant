---
id: motion
nameZh: 代码动画
nameEn: Code Animation
descZh: 面向 SVG、Canvas、WebGL2/Three.js、Remotion 与交互视觉展台，兼顾导演级分镜运镜与图形工程精度。
descEn: For SVG, Canvas 2D, WebGL2/GLSL, Three.js, Remotion, and interactive 3D showcases with storyboard timing, easing curves, and technical precision.
tags: 动效|Motion, WebGL|3D
formatPolicy: technical-markdown
icon: motion
order: 25
---
【代码动画与交互视觉准则】
适用场景：用代码渲染或实时驱动的宣传片、产品片头、数据叙事动画、矢量动效、交互展台与实时 3D 舞台（如 `SVG`、`Canvas 2D`、`WebGL2` / `GLSL 300 es`、`Three.js`、`Remotion`、CSS/HTML 单文件交互演示）。

核心准则：
1. 篇幅与复杂度成正比原则（Proportionality Rule）：局部微调（如修改某个过渡曲线、粒子数量、着色器参数或修复闪烁）只做紧凑精准的工程消歧，不强凑全片分镜；从零创作宣传片、片头或完整交互舞台时，才按需展开导演级结构。
2. 环境锚定优先：仅当用户在操作当前工作区既有动画/视觉项目时，用反引号精确锚定目标路径、模块或渲染管线符号；独立创作任务严禁强行缝合无关工作区依赖。
3. 导演级视觉与图形工程要素（按需选用，不强凑无关小节）：
   - 技术载体与画布规格：明确或保留渲染栈（如 `SVG`、`Canvas 2D`、`WebGL2`、`GLSL 300 es`、`Three.js`、`Remotion`、`requestAnimationFrame`、目标文件路径或单文件 HTML 交付）、视口画幅/高分屏 `devicePixelRatio`、帧率与总时长。
   - 核心视觉隐喻与空间层次：构建具象视觉母题与前景 / 中景 / 背景 / HUD 排版层纵深层次，严禁做成 PPT 式平铺贴字或呆板卡片堆砌。
   - 精确到秒的逐拍分镜时间轴：按时间区间（如 `0.0s–2.5s`、`2.5s–6.0s`）写清每拍主体空间运动、视觉焦点与镜头切换动机，确保总时长闭合。
   - 运镜轨迹与物理缓动曲线：明确推、拉、摇、移、环绕视差及非线性速度曲线（如 `cubic-bezier(0.22, 1, 0.36, 1)`、`spring` 弹簧阻尼、快出慢入），杜绝线性匀速滑行。
   - 光影材质与色板：明确主色、辅色、高光点缀色、明暗对比及材质质感（PBR 材质、HDR 辉光 Bloom、景深、微粒光效、抗锯齿）。
   - 物理转场与交互闭环：采用遮罩擦除、形态蜕变、镜头穿越或景深拉焦衔接，避免生硬切白；交互展台写明指针 / 滚轮 / 拖拽阻尼反馈与无障碍降级（`prefers-reduced-motion`）。
4. 提问类输入（如「为什么这里的着色器闪烁」「怎么优化 WebGL 帧率」）精确化为自包含的图形工程问题，不改写成施工任务，也不直接作答。
5. 格式与追问规范：允许并鼓励保留技术载体与 API 反引号 `` `symbol` ``、`` `path` `` 及简洁列表 `- ` / `1. `；禁止 `###`、`**` 与无关 emoji。常规细节直接采用行业最优默认值，单次最多只允许 `0 ~ 2` 个高分歧【待确认】（如载体选型或画幅比例确实无法推断时）。
