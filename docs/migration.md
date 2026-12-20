# AgentProof 迁移与核验

母版为 C:/Users/Admin/csy 工作树，核对时 HEAD 为 9aecfa90da929025229ff9db6501bcc6f30f560c。以下路径相对两项目 apps/main-platform/app。目标项目独立安装，不依赖 csy 的绝对路径或后端。

| 部位 | 复用来源 | 业务适配 |
|---|---|---|
| 入场 | windows/login/LoginIntroWindow、LoginSplitLoadingTip、login-band-motion-controller、login-loading-session、login-loading-tip-sequence | 保留 SVG、GSAP、SplitText 与蓝色面板。以本机模型就绪状态替代账号和 Agent 配置 |
| 主窗口 | windows/main/MainWindow、MainLineSidebar、MainSidebarToggleButton、topology/TopologyModeNav | 沿用坐标布局、窗口转场、展开菜单及折叠侧栏。导航对应检测、剖析、报告、实验 |
| 视频 | main/evaluation/TestCaseSelector、BatchProgressPanel、EvaluationAgentBadge、EvaluationInferenceStatus | 保留选择器与运行面板样式。新增本地导入、预览、时间区间和取消 |
| 运行 | evaluation/EvaluationRunWorkspace 中的 EvaluationTerminal | 保留搜索、筛选、复制与跟随滚动。Provider 改为轮询真实任务，按 ID 隔离 |
| 模型 | anatomy/anatomy-graph-layout、topology/topology-graph-geometry、shared/graph-svg-primitives、profile/DefenseSourceViewer、usePythonSourceHighlighting | 复用图几何、节点布局和 Shiki 阅读器。AnatomyGraph 使用五个计算阶段，源码片段保存在 anatomy/source.json，修改 Python 后须同步快照 |
| 报告 | evaluation/EvaluationReportWorkspace、ReportSummaryPanel 的分区结构和 CSS | 替换为骨架视频、有效覆盖区间、缺失分数断点、峰值定位和事后标签核对 |
| 实验 | overview/OverviewDashboard 的工作区位置与评测统计样式 | 以 ECharts 显示训练记录、ROC、分布、时间线与模型标识 |
| 样式 | globals.css、styles/window-1-login、window-3-main、window-3-evaluation | 使用原字体及 Tailwind，尺寸差异和视频特有布局集中在 local.css |

保留原项目 Next.js、React、TypeScript、ECharts、Lucide，补入 GSAP、字体、Tailwind、Shiki 和 Playwright。未引入没有引用关系的 Three.js 场景、邮件确认、账号管理、攻防对比和红队工作区。

## 截图与测试

本节截图是答辩机生成的本地验收文件。

同一 1440 × 900 视口对照 [AgentProof 入场](../outputs/csy-intro.jpg) 与 [STG-NF 入场](../outputs/intro.jpg)，[原运行选择器](../outputs/csy-run.jpg) 与 [选片页](../outputs/home.jpg)。母版右侧的选项空间用于视频预览。额外覆盖 1280 × 720 与折叠侧栏。

[终端](../outputs/run.jpg) · [模型剖析](../outputs/likelihood.jpg) · [检测峰值](../outputs/peak.jpg) · [复现实验](../outputs/training.jpg) · [分布与样例](../outputs/distribution.jpg)

人工及自动测试包含自训权重重载、丢失权重、无校准、正常先验、评分间断、起止区间、临时导入、两种屏幕尺寸、任务切页、点击峰值与两段课程视频。导入 795 帧 AVI 后，区间 [751,780) 与 [780,788) 均完整处理，后者不足 24 帧，显示证据不足。当前基于帧率换算时间，可变帧率素材建议先转成恒定帧率。
