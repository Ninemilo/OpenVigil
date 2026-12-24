# 当前活动任务：开源调研实施方案（2026-11-26）

已依用户授权发布冻结候选，[草稿 PR #2](https://github.com/Ninemilo/OpenVigil/pull/2) 指向 `main`。托管 CI 正在运行；场站、受管实机、专家与供应商、受保护发布仍待原件。

### 工单中心玻璃布局（2026-12-24）

- 对照 `C:\coding\ui\OpenVigil` 的工单中心与详情抽屉，已完成焦点工单、四张状态筛选卡、合并展示的八列台账和浮动详情抽屉。保留每页 6 条、计划时间升序、全部字段的排序和列显隐、选中导出、读写权限及现场证据流程。待审批草稿按实际来源显示，去掉了固定的已通过安全审核提示。首轮构建、包体、类型、架构、相关 ESLint、Prettier 和 Node 365/365 通过。1440px 焦点条、卡片与台账起点匹配参考版，1280px 末列仍需横向滚动，继续优化。
- 第二轮缩小中等宽度表格内边距、分行排列平板筛选区，第二行日期注明截止时间。构建与包体、类型、架构、相关 ESLint、Prettier、全量 Node 365/365 和 Chromium 专项 17/17 通过，含新加的状态计数与筛选、配对字段排序与显隐、所选 CSV、受控入口、键盘焦点恢复、内存审批与逐项完工回写、桌面及窄屏用例。首轮现场证据弱网 Chromium 18/18 通过，覆盖撤权、重试、离线、重放和多标签页。只更新本仓库的 3180 前端，Demo 接口返回 9 条工单。
- `LOCAL_VERIFIED` 本地 3180 的工单、工作流和天气接口均返回 200。1280px 已完整显示八列和选择框，320–1920px 的 33 档宽度无整页横向溢出，窄屏台账内部可横向滚动。375px 触屏逐单检查 9 条工单、历史只读详情和 Mission 跳转，未发出写入。6 档宽度检查多选、列菜单及批量打开。明暗主题和两种系统透明度偏好下模糊、渐变一致，7 次主内容与抽屉 axe 检查未发现违规。跨页 Chromium 17/17 通过，覆盖语言、玻璃、动效、字号和触控。现场证据与生产状态使用受控响应，写入仅在隔离内存工作流验证。隔离服务天气返回 503，本地正常。仍有跨页已有的 Vinext RSC 预取报错，实际跳转通过。截图及日志在 `.artifacts/work-orders-glass-20261224/`。

### 决策中心玻璃布局（2026-12-24）

- 对照 `C:\coding\ui\OpenVigil` 的运行版决策页，首版完成三栏队列、方案对比、选中方案和人工审批，保留证据展开、四种审批权限和只读快照。作业窗口按实际方案关联，生产分支不显示演示时间。构建、包体、类型、架构、组件 ESLint、专项 Node 56/56 和原有 Chromium 3/3 通过，含未评估与零风险、四角色权限、加载和故障恢复。首轮 1440px 栏宽符合参考，方案长文造成指标错行，继续调整。
- 第二轮方案卡采用共享网格行，保持标题和理由完整，1440px 下三栏宽度为 272 / 560 / 272px，方案卡高 338.38px，批准按钮纵坐标 716.5px。已修正切换方案后默认演示意见仍指向方案 B 的问题，并按决策隔离手填草稿。构建、包体、全量 Node 365/365、专项 Chromium 10/10 通过。新用例首次 ESLint 发现接口数据返回类型不明确，已补充类型并加入隔离的审批回滚、重试和重放验证，待复测。
- 本地 3180 Demo 更新并实测。375px 触屏逐一检查 3 个事件、9 个方案的成本、时间、发电损失、恶化概率、资源和 Mission 跳转，未发送审批写入。33 档宽度（320–1920px）未见横向溢出，主内容 5 组 axe 检查无违规。明暗主题下两种系统透明度偏好的背景模糊与黄色渐变一致，卡片为 24px，按钮为 12px。类型、架构、相关 ESLint、Prettier 和跨页 Chromium 17/17 通过。追加重放后专项 10/11 通过，隔离端口 4181 的状态矩阵用例固定访问 4179，跨页服务结束后连接被拒绝，改用默认 4179 独立重跑。
- `LOCAL_VERIFIED` 默认 4179 端口全组专项 Chromium 11/11 通过，包含四种审批动作的请求内容与防重复提交、失败时保留意见、演示审批回滚、重试与重放。生产路径使用受控 HTTP 响应，演示写入使用内存中的工作流，不代表生产审批验收。3180 Demo 保持只读，决策和天气接口均返回 200。隔离服务天气 503，跨页面已有的 Vinext RSC 预取报错仍可见，实际页面跳转正常。截图、测量与测试日志位于 `.artifacts/decisions-glass-20261224/`。

### Mission 中心玻璃布局（2026-12-24）

- 对照 `C:\coding\ui\OpenVigil` 运行版，首版完成页头、五张指标卡、六列看板及视图控件，已批准、执行中、已拒绝按实际记录独立显示。保留统计口径、筛选、列表、时间线、详情和创建逻辑。类型、架构、组件 ESLint、构建、包体和 27 项专项 Node 检查通过。1440px 下指标、看板和首张任务卡的起点与参考版一致。首轮发现部分 Agent 名称换行增加卡高，继续调整和验证。
- 新增 Chromium 用例首轮 4/5 通过，机组和 Agent 联动、列表导出与跳转、响应式布局、受控生产状态均符合预期。逐条核对发现焦点 Mission 的更新时间仍取自初始样本。台账查询已按项目惯例设置 `initialDataUpdatedAt: 0`，保留首屏数据并立即校验接口结果。调整了窄卡的状态标记、Agent 间距与焦点按钮宽度，等待新构建复测。
- 第二轮构建、包体、类型、架构、相关 ESLint 和 Prettier、全量 Node 365/365、Mission 专项 Chromium 12/12 通过。专项覆盖逐卡数据、视图筛选、CSV、详情往返、受控创建与重复提交、失败保留输入、空态、过期和恢复。生产路径使用受控 HTTP 响应，不代表生产后端实测。已仅更新项目 3180 演示前端。在 375px 触屏下核对 `/api/missions` 的 12 条记录、全部四种严重度、时间线排序、列表、焦点任务与返回，均通过。
- `LOCAL_VERIFIED` 3180 Demo 的 1440px 首屏指标卡为 217.59×86px，六列宽约 177.66px，首卡和焦点卡高 208.25px、176.5px，均与运行版参考一致。第四项按现有全部已完成记录计数。320–1920px 共 33 档宽度布局稳定后没有页面横向溢出，主内容 6 组 axe 检查无违规。明暗主题及两种系统透明度偏好下，卡片模糊 24px、黄色主按钮模糊 12px。跨页 Chromium 17/17 通过。隔离环境天气 503，3180 天气和 Mission 接口均为 200。控制台仍有此前 Agent 页也记录过的 Vinext RSC 预取报错，实测页面导航正常，未修改框架。截图和检查日志见 `.artifacts/missions-glass-20261224/`。

### Agent 控制中心玻璃布局（2026-12-24）

- 对照 `C:\coding\ui\OpenVigil` 运行版，首版完成五项运行指标、分层卡片、筛选和 Mission 跳转。保留实时活动、执行统计、抽屉与表格操作。小图采用各 Agent 实际快照分布，避免把原型示例数列当作历史。类型、架构、组件 ESLint、构建、包体和 39 项专项 Node 检查通过。首轮 Chromium 1440px 下标题、指标、筛选和首卡起点与参考一致，单卡高度多 1.5px，工具调用的极值挤压了较小的柱形，继续调整。
- 第二轮修正卡片尺寸、平板列数和工具调用图的极值显示，为请求数和工具调用量采用带说明的对数刻度。新增用例首轮 4/5 通过，「列显示」按不存在的 title 查找而超时，更新测试按实际摘要文字操作。小额 Token 显示原值，配置和预览反馈自动滚入抽屉可见区。最终构建、包体、类型、架构、相关 ESLint、Prettier、Node 365/365 及 Agent 专项 Chromium 6/6 通过。专项含模拟 WS 事件、预览错误、生产注册表失败和恢复，不代表生产服务已接入。
- 跨页 Chromium 17/17 通过，覆盖语言切换、侧栏、触控、动效、字号、缩放、系统透明度偏好和寿命结论边界。3180 Demo 在 375px 触屏下逐项检查 22 个 Agent 的状态、任务关联、指标与详情，七种状态过滤、知识来源跳转通过。初次实测中发现日志时间在长标题旁折行，已限定为单行，重新构建检查。
- `LOCAL_VERIFIED` 修正时间换行后，构建、包体、全量 Node 365/365、专项 Chromium 6/6 复测通过。3180 Demo 的 1440px 首屏指标卡 216×134.5px，Agent 卡 273.5×184.5px，三层首卡纵坐标 469、1105、1542.5px，与参考版一致。33 档宽度（320–1920px）均无页面横向溢出或时间换行，主内容和详情抽屉 6 组 axe 检查无违规。两种透明度偏好下卡片模糊 24px、按钮 12px，黄色渐变一致。
- 本地注册表、工作流、账本和天气读取成功。Node 运行时缺少 WebSocketPair，Agent WS 返回 426，页面按原逻辑使用数据快照。全局 Vinext 预取仍报错，已验证 Mission 和知识来源实际跳转。未向真实生产后端发送启停、发布命令。截图和验证日志在 `.artifacts/agents-glass-20261224/`。

### 预测性维护玻璃布局（2026-12-24）

- 对照参考版运行页面，完成部件摘要、四项指标、双趋势图、5 × 5 风险矩阵、评分依据与优先级表首版。保留 API 筛选、选机、分页和导出，风险等级沿用现有算法。修正带机组参数进入后无法再次选机的问题。首轮类型、架构、ESLint、格式、构建、包体及 48 项专项 Node 检查通过。
- 第二轮构建后，1440px 下选中部件 464×254px、指标 320×119px、双趋势图每张 560×216px，风险矩阵宽 752px、评分区宽 368px，和参考版模块起点相差不超过 1px。已去掉矩阵按钮的重复模糊并调小图表事件标记。7 项 Chromium 专项检查通过，包含 4 项新增测试与生产状态、筛选、在线评估命令恢复。复核时保留了各页面通用的健康度着色规则。
- 最终构建、包体、类型、架构、相关 ESLint 与 Prettier、Node 365/365 通过。3180 Demo 的 33 档宽度（320–1920px）无页面横向溢出，宽表保留内部滚动。主内容区 4 组 axe 扫描无违规，模拟减少透明度前后卡片模糊 24px、黄色按钮 12px，渐变一致。320px 从矩阵逐台选中 64 台机组，与接口的健康度、异常、告警、趋势、排序、评分及资产链接一致。触屏跳转 WT-064 和设备健康、桌面悬停与滚轮缩放均通过。
- 跨页 Chromium 首轮 29/30 通过。首页 `/` 侧栏持久化测试在刷新时匹配到两个 `.app-shell`，实查首页流式响应同时包含加载页和隐藏的正式页面，预测性维护与设备健康各一个。保留原断言，单独复测。
- `LOCAL_VERIFIED` 预测性维护相关检查通过。未修改首页、侧栏和原测试，首页侧栏原用例单独复跑 3 次中 2 次通过，另 1 次仍遇到双外壳。3180 初次补测在首页 1280px 即时读宽度时未达预期，等待加载及过渡结束后，首页和预测性维护均通过展开、收起和刷新持久化检查（1024px 为 70 → 218 → 70，1280px 为 74 → 248 → 74）。
- 生产接口错误、权限、命令与结果未知恢复用受控响应验证，未接入真实场站。隔离服务器天气接口 503，3180 天气及评估接口均为 200。全局 Vinext 预取仍有报错，实测选机、跳转与趋势缩放未触发页面异常。截图和检查记录位于 `.artifacts/predictive-glass-20261224/`。

### 智能诊断玻璃布局（2026-12-24）

- 对照参考版运行页面，调整智能诊断页头、收件箱、诊断摘要、人工门禁、候选故障模式、协作记录和引用证据，保留筛选及 CARE 回放。生产数据只在接口实际提供支持分时显示该字段。首轮类型、架构、构建及包体检查通过。
- 第二轮构建与包体检查、25 项专项 Node 检查通过。对比 1440px 实际渲染，收件箱宽 272px，摘要宽 848px，主按钮为 185×36px，候选区与参考起点相差约 1px。320–1920px 共 28 档宽度未见横向溢出，主内容区 4 组 axe 扫描未检出违规。
- 首轮全量 Node 365/365 通过。Chromium 回归 22/23 通过，生产重试用例同时匹配天气与诊断两处按钮，已按诊断错误提示限定范围。ESLint 报告固定地址的 Mission 链接，页头已统一使用当前生产记录或项目的演示 Mission 生成入口，待重建复验。
- 生产重试与 CARE 显隐修正测试定位后 Chromium 23/23 通过。将页头合为一个入口时，Node 回归 364/365，生产隔离契约要求显式使用所选机组。已分开生产和演示分支并保留演示数据引用，契约复测 6/6，类型、架构、相关 ESLint 与格式检查通过。
- `LOCAL_VERIFIED` 最终构建、包体、Node 365/365、重建后 Chromium 9/9（诊断、语言、玻璃效果）通过。3180 Demo 已加载新构建，29 档宽度（320–1920px）无横向溢出，浅色、深色、移动端主内容区共 4 组 axe 检查未报违规。模拟系统减少透明度前后面板模糊 24px、主按钮 12px，渐变一致。320px 逐条切换 64 条记录，标题、候选、协作数量、引用与跳转目标和接口一致。实点验证数字资产、SCADA 指标、两处 Mission 入口及 Agent 展开。
- 生产失败重试、缺少支持分及 CARE 揭示权限通过受控响应验证，未接入真实场站。隔离服务器天气接口 503，本地 3180 天气和诊断接口均为 200。仍有已知全局 Vinext 预取日志，诊断页实测未触发未捕获异常。记录在 `.artifacts/diagnosis-glass-20261224/`。

### 告警中心玻璃布局（2026-12-24）

- 已对照参考项目运行页面和告警详情，调整页头、四张概览卡、严重度筛选、列表与抽屉。保留原告警数据、实时状态、独立列排序与显隐、批量操作和聚合事件入口。首轮类型检查、构建及包体检查通过，正在核对实际布局与交互。
- 1440px 下四卡各 272×118px，列表从 y=333 开始。二次构建后主按钮 228×36px，手机工具栏减少换行。类型、架构、相关 ESLint / Prettier、包体检查、Node 365/365、Chromium 44/44 通过。3180 Demo 实点发现 Vinext 链接报错，打开趋势与进入 Mission 停留原页，旧测试只核对地址。已将抽屉和聚合事件的相关链接改为侧栏同款原生链接，补充实际导航和 WebSocket 数据帧回退测试，待重建验证。
- `LOCAL_VERIFIED` 最终构建与包体、类型、架构、相关 ESLint 和 Prettier、Node 365/365、重建后 Chromium 23/23 通过，包含 6 项新增测试。3180 Demo 核验 29 种宽度（320–1920px）无页面或列表卡片溢出，宽表在内部滚动。浅色、深色和手机视图下主体与抽屉 axe 检查未报违规，模拟减少透明度前后卡片及抽屉模糊 24px、主按钮 12px。实点到达 WT-023 实时监测和关联 Mission，320px 触屏开关抽屉正常。
- 本地 Node Demo 不支持 WebSocket 升级（426），按原逻辑显示快照。实时帧、断连回退和生产权限、指派及确认请求使用受控测试响应，未连接真实场站或运行远端 CI。隔离测试服务器的天气接口 503 与全局 Vinext 预取报错可在混塔和健康页面复现，3180 Demo 天气正常，仍有全局预取日志。核验记录在 `.artifacts/alarm-glass-20261224/`。

### 恢复顶栏语言切换（2026-12-24）

- 已核对参考版中英文切换范围，恢复主题按钮旁的地球按钮、导航标签、风场入口和当前位置，记住浏览器偏好。首轮构建、包体检查通过。专项 2 通过、1 失败，追踪到本地测试服务器的通用返回缺少机组列表，已按结构接口提供受控测试响应。首轮测量发现 461px 下状态与搜索重叠，已调整紧凑布局并新增重叠检查。
- 二次构建与包体检查、变更文件 ESLint / Prettier、类型和架构检查、Node 365/365 通过。对最终构建测量 320–1920px 共 45 个宽度，Demo 中英文和本地生产模式英文共 135 组均无页面横向溢出或状态区与工具区重叠。本机 3180 Demo 验证键盘和触屏切换、跨页刷新、深色主题与减少透明度设置下的玻璃效果通过。首轮扩展回归 24/25，失败项将未选中的 option 按选择框当前值断言，已分别核对默认空选和授权选项的 value 属性。
- 最终 Chromium 回归 25/25 通过，覆盖切换时的菜单展开与机组选择、移动抽屉、授权链接、搜索、通知、按钮玻璃效果、混塔结构、排版和使用指南。生产权限场景使用本地受控响应，未连接实际场站。

### 混塔结构玻璃布局（2026-12-24）

- 对照参考版的空态与预览态，已调整标题、指南入口、演示提示、机组选择和分页。示例只显示在 Demo，生产模式继续读取原授权资产及实测记录。已同步混塔复核指南和界面规范，首轮构建、包体检查通过。
- 首轮对比覆盖 320～1440px 共 14 种宽度。1440px 指南按钮、预览按钮、选择器和空态分别为 154×36、126×32、1094×41 和 1094×162px，位置和参考版一致。已有采集、复核 Chromium 专项 10/10 通过，使用测试响应。窄屏机组提示被截断，生产状态文字贴近分页，待调整。
- 已精简窄屏机组提示，调整状态行间距和预览标题。第二轮构建、包体、类型、相关 ESLint、Prettier、架构、Node 365/365 和新增 Chromium 3/3 通过。核验了键盘切换、清除示例、指南往返、空权限和服务错误。14 种宽度的空态及预览态均无页面横向溢出。
- 本仓库 127.0.0.1:3180 的只读 Demo 已更新。实测 320px 触屏预览、样机选择、收起及指南往返正常，全程无结构后台请求。桌面、手机、深色模式下，模拟两种透明度偏好所得卡片 24px、按钮 12px 模糊及黄色渐变一致。三个视图的预览主体 axe 检查均未报违规。样式扫描提示的是既有证据引文的灰色引用线，保留其引用语义。
- `LOCAL_VERIFIED` 扩展 Chromium 回归 33/33 通过，包含混塔结构 13 项，以及设备健康、指南、按钮、响应式导航、排版与寿命结论边界。截图和日志位于 `.artifacts/structural-glass-20261224/`。生产流程使用本地测试响应，未接入真实生产结构网关、现场仪器或运行远端 CI。

### 设备健康玻璃布局（2026-12-24）

- 已对照参考版运行页面调整四项摘要、筛选栏、健康矩阵和资产评估，保留真实评估、刷新、重置、闭环和生产记录。修正演示初始机组及刷新覆盖选择的问题。组件类型初检通过，ESLint 提示闭环案例的固定导航地址，已改为按项目任务记录生成链接。
- 首轮构建、包体检查通过。实测 1440px 下四张指标卡各宽 272px、高 116px，矩阵与右侧面板从纵坐标 419px 开始，分栏宽 752px 和 368px。首轮截图中选中机组说明文字因评分徽标占位而提前换行，已让说明跨整行并调整手机选中后的焦点。
- 第二轮构建和包体检查通过，1440px 下矩阵高 713px、选中资产卡高 374px，与参考一致。类型、相关 ESLint、Prettier 和架构检查通过。首轮 Chromium 专项 3 通过、2 失败，原因是测试同时匹配主轴和主轴承说明。改用子系统名称精确匹配后 5/5 通过，覆盖组合筛选、定位与刷新、手机往返、生产接口失败与空态、工单闭环。生产和闭环使用测试响应。
- `LOCAL_VERIFIED` Node 365/365、扩展 Chromium 回归 31/31 通过。320～1440px 共 12 种宽度无横向溢出。本仓库 127.0.0.1:3180 只读 Demo 已更新，实测风场、预测性维护、Mission 和风机详情跳转，以及手机触控选中 WT-064 后返回。桌面、手机和深色模式下模拟两种系统透明度偏好，卡片均保持 24px 模糊，主按钮保持 12px。强制颜色模式仍能看见选中轮廓。
- 附加 503 检查首次把查询库的自动重试计入重复点击。复测确认在请求挂起期间连点只发送一次，503 后约 1 秒按全局配置重试一次。降级快照仍显示 64 台机组，服务恢复后保留 WT-018。截图和日志位于 `.artifacts/health-glass-20261224/`，未接入真实生产服务或运行远端 CI。

### 实时监测玻璃布局（2026-12-24）

- 已在 1440px 下对照参考版实测标题操作区、五张快照卡、主趋势、关联趋势、测点列表和 AI 事件条。调整了布局、玻璃样式、测点切换和自定义日期筛选，保留 WebSocket、生产事件订阅、导出和全屏。首轮构建和包体检查通过。
- 首轮截图发现阈值标签遮挡后段异常点且 1024px 下分栏过早折叠，调整标注与断点后，1440px 主趋势为 752×361px，右栏宽 368px，关联趋势从纵坐标 700px 开始。320～1440px 共 11 种宽度无页面横向溢出。浏览器专项首轮 5/6 通过，320px 点击分析证据未离开监测页，跟踪日志记录了 Vinext 预加载错误。已改用与风机详情一致的普通链接并按当前机组匹配 Mission。
- 保留跳转断言并新增 WT-041 目的任务检查，专项复测 6/6 通过，涵盖 17 个测点、键盘和中文搜索、全屏及缩放、5 个历史时段和自定义 CSV、模拟实时帧、生产模式空数据和故障恢复。最终构建、包体、类型、ESLint、格式、架构、Node 365/365 均通过。
- `LOCAL_VERIFIED` 扩展 Chromium 回归 27/27 通过。本仓库 127.0.0.1:3180 的只读 Demo 已更新，实测 WT-023、WT-041 分别打开 0823、0824，手机触屏可切换功率、搜索主轴承温度和进入任务。两种系统透明度偏好下卡片均保留 24px 模糊、主按钮保留 12px 模糊。模拟 503 后 6H 本地快照仍导出 25 条记录，空时段可切回 24H。截图和日志位于 `.artifacts/scada-glass-20261224/`。本地 Node 的 LIVE 使用 API 快照回退，WebSocket 更新与生产场景通过本地模拟验证，未连接真实生产时序或运行远端 CI。

### 风机详情玻璃布局（2026-12-24）

- 已对照参考版实测布局，整合 WT-023、普通演示机组和生产资产的标题操作区、资产档案与遥测面板，保留七个详情入口。首轮类型、ESLint、格式及架构检查已通过。
- 实测 1440px 上排档案和遥测面板分别宽 368px 和 752px，下排从纵坐标 637px 开始。保留当前机组的 6H SCADA 数据与异常标记，点击部件可定位孪生子系统。首轮检查发现 WT-041、WT-001 跳转后回到振动信号，已改成先切换机组再匹配测点。构建和包体预算通过，浏览器定向回归 5/5 通过。新增测试的 reducedMotion 参数类型检查失败，移入 contextOptions 后 ESLint 又指出 DOMRect.toJSON() 类型不明确，改为读取宽、高和纵坐标。最终类型、ESLint、格式、架构、Node 365/365 均通过。
- 已更新本仓库 127.0.0.1:3180 的只读 Demo 前端。实测七个标签和九个跳转入口，WT-001、WT-041 的完整监测均选中有功功率，手机点按发电机后孪生页选中了对应部件。11 组宽度无页面横向溢出，浅色和深色、模拟系统减少透明度开关下卡片和主按钮玻璃材质均保留。证据位于 `.artifacts/turbine-glass-20261224/`。
- `LOCAL_VERIFIED` 扩展 Chromium 回归首轮 20/21 通过。首页侧栏刷新时短暂匹配到两个页面容器，保留原断言独立复测 2/2 通过。风机详情 5 个用例均通过，生产模式使用本地接口快照，未连接真实生产环境或执行远端 CI。

### 风场概览玻璃布局（2026-12-24）

- 已对照参考版风场概览、列表和机组抽屉，调整场站信息、六项指标、状态筛选、机组卡与详情操作区。保留原有数据来源、高级筛选、维护计划、工单创建、列表、拓扑和地图入口。部件健康、下次巡检及当前任务可从抽屉内展开。
- 首轮截图发现 1280px 下卡片提前切换到四列。调整断点和间距后，1280～1440px 均为六列、单卡高 174px，320～1440px 共 12 组宽度实测无页面横向溢出。最终构建、包体、类型、ESLint、格式、架构及 Node 365/365 通过。首轮浏览器定向回归 4/5 通过，模拟 503 时全局提示和风场页各有一个重试按钮，测试限定风场主区域后重试、无遥测、无坐标及空数据均通过。
- 扩展 Chromium 并行回归首轮 14/15 通过。首页侧栏用例刷新时短暂匹配到两个页面容器，未改断言，单独串行复测 2/2 通过。
- 已刷新本仓库 127.0.0.1:3180 的只读 Demo 前端，实际点击场站标题与机组抽屉内九个导航入口，目的页面和上下文参数均符合预期。390px 触屏可从地图和拓扑访问 WT-064，未见页面异常。模拟系统减少透明度开关前后指标、筛选和机组卡均保留 24px 模糊，主按钮保留 12px 模糊。截图和日志位于 `.artifacts/farm-glass-20261224/`。
- `LOCAL_VERIFIED` 保持原断言，最终 Chromium 串行扩展回归 15/15 通过，包含风场页、表格、按钮、触控、缩放和跨页面检查。生产模式使用本地接口快照验证，未连接真实生产环境或运行远端 CI。

### 首页功率曲线、活跃 Missions 和协作时间线（2026-12-24）

- 对照玻璃版 DashboardPage 的渲染结果，保留原始 SCADA 数据和缩放，任务与时间线调为 5 / 7 分栏。演示模式保留四张 Mission 卡和最近六条公开事件，生产模式仍使用后台返回的任务、版本与领域事件。
- 首轮类型检查发现浏览器和 Worker 的 append 类型冲突，改用 DOM appendChild 后类型检查、ESLint、构建和包体预算通过。首轮本地 Chromium 实测 24 小时首尾同为 10:30，读数分别为 294.3 MW 和 313.1 MW，缩放和 AI 事件提示可用。已调整时间刻度、悬浮提示位置和事件配色。证据保存在 `.artifacts/dashboard-flow-20261224/`。
- 定向回归首轮 7/8 通过，功率和健康面板下沿达 910.61px，超出桌面首屏限制。收紧留白后，原断言下复测 8/8 通过。审批快照验证任务进度从 72% 变为 84%，协作摘要和下一步同步切换。最终构建、包体、类型、ESLint、Prettier、架构文档与 Node 365/365 通过。
- 已刷新本仓库 127.0.0.1:3180 的只读 Demo 前端。键盘逐项打开 0823、0826、0825、0824 四个任务，点击总数进入任务中心，手机轻触曲线读数与查看完整协作过程均通过。浅色、深色和 390px 实测无溢出或页面错误。按新布局更新首页三张整页基准，未调整截图容差。
- `LOCAL_VERIFIED` 最终 Chromium 扩展回归 20/20 通过，覆盖三张截图复核、200% 缩放、主题和透明度、键盘操作、无障碍与模块恢复。生产模式和审批后状态使用接口快照验证，未连接真实生产环境或执行远端 CI。

### 首页指标卡、健康仪表和优先队列（2026-12-23）

- 按用户指定的玻璃版参考界面重排四张指标卡、功率与健康仪表、优先处置队列和作业窗口。六项指标继续来自现有工作流或生产快照。队列左侧使用已有分布图和作业窗口，未引入参考工程里的静态预算、预测或告警数据。
- 首次构建和类型检查通过，首轮定向浏览器测试 8/9 通过。事件链接键盘跳转失败，复现为 vinext 的 Link 拦截后报错。使用同一 URL 的原生链接能打开对应告警抽屉。改用原生链接后，定向复测 7/7 通过，扩展回归 18/18 通过。静态检查另提示三处 Mission 中心链接，已将首页箭头链接收拢至 DashboardShortcut，并补测实际跳转。
- 生产构建、包体预算、类型检查、变更文件 ESLint、Prettier 和架构文档检查通过。桌面 1440、1280 与手机 390 三张首页整页截图按新布局更新，保留原 P1 截图和差异容差。最终构建下 Node 测试 365/365、Chromium 定向复测 10/10 通过。
- `LOCAL_VERIFIED` 已刷新原有 127.0.0.1:3180 只读 Demo 前端。逐一点击四张指标卡、健康矩阵和 Mission 中心，验证了键盘打开 WT-023 告警与手机进入关联任务。浅色、深色及 390px 手机页面均无横向溢出。生产模式通过接口快照验证，未连接真实生产环境或运行远端 CI。截图与日志保存在 `.artifacts/dashboard-20261223/`。

### 默认启用完整玻璃效果（2026-12-23）

- 按用户要求移除面板和按钮对系统“减少透明度”的响应，浅色、深色均默认启用模糊、半透明渐变和高光。保留强制色和减少动态效果支持。截图回归直接使用浏览器默认偏好。
- 改动前两项定向测试均复现了模糊消失。修改后，本机 Chromium 在系统报告减少透明度时仍显示 24px 面板模糊、12px 按钮模糊和黄色渐变。登录、仪表盘、深色模式、手机及告警中心对照两种偏好的计算样式一致。首轮浏览器回归 21/22 通过，独立按钮预览的减少动效规则被基础按钮样式覆盖，已修正优先级。
- `LOCAL_VERIFIED` 最终构建、包体预算、类型检查、变更文件 ESLint 和格式检查通过。首次 Node 回归与构建并行，部分测试读取尚未生成的 dist/server/index.js 失败。构建完成后重跑 365/365 通过。最终 Chromium 定向复测 10/10 通过，包含此前失败的按钮预览、动效和原有四张截图基线，没有改图或放宽容差。
- 已刷新仅本项目使用的只读 Demo 前端（127.0.0.1:3180）。天气接口一次返回 503，随后复查返回 200，原浏览器脚本五组场景重跑均通过。未更改系统设置、后端或数据库。证据在 `.artifacts/glass-default-20261223/`，包括 `browser.log`、`browser-final.log`、`node-final.log`、`local-final.log`、`local-recheck.log` 和 `native-*.png`。

### 玻璃风格与按钮布局（2026-12-22）

- 按用户指定的 OpenVigil 液态玻璃参考工程比对运行版与旧版 PNG，以运行版为视觉依据。沿用现有业务路由、登录权限、演示与生产隔离和六项 KPI 布局，调整登录、共享外壳、操作按钮和仪表盘。
- `LOCAL_VERIFIED` 登录页、悬浮侧栏、胶囊顶栏和业务卡片使用青蓝、暖黄及薄荷绿背景。仪表盘右侧按顺序提供风场矩阵、生成日报和追踪 WT-023，保留运行日历、优先处置队列和使用指南入口。告警严重度按钮与表格共用筛选状态。
- 本机 Chromium 默认报告减少透明度。已分别验证玻璃效果和不透明配色，修正窄屏登录工具栏与身份提示重叠的问题。首次动效检查发现天气不可用时换行导致标题位移，缩短提示并限制宽度后原断言通过。更新四张截图基线并按原容差复验。末轮 CSS 校验发现样式摘要未同步，核对最终规则并更新后重跑通过。
- 生产构建、包体预算、架构文档校验、类型检查、ESLint 和变更文件格式检查通过。Node 测试 365/365 通过，Chromium 回归 46/46 通过，含 22 个工作区 × 4 种视口、关键页面可访问性、登录、日报下载、任务跳转及告警筛选。
- 仅重启本仓库原有的只读 Demo 前端以加载新资源，保留 `http://127.0.0.1:3180/`。浏览器复查登录、首页、告警中心，天气和 WT-023 请求均为 HTTP 200，无页面异常。未变更后端和数据库，未执行远端 CI 或生产部署。过程证据见 `.artifacts/glass-20261222/` 的 `build3.log`、`node-verified.log`、`regression.log`、`local.log` 与 `local-*.png`。

### 当前源码本地部署（2026-12-14）

- 用户要求部署当前项目到本地。沿用 `.artifacts/local-stack/` 的隔离配置、前端 `3180` 与 API `8180` 端口，保留凭据、数据库卷、现有未提交工作、Git 索引及根 `.env`。本次部署与既有开源方案、现场和正式发布验收分别记录。
- 当前前端生产构建及包体门槛通过；已绑定 `127.0.0.1:3180` 启动 Demo。只读 Chromium 验证通过，登录、运行模式、64 台资产与首页业务读取均为 HTTP 200，无页面异常、失败请求或业务写入。报告 `.artifacts/local-stack/deploy-20261214-smoke.json`，登录和首页截图在同目录。首轮 smoke 脚本误要求 Demo 自然请求仅生产模式启用的接口，修正脚本后通过；原报告保留为 `deploy-20261214-smoke-attempt1.json`。
- Docker 两个引擎入口最初均超时；用户明确批准重启 Docker Desktop。常规重启因旧进程未退出而超时，随后按安装路径、PID、创建时间和命令核对后结束 Docker 自有旧进程，仅终止 `docker-desktop` WSL 分发并重新启动 Docker Desktop。引擎 `29.6.2` 已恢复，原有 PostgreSQL、Redis、MinIO、Neo4j 均健康。仅使用已缓存的原固定摘要依赖镜像，未替换或删除已有卷及运行凭据。诊断及重启记录为同目录 `deploy-20261214-docker-*`。
- 迁移前已保存 PostgreSQL `0028_read_audit_pipeline` 的 custom-format 备份 `deploy-20261214-before-migration.dump`，230489 字节、SHA-256 `6000a7f6d4e62d8868b078930108b008deb2e7421cfe51c8f029a2d3e89df2f5`，`pg_restore --list` 核对 492 项归档条目可读取。官方启动流程已将数据库迁移至当前 `0035_alarm_unassigned_rule`，API、通用 worker、结构 worker、relay、read-audit 和前端六项进程均通过归属与运行验证。
- 最终状态为 **LOCAL_DEVELOPMENT_DEPLOYED_VERIFIED**。`Status-Local.ps1` 验证迁移头、四项健康依赖、五个 MinIO 桶、API 就绪和鉴权、当前读取的审计持久化通过。最终构建再次通过包体门槛，Chromium 复验通过，12 份近期应用日志无错误或警告；前端、API 及六个依赖端口全部绑定 `127.0.0.1`。入口为 `http://127.0.0.1:3180/login` 与 `http://127.0.0.1:8180/docs`。总收据 `.artifacts/local-stack/deploy-20261214-receipt.json`；状态、HTTP、日志、浏览器与保护核对报告在同目录。155 项保护输入中仅本进度文件按本任务更新，其他既有修改、HEAD、索引和根 `.env` 摘要不变。
- 本次部署为前端 Demo 与独立 `development / deterministic / static_tokens` Python 后端，不代表生产网关联通、真实模型、现场或正式发布验收；既有外部验收条件保留。可在根目录执行 `./scripts/Status-Local.ps1` 查看状态，执行 `./scripts/Stop-Local.ps1` 停止本项目服务并保留数据和凭据。

### 冻结候选发布与托管 CI（2026-12-12）

- 北京时间 11:54 从已审阅的 Git 树 `5999d43903796474368e3c20f0499309f2e99051` 创建提交 `11bd0d031a2f98381d20d046dfefa9d7cc48534a`，父提交为 `fed779fac693a4dfdcd77cf9764664e080da1154`。逐一核对了 151 项源文件摘要、补丁和独立审阅结果；当前工作区仍在 `main`，真实索引字节与发布前一致。本地收据为 `.artifacts/plan-continuation-20261212-publication-proposal/authorized-commit.json`。
- 已推送至 `codex/open-source-plan-18f401fd`。GitHub 确认草稿 PR 有 1 个提交、151 个变更文件。PR head 和远端分支均指向上述提交，PR 测试合并引用为 `6d9696f2a7d4cc7c4a32302b27b59b64e8f051d1`。北京时间 11:55 开始跟进第 40 次 CI 的第 1 次尝试；CARE 作业已因工作流的 PR 条件跳过。 [GitHub Actions 运行](https://github.com/Ninemilo/OpenVigil/actions/runs/48927792320)
- 已读取上述 PR 测试合并对象，其父提交分别为 `fed779fa` 和 `11bd0d03`，Git 树与冻结候选完全相同。五个真实依赖场景和汇总检查均已通过，汇总作业发布了第 1 次尝试的业务收据 `business-validation-48927792320-1`。前端、PostgreSQL、浏览器和真实跨层检查也已通过。 [业务汇总作业](https://github.com/Ninemilo/OpenVigil/actions/runs/48927792320/job/150486692336)

### 发布候选准备与恢复复核（2026-12-12）

- resume-3 第三回合确认同一阻塞再次出现：四处接收目录无新增或修改，六项公开 API 均成功返回且状态不变，无新增合格输入或可执行外部步骤，发布审批仍未收到。审计 external 目录 `external-acceptance-resume3-turn3-20261212T033329Z.json` SHA-256 `233a4bf0a12807d960fea5598a9a4030df25519b0f141354a73314d813a75a9e`。冻结 tree、151 文件、补丁、审阅结果和真实索引/HEAD 再次匹配，拟议分支仍不存在。当前及前一回合均为 `no_progress`，无活跃进程或作业等待依据，本轮三次原件和阻塞决定汇总为发布提案目录 `resume3-blocked-audit-3.json`。目标设为 blocked，原范围与全部外部验收条件保留，未再次询问相同审批或执行发布动作。
- resume-3 第二回合截至北京时间 11:31:39 的四个目录及六项公开托管状态仍未变化。审计 external 目录 `external-acceptance-resume3-turn2-20261212T033139Z.json` SHA-256 `bd711543563560f08fba29801c0f9cbeaf06b1c0399333e3affce5a6ab944a7e`。发布提案目录 `resume3-turn2-package-check.json` 及 `resume3-turn2-result.json` 记录冻结候选和审阅材料不变、发布审批未收到、真实索引和 HEAD 及现有工作保护通过。没有新增授权内实施步骤，本回合为 `no_progress`，目标 active，未执行发布动作或重复已通过测试。
- 再次恢复后的新轮次（resume-3）首次复核中，四个原件目录和六项公开托管状态均未变化。原件 external 目录 `external-acceptance-resume3-turn1-20261212T032859Z.json` SHA-256 `e3138cdf6790caa1a10512115fd8dfdb11342c9539af22941b25e1998d0dc6d7`。发布提案目录 `resume3-turn1-package-check.json` 及 `resume3-turn1-result.json` 核对冻结 tree、151 文件、补丁、审阅结果和真实索引/HEAD 均保持，当前回合为 `no_progress`。现有发布授权请求仍待明确答复，未重复询问，未执行提交、推送或 PR。上一轮阻塞记录保留，本轮计数重置为 1，目标 active。
- 本轮第三回合的四个接收目录及六项公开托管状态仍无变化，无新增合格原件或可执行外部步骤。审计 external 目录下 `external-acceptance-resume2-turn3-20261212T031734Z.json` SHA-256 `c1a5961bf56374d8eb56a982a6ba822b398b8a5d3a9b222d88c70ed1b0b3ffba`。发布提案目录 `resume2-turn3-package-check.json` 确认冻结 tree `5999d439…`、151 项源文件、补丁及审阅摘要保持，真实索引和 HEAD 未变，拟议分支仍不存在，尚无提交、推送或 PR。当前回合为 `no_progress`，无活跃进程或作业可作为等待依据。
- 发布提案已在前一回合一次性请求明确授权，本轮未重复询问，也未将自动 goal 继续消息当作答复。基于三个连续回合同一外部条件及授权缺失、无独立可执行步骤的审计结果，目标标记 blocked。本轮汇总为发布提案目录 `resume2-blocked-audit-3.json`，原目标范围及所有未完成门槛保留。
- 本轮第二回合截至北京时间 11:15:04 复核，四个原件目录和六项公开托管状态均未变化，无新增可执行外部步骤，发布授权仍未收到。外部原件 `external-acceptance-resume2-turn2-20261212T031504Z.json` SHA-256 `899d328f51019916c70ad27dbda1d104e61341326ad85c6dc37982112e4b3819` 位于审计 external 目录；发布提案目录的 `resume2-turn2-package-check.json` 确认 151 项文件、补丁和审阅摘要未变，真实索引、HEAD 和 153 项工作树保护通过，拟议分支仍不存在。本回合为 `no_progress`，目标 active；未把自动继续消息当作提交、推送或草稿 PR 的明确授权，也未重复请求同一审批。
- 本轮首次外部复核截至北京时间 11:03:28，四处原件目录仍无新增或变更，main、CI、CARE、保护环境和发布运行均未变化。审计 `.artifacts/plan-continuation-20261212-completion-audit/external/external-acceptance-resume2-turn1-20261212T030328Z.json` SHA-256 `c2dacd76f837919b1610d985260a6d7220ad3cd87c0a837903c74519625b912e`。本轮重新计算阻塞回合，不沿用上轮三次计数。
- 为推进实际候选的同提交托管 CI，已在独立 `GIT_INDEX_FILE` 中整理可审阅的发布提案。冻结 Git tree 为 `5999d43903796474368e3c20f0499309f2e99051`，包括当前 153 项已有修改中的 151 个文件，明确包含原有未提交内容；`CURRENT_STATUS.md` 和 `EXECUTION_PROGRESS.md` 两项本地控制记录继续保留在工作区。遵循仓库忽略规则，未强行纳入本地研究文档或验收制品。
- 补丁 `.artifacts/plan-continuation-20261212-publication-proposal/candidate.patch` 为 1,216,628 字节，SHA-256 `c3eaaade5015e95a5b37bd082fb5c01ac0921296a7d20e42e39975dc7852b6b9`。在第二个独立索引从基线应用补丁后重建为同一 Git tree，真实索引、HEAD 和 153 项工作树保护检查通过。仅生成本地 Git 对象与审阅制品，未创建提交、分支、推送或 PR。
- 本机 Windows 源码与 Git 存储的换行边界已逐项核对。269 份后端中 168 份与 Git blob 原字节相同，101 份仅有 CRLF/LF 差异，全部内容经换行归一后相同；151 项拟纳入文件也没有换行之外的内容差异。原 Windows 候选 `18f401fd…` 的原字节收据不能替代新 Git 提交的托管结果。
- 拟发布范围包括告警、弱网、AI 评测及关联 CI、OCR 标准镜像、历史 `0027` 质量制品修复、`0034`/`0035` 告警迁移、图谱性能、数据表交互和 Windows 本地进程归属工具。完整提案、151 项清单和草稿正文分别为本地 `publication-proposal/REVIEW.md`、`FILES.md`、`PR_BODY.md`。待明确授权后，拟为该冻结 tree 创建提交、发布 `codex/open-source-plan-18f401fd` 分支并创建指向 main 的草稿 PR。当前 [目标文件](EXECUTION_GOAL.md) 要求“不自动提交、推送、部署生产或无限调用付费模型”，尚未取得本次发布授权。
- 规范提案独立审阅完成，收据 `.artifacts/plan-continuation-20261212-publication-proposal/review.json` SHA-256 `e7006e82e66b65e8059ca263a57cb97caef26e218e8a4d5bd7db5a6c33c8f6d4`。151 项均为文本，未发现高置信密钥、生成制品或路径策略违规。最终批准前检查确认补丁可重建同 tree、全部拟纳入源文件摘要未变、真实暂存区原为零且仍未变，HEAD 与工作树保护通过。最终检查为同目录 `final-preapproval-check.json`，等待本次明确授权后才执行提交、推送与草稿 PR。

### 第三次恢复审计与外部阻塞（2026-12-12）

- 第三次审计的四个接收目录均无新增或变更，六个公开 API 请求均成功返回，main、CI、CARE、保护环境和发布状态均未变化，无新增合格原件或可执行外部步骤。审计 `.artifacts/plan-continuation-20261212-completion-audit/external/external-acceptance-check-20261212T024528Z.json` SHA-256 `730c6093c377abfe39d0141332f4ccf81f8d0c4d4abb966ba5e6557cb0e0d2e2`，前两次原件在同目录保留。当前 269 份源码、450 份构建及三份本机资格收据仍匹配，153 项现有工作及 HEAD、索引、根 `.env` 保护检查通过。
- 场站告警尚需责任方签核的范围、OEM 规则、实际旧版操作与时延基线、同事件双归档及绑定归档的班末 v2 快照。操作入口 [告警试点报告](backend/ALARM_PILOT.md)。
- 弱网工单尚需受管 Android/iOS 实机、真实弱网及挂起/容量/多设备试点原件和服务端账本对账。操作入口 [现场取证恢复试点](docs/runbooks/collection-performance.md#field-evidence-reconnect-pilot)。
- AI 尚需获批开发集和留出集、专家标签与事件血缘、发送声明、有限预算及实际供应商运行与账单。操作入口 [评测](backend/WORKFLOW_EVALUATION.md) 和 [专家评审](backend/WORKFLOW_EXPERT_REVIEW.md)。
- 发布尚需实际候选提交的发布授权、同提交托管七项检查、受控 CARE runner 及真实全量原件、受保护 `prepare` 的三类签名摘要、独立报告 ZIP，再执行同次准备的 `qualify`。当前 [目标文件](EXECUTION_GOAL.md) 禁止自动提交和推送，未执行远端写入。操作入口 [发布验收](docs/runbooks/release-acceptance.md#先准备镜像再执行验收)。
- 本次整体完成审计不通过。现有本机联合验收、OCR 原限额复验和阶段诊断仍保留原资格边界，首次 OCR 180 秒超时根因仍为 `UNCONFIRMED`。本次无新运行或测试，状态复核本身不记作实施进展。满足连续三次同一阻塞且无独立可执行步骤的条件，将目标设为 blocked；解锁相应输入或授权后再继续对应验收。
- 三次连续原件、交接复核及当前完整性检查汇总为 `.artifacts/plan-continuation-20261212-completion-audit/blocked-audit-3.json`，SHA-256 `a5d17b0ff7cf2900bf2aba7665255a5fbd8b96180bdfaf22c1c01417093d4294`。该记录保留完整目标、`goal_achieved=false` 和当前回合 `no_progress`，无活跃运行或托管作业被当作等待依据。

### 剩余验收复核与 OCR 阶段诊断（2026-12-12）

- 第二个恢复审计回合于北京时间 10:39:45 复核，四个接收目录无新增或变更，公开 GitHub 的 main、CI、CARE、保护环境和发布状态未变化。原件 `.artifacts/plan-continuation-20261212-completion-audit/external/external-acceptance-check-20261212T023945Z.json` SHA-256 `2aa48bbfc43babb091ac6d1d2e70558269e924c45073c0751f6addd620d2ee85`。当前 269 份源码、450 份构建和三份联合验收原件再次匹配，未重跑已通过负载。按原要求继续保留全部外部验收门槛，目标 active，未标记整体完成。
- 交接复核发现调研文档两段仍用“当前修订”指代历史全量后端与数据库补验。已按 `.artifacts/plan-continuation-20261125/authority-candidate-locked-reconciliation-20261125.json` 和 `authority-current-postgres-reconciliation-20261125.json` 明确改为历史候选 `2f711422…`，保留 48 项跳过、47 项补验和 P95 首轮/复测原始归属，不将这些结果计作最新 `18f401fd…` 的全量或 47 项补验。最新候选仍须通过同提交托管 CI 及原发布门槛；本轮未改生产源码。
- 五步及 15 行验收的只读交接复核确认，现有告警、实机、专家与供应商和两阶段发布均有具体可审入口；当前授权内无新增独立本机实施或交接步骤。剩余分别依赖真实基线和签核归档、受管实机、获批留出集与专家和预算，或候选发布授权及同提交托管 CI、CARE 和受保护发布。审阅 `.artifacts/plan-continuation-20261212-completion-audit/remaining-handoff-review-2.json` SHA-256 `0a0ab7a54b3d3c47a4478084e6c531bc57f92fdc868c9fcde170c3d32ffd060b`，本轮审计汇总 `result-followup-2.json`。未以可选重复本机全量回归替代托管要求，未将仍缺的外部验收标为完成。
- 目标恢复后按原五步实施顺序和 15 项验收行重新核对。北京时间 10:26:34，四个外部原件目录仍为 19、10、2593、136 个文件，较前次核对均无新增或改写，未接收新的合格场站、受管设备、专家与供应商材料。GitHub `main` 仍为 `fed779fac693…`，同提交 CI `45388095949` 失败，CARE `138424230030` 未获 runner，保护环境和发布运行记录为零。外部审计原件 `.artifacts/plan-continuation-20261212-completion-audit/external/external-acceptance-check-20261212T022634Z.json` SHA-256 `2c6eee0b3e31990eebd876c917a1cb04e0b68f8a7e50561c730d8ed3a3dbfeb5`。本次为恢复目标后的首次外部阻塞复核，目标保持 active，未标记整体完成。
- 已保存本轮 153 个已有修改或新增文件、HEAD、Git index、根 `.env` 与冻结候选摘要，原件在同目录 `worktree-before.json`。本机上一阶段联合验收原件保留。历史 OCR 超时日志只显示等待解析子进程结束，尚不能定位模型校验、依赖导入、模型初始化或转换阶段；准备一次同镜像、同输入、原限额及禁网条件下的只读计时诊断，不将诊断结果替代联合验收。
- 10:32:15–10:33:34 唯一一次隔离诊断实际退出 0，总耗时 78.367 秒。仍使用文档清单 `cae9ed3f…`、原 ZIP、只读浅层挂载、2 CPU、3 GiB、禁网和原解析 180 秒。计时仅在诊断进程内包装，原源码及限定读取逻辑保持，解析结果继续与原候选核对。外层 300 秒诊断看门狗未触发，专属容器及暂存已清理。原件 `ocr/diagnostic-run-terminal-and-cleanup.json` 位于本轮审计目录，诊断不替代原本机联合验收。
- 本次阶段计时已独立解析并确认全部开始标记有对应结束、无 error 标记。解析子进程 54.669 秒，`convert_pdf` 51.747 秒；其中 converter 转换 35.085 秒，包含 pipeline 获取与初始化 13.968 秒。子进程模型校验 8.445 秒、Docling 基础模块导入 7.128 秒，父进程两次模型复核合计 11.675 秒。上述为嵌套区间，不能简单相加。本次未复现原 180 秒超时，历史根因继续为 `UNCONFIRMED`，未据此提高时限、削弱断言或改写首次失败。阶段原件 `ocr/phase-durations-root.json`，原始标记与结果在 `ocr/diagnostic-run-1/staged-archive-ocr.log`。
- 诊断最终独立审阅通过，40 个阶段标记全部配对，解析及期望与原运行一致，原 OCI、应用及联合资格收据摘要未变。审阅 `ocr/review/final-diagnostic-review.json` SHA-256 `c66a82a9d8dbdd10802a07ee589f4ec944deb93a2668878a4a33adda802f349c`。最终工作树保护检查全部通过，仍保留 153 项已有工作及 HEAD、索引、根 `.env`，本轮只更新状态文档和本地诊断制品。本轮总审计收据 `.artifacts/plan-continuation-20261212-completion-audit/result.json` 记录 `goal_achieved=false`，目标保持 active，外部缺件按原验收条件保留。

### 经授权重启引擎后的镜像联合验收（2026-12-12）

状态：`LOCAL_VERIFIED_WITH_OCR_RECHECK`。两个 Worker、TLS、CARE、OCR 及本机联合验收通过，保留 OCR 首轮 180 秒超时与原限额复验通过的分别记录，超时根因仍未确认。本轮未修改生产源码，已有工作树、索引及根 `.env` 保留。最终总收据 `.artifacts/plan-continuation-20261212-oci-restart/terminal-local-acceptance.json` SHA-256 `0fd58a92265c938c5e4d29b2c02e5c630108e99ae168e40a4fec8995e8e7c771`。现场、受管设备、专家与真实供应商、同提交托管 CI 和受保护发布仍为 `EXTERNAL_PENDING`。

- 用户明确授权重启 Docker Desktop 引擎，继续两个 Worker、TLS 和 OCR 的联合验收。重启前保存 153 个已有修改或新增文件的摘要，以及 HEAD、Git index、根 `.env` 和候选清单摘要，原件 `.artifacts/plan-continuation-20261212-oci-restart/worktree-before.json`。当前候选仍为 `18f401fd…`，API 清单仍为 `sha256:d885ab0bb5e4261d7893e0a39d4259a79400b021474d0c5e364e01d227f85596`。已发起有界的标准 Desktop 重启命令，等待实际结果，联合验收尚未通过。
- 普通 `docker desktop restart --timeout 60` 因旧 Desktop 进程未退出而失败，退出 1，原日志保存在本轮目录。随后在同一授权范围内执行标准 `desktop stop --force --timeout 60` 和 `desktop start --timeout 60`，均退出 0。09:38:51 标准 `desktop-linux` 的 Docker info 用时 6.735 秒返回，Linux 引擎 ID 仍为 `8043c9ed-692b-4194-a7f9-8f3e4968ff40`，Docker 29.6.2，15 个容器运行。重启、停止、启动及引擎结果均分别留存，开始按原 45 秒上限复核启动确认和 `retry-1` 镜像运行验收。
- 重启后独占 Redis 启动确认预检在 0.781 秒内退出 0，实际容器为 running，原 45 秒门槛通过，精确归属容器已清理且查询不存在。原件 `.artifacts/plan-continuation-20261203-intake-oci/dec12-oci-retry-1/startup-45s.json`。09:40:08 开始标准 Windows 管道上的四阶段 `retry-1`，不使用先前临时原生转发，不改原断言与超时，首轮失败和中断原件保留。
- `retry-1` 的标准 API 运行探针、269 份镜像内安装源码及迁移文件核对通过，结构 Worker 完成标准构建并开始运行探针。原始日志分别在原 bundle 的 `oci-layout-verification-retry-1/`，本阶段的两个 Worker 及联合收据仍待实际终态。
- 结构 Worker 的标准构建、实际模态探针、269 份安装源码及迁移核对通过，镜像清单 `sha256:8cbfedec66bfd8434303bbe98c4cb28d6783b3c1a4fcd60fac2e6cfa80d61d30`。运行原件 `oci-layout-verification-retry-1/structural-runtime.json` SHA-256 `088393dcf5a8a99e8425ed252c0fef73a8cc162cc5589b263fb8d56d46f7114d`。合成 0.5 Hz 和平直数据拒绝用例通过，现场精度资格仍未验证。文档 Worker 继续使用原标准 Dockerfile 构建。
- 文档 Worker 按原 canonical Dockerfile 完成锁定依赖、应用 wheel 和标准镜像构建，清单 `sha256:cae9ed3fa9affa9d219fadea91759c906b244522fe782dfff2f800219ad7faa4`。实际 OCR 运行、269 份镜像内安装源码和迁移核对通过，运行原件 `oci-layout-verification-retry-1/document-runtime.json` SHA-256 `35fb3e59084c925cb0df0f5311d27b2b90e460a55efb66eb031fbda6849d965b`。两个 Worker 均使用当前同一不可变 API 父清单，继续 CARE、TLS 和正式 OCR 输入包的联合验证。
- 09:56:35 标准三镜像阶段实际退出 0，`oci-layout-verification-retry-1/result.json` SHA-256 `7b82c136be39e44ecc80d0c1c1e930afa98f5ea18a1d9f6fd8cb7645bfdbd570`，状态为 `local_artifacts_verified`，`document_build_mode=canonical`。同链 CARE 的断点恢复和幂等重放原探针通过，CARE 归档 SHA-256 `a1da2f55bd7f906fc1e4134c2ff5f94e805c0c6c81ac143591783bdbb81637ae`。控制器随后开始标准 TLS 演练，联合验收仍待 TLS、OCR 正式输入包和最终收据。
- 09:58:03 TLS 阶段实际退出 0。原件 `ov-local-tls-1797040595-8bbe97/result.json` SHA-256 `19dd15baaf91d473739351f5fe84528c9c795c6543687b1f9ff171a6e4459787`，绑定收据 `candidate-artifacts-and-readiness-retry-1.json` SHA-256 `c9d64d23ba54c9bd3f9caa6424313bf3a31e461d86229deaf7ad740d4653f0fe`。同一 API 镜像在四项真实 TLS 依赖下迁移至 `0035`，Redis 断开与恢复时 readiness 为 200→503→200，health 始终为 200，供应商调用为零，11 项临时资源清理全部通过。继续同一文档镜像的正式 OCR 输入包禁网重放及最终收据。
- 10:01:30，`retry-1` 的正式 OCR 输入包重放实际退出 1，原解析子进程的 `PARSE_TIMEOUT_SECONDS=180` 触发 `TimeoutError`。未修改时限、2 CPU、3 GiB 内存或禁网条件。完整失败日志 `ocr-input-proof-retry-1/staged-archive-ocr.log` SHA-256 `750b9b22c2bd258f5cac558c9480b15f667fb77cd73188d0fb8fe9f2ae15f606`，暂存目录已清理，控制器退出 1，最终联合收据未执行。三镜像与 TLS 已通过原件继续保留，正在核对运行资源和挂载条件，尚不将超时定性为环境问题。
- OCR 重检仅分离输出目录为 `ocr-input-proof-retry-1-recheck-1`，继续读取原 `retry-1` 的成功 Worker/TLS 原件。最终汇总副本仅跟随该 OCR 路径，不重跑已经通过的阶段。两份副本各仅一处路径字面量变化，恢复路径后 AST 与原驱动相同，原解析 180 秒、2 CPU、3 GiB、禁网及所有内容断言均保持。来源与精确差异 `dec12-oci-retry-1/ocr-recheck-1-provenance.json` SHA-256 `eaa32498e2208a110e74d6b0f97eb86c404d94642ff24e2eea6cfdb4c9bc5f06`，独立审阅 `.artifacts/plan-continuation-20261212-oci-restart/review/ocr-recheck-adapter-review.json` SHA-256 `7dd782385536d0f239338afba8e2592adf4c7c4ce1aa7ba6f7e81fee2c25259a`。
- 10:07:34 OCR 原限额重检退出 0，10:07:35 镜像汇总退出 0，重检控制器实际退出 0。重检读取 416,280,649 字节的原 ZIP，校验 13 个文件及 10 个模型文件，在同一文档清单、禁网、2 CPU、3 GiB 和原 180 秒解析限额下重放，解析及期望摘要与原候选探针一致，暂存已清理。`ocr-input-proof-retry-1-recheck-1/result.json` SHA-256 `eec96ed940348d846884e473df5344c955096d549dd3f16e0cb8fbb9d9da31a2`。首轮超时根因尚未确认，保留为实际失败，未改记为首轮通过。
- 当前候选三镜像联合收据 `.artifacts/plan-continuation-20261203-intake-oci/oci-verified-retry-1.json` SHA-256 `0cd8001663b254f978be80d47bbf8bed9e7e2c85388649afe2044a70302421c5`。应用与镜像总核对脚本实际退出 0，生成 `.artifacts/plan-continuation-20261203-intake-and-field/local-acceptance-retry-1.json` SHA-256 `4a1b806bac86e7220ae3b9b236e9d661333946ae0a01cd2cf968bac023012d39`，绑定当前源码、生产构建、原始测试、五项业务与镜像联合收据。独立闭包及最终工作树保护核对继续，远端 CI、受保护发布、实际设备和专家等外部验收仍为 `EXTERNAL_PENDING`。
- 独立闭包核对实际退出 0，核对三镜像各 269 份源码及迁移、同一 API 父清单、TLS 六项响应与 11 项清理、CARE、OCR 原探针及重放解析等值、30 份应用原件，并明确选用 OCR `recheck-1` 和保留首次失败。收据 `.artifacts/plan-continuation-20261212-oci-restart/review/joint-acceptance-review.json` SHA-256 `53b69c4714a1b5e948651d68a918a1140c78121c18a46512fc6e756a48d426ad`。
- 本轮终态与实时清理检查退出 0，`dec12-oci-retry-1/verified-terminal-and-cleanup.json` SHA-256 `3e0cce151a6c3b417fa6f47f66febaaf1836c870531d7cb5e419b0af5c2a69ed`。本任务 TLS、CARE、启动预检和 OCR 的容器、网络、卷、暂存、配置及驱动进程均已释放，镜像和原始日志保留。原有 15 个运行容器 ID 均仍在，另观察到两个非本任务运行容器，未操作。首次全引擎集合相等检查退出 2 的原件保留，未为凑数量停止其他项目。
- 本轮两个 Worker、TLS、CARE、OCR 及本机联合验收为 `LOCAL_VERIFIED_WITH_OCR_RECHECK`。已有 153 个修改或新增文件的非状态文档内容、HEAD、Git index、根 `.env` 和冻结候选均核对未变，未提交或推送。OCR 首轮 180 秒超时根因仍未确认，实际场站、受管设备、专家与真实供应商、同提交托管 CI 和受保护发布继续保留各自的外部验收条件。

### 弱网原件授权、试点原件解析与发布交接（2026-12-03）

- 在上一个生产构建的 Chromium 中，延迟 IndexedDB 原件读取的结果交付，在这段时间撤销同账号对工单的范围授权。旧流程仍向隔离的上传夹具发起一次 PUT，原 JUnit 为 `.artifacts/plan-continuation-20261203-intake-and-field/field-scope-red.xml`。调整为先读原件和更新租约，再核对当前权限；发 PUT 前同步检查最近一次持久化的租约有效期。锁定 Node 的弱网命令和试点测试 47 项通过，含租约被接管、预签失效和原完成键重试。新生产构建及浏览器复验进行中。
- 新生产构建下，预签延迟与本机原件读取延迟两种撤权回归均通过。撤权期间零上传和零完成请求，原件、测量和冻结键保留。授权恢复后使用原键提交一次。红绿 JUnit SHA-256 分别为 `2e7dac5bc82668c3f6148fad90894576d4ff878a21adfcfeeaf4ea7ab0bea021` 与 `b4f008394c0529118866da89411115a44015577eb04ea19d3213588eef6278a5`。全量 Node 365 项、包体、TypeScript、ESLint 和格式检查通过，两个浏览器全量复验已启动。
- 在真实比较 CLI 中复现同一 `run.json` 的原件和逐字节副本均被认作正式供应商配对。现在两侧运行摘要必须不同，重复原件以 `duplicate_run_report` 标识并使 `paired_bound=false`，继续逐侧展示收据绑定、发送声明及描述性结果。不同原件可使用同一个获批发送声明。锁定评测、留出集、评分、专家与执行收据 219 项通过，零失败和跳过，外部供应商调用为零。红绿证据 `.artifacts/ai-distinct-pair-before.xml` 和 `ai-distinct-pair-after.xml`，绿测 SHA-256 `502e9e6d46b526d9dcc76c7ecfcfabeea0baaf9398f874b7070cddb6548b01f8`。
- 新增预检前，独立发布 ZIP 可以携带带冒号的时间戳文件名并通过路径检查，随后由流水线锁定的上传组件拒绝。现于解包前检查上传组件禁止的九个路径字符，普通 Unicode、空格和文件名中间的点仍可使用。九个红测实际抵达原解包路径。锁定环境 227 项发布测试和最终 14 项定向测试通过，零失败及跳过。收据 `.artifacts/release-evidence-path-characters-a61a4110/{red,green,focused}.xml`，全组通过 SHA-256 `8981d134c39ce1bfb45a6c22ed1bcd96b69c9b15e3a5a0b43c7241c53f26f1bd`。北京时间 02:48 四个接收目录及 GitHub 托管状态无变化。 [锁定上传组件](https://github.com/actions/upload-artifact/blob/ea165f8d65b6e75b540449e92b4886f43607fa02/dist/upload/index.js)
- 告警试点 CLI 原先接受原始摘要匹配、但 `candidate.group_ids` 重复且值不一致的班末签核，并产出正式报告。现按原字节先核对签核 SHA-256，再递归拒绝重复字段并按原契约校验。事件集与两侧快照同样拒绝重复字段，四类歧义输入均退出 2 且不写报告。锁定告警三套件 24 项通过，零跳过。红绿 JUnit 分别为 `.artifacts/alarm-pilot-duplicate-json-red-20261203.xml` 与 `alarm-pilot-duplicate-json-final-20261203.xml`，绿测 SHA-256 `87d20cb1ed98149c61afed0f1059c4f56f31ef63377e92b669a4e4fd90b2dd40`。
- 新候选 `18f401fd4d672b3e3bf711fc42962a83952ca00ae9685ae4fe4956170dd4ca7a` 已冻结，含 269 个后端源码、450 个生产构建文件。`.artifacts/plan-continuation-20261203-intake-and-field/candidate.json` SHA-256 `6c7303f27c8436b90dc11c3c9184e9328ba5037ee093dbac701d1da20dbd2036`。发布 ZIP 脚本单独通过校验，位于应用镜像上下文之外。继续同候选标准浏览器、真实依赖及镜像复验。
- 全部 398 项 AI 工作流评测与 269 个后端源码的 mypy 检查通过。工作流 JUnit `.artifacts/plan-continuation-20261203-intake-and-field/full-workflow-eval.xml` 的 SHA-256 为 `f51a68a96f13f4092bd5ab102138323f3c8a8c3a9f9985da732f45d21ade73f9`，零失败或跳过。标准镜像的 319 个上下文输入已与同候选核对，源上下文 SHA-256 为 `13a9d49e0f7b6174a344273dda846eec3fc375c0a9cae439e13d1bc45366859c`。
- 12 月 9 日恢复后，核对 12 月 3 日完成的 127 项 Chromium 和 18 项 Windows 持久 WebKit 原始报告，均零失败、错误、跳过或重试。450 个浏览器构建文件逐项匹配当前冻结清单，收据记录监听和临时浏览器配置均为零。`browser-acceptance/chromium.xml` SHA-256 `50767175e379641acb0a796d03288cb3f4fdaa187e66e6ca64bb178e5f6c0f8c`，`webkit.xml` SHA-256 `664680ab4f35d7e69cc9b6b936605677bf81932c52c89aaba5be4f4554ec0961`，`process-result.json` SHA-256 `e813c6b970cca5f2d220b4820cc862f2dad71e82bad3c5caba724f5d8d6e04ef`。当日同候选本机业务与 OCI 尚无运行报告，已开始检查隔离 Docker Desktop 引擎以完成复验。
- 12 月 9 日 16:40 复核约定接收目录，未见新的场站授权与实际回放、受管实机、获批留出集或真实供应商和专家收据。GitHub `main` 仍为 `fed779fac693`，同提交 CI `45388095949` 失败，CARE 未获 runner，受保护环境及发布流程运行均为零。确认本机 Linux 引擎可用后，16:39 已启动同候选隔离维护联测，OCI 等待结构场景的独占时段结束。 [CI 记录](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949) · [发布流程](https://github.com/Ninemilo/OpenVigil/actions/workflows/release.yml)
- 12 月 9 日 16:41，WT-023 维护场景同候选通过，独立回读核对持久化证据及五份对象原件，隔离资源清理通过。原件 `.artifacts/business-e2e/20261209083938-b0bb2a/report.json`，SHA-256 `27caa9ef1c213bca140926ed778bb5c9f94faca29b4c495fdb38a3d652e533c8`，浏览器 JUnit `50c1fdc236bbab5268ae55e9499dc7a82437ef744dd2dde510390f5f598ab789`。独占普通结构场景已启动。
- 12 月 9 日 16:45，普通结构保持原时限和断言首轮通过，核对七份对象原件及清理。原件 `.artifacts/business-e2e/20261209084220-ec72ed/report.json`，SHA-256 `4b2e0369044472a2cab772e5115fb96fe736bb48ab282afadba2ffe84d3168e6`，浏览器 JUnit `4f1f00648dd29d63a02d24cbd139b896410b8366183d8987c3fa935f2206bcba`。17:03 开始剩余三项业务联测和标准 API 镜像重建，保持同一候选清单。
- 12 月 12 日恢复后收取 12 月 9 日五场景控制器退出码 0，逐项用原核验入口重读报告、JUnit 和持久化证据。维护、普通结构、结构模态、结构权限和文档分别核对 5、7、34、3、2 份对象，共 51 份，同候选 269 个源码与 450 个构建文件仍匹配。矩阵 `.artifacts/plan-continuation-20261203-intake-and-field/business-matrix/result.json` SHA-256 `44268018988cf83fcd4751f654b64db5034d0ab5d7ff090eaf432226283abcc6`。本机实时资源清理检查及两个标准 Worker 的运行复验继续执行。
- 12 月 9 日标准 API 已完成构建、可移植导出和 OCI 原件校验，清单摘要 `sha256:d885ab0bb5e4261d7893e0a39d4259a79400b021474d0c5e364e01d227f85596`。原构建收据 `.artifacts/plan-continuation-20261203-intake-oci/local-linux-bundle-20261209090300-5d6f3b/result.json` SHA-256 `97a1183a3f7f7d492ef32bf536f49d03c688e8b79011c091724ca7e0733b59ee`。后续两个 Worker 与 TLS、OCR 探针绑定该不可变镜像。
- 12 月 12 日 08:52–08:56，四个约定接收目录及公开 GitHub 状态与上次核对一致。五步实施顺序和三张验收表的逐项复核确认，真实班次的旧版操作步骤与确认时延基线仍待取证。既有合成归档证明三种模式的 Mission 和分析派发为 3、3、1，现场操作收益须另据原件计算。本机 30 个历史环回端口均无监听，Docker API 查询暂未返回，实时容器、网络和卷核对及镜像运行探针等待引擎恢复响应。
- 12 月 12 日 09:02，原生 Linux 引擎响应正常，Windows 转发入口仍卡住。以当前用户专用的任务临时命名管道连接同一引擎，标准 Docker CLI 返回的引擎 ID 与原生 API 一致。原清理脚本经该通道复核五个隔离项目，容器、网络、卷均为零，30 个环回端口均已释放。清理收据 `business-matrix/live-cleanup.json` SHA-256 `c2f4020d35692baf13d5420818a4416c10b59f9b5a4732010dc3b15c7d90edc0`。镜像运行验证继续使用同一冻结候选与不可变 API 清单。
- 临时通道的原件挂载探针已返回退出码 0，并核对 Windows 文件与原生 Linux 挂载路径的字节相同。直接原生探针也实际启动、退出 0 并自动清理。Docker 的启动确认存在明显延迟，已开始原 Worker 串行验证，保持实际退出码和完整运行断言。运行日志在 `.artifacts/plan-continuation-20261203-intake-oci/dec12-oci-transport/`，本阶段资格继续等待控制器终态。
- 12 月 12 日 09:20，代表 TLS 启动条件的独占 Redis 探针已由引擎实际启动，客户端却在原演练的 45 秒期限内未收到启动确认并退出 124。探针按精确归属清理，未延长时限或修改生产代码。环境阻塞收据 `dec12-oci-transport/environment-blocked-tls.json` SHA-256 `113c3c5c2f80d591b68e8c5d9752b5bbe963b0833c81c4a9d970ce67e14d2ed0`，核对同候选 269 个源码、450 个构建和 319 个实时及暂存 OCI 输入。重启同一 Docker Desktop 引擎会影响其他项目容器，已依据 AGENTS.md 第 1 节请求授权，尚未重启。
- 12 月 12 日 09:21，保存应用与真实依赖的独立收据 `.artifacts/plan-continuation-20261203-intake-and-field/application-acceptance-dec12.json`，SHA-256 `6434ce7229a8b831d9182a323f11d4134c89d4cc705f4cffea8ce50cf9178b5d`。该收据重新核对当前源码及生产构建、两类浏览器、365 项 Node、24 项告警、398 项 AI 工作流、227 项发布与 14 项最终定向、五项业务及清理原件。镜像 TLS、OCR 联合验证明确为 `BLOCKED_LOCAL_DOCKER_START_ACK`，外部验收为 `EXTERNAL_PENDING`，未生成完整 OCI 总验收通过结论。
- 12 月 12 日 09:27，标准 Worker 控制器在等待 API 安装迁移探针返回时安全中断，实际退出码 1，保留已通过的镜像内 269 份源码核对原件。终态收据 `.artifacts/plan-continuation-20261203-intake-oci/dec12-oci-transport/local-oci-interruption-and-cleanup.json` SHA-256 `0409d5c295cf9cf64c3089f178efca7c147520fe2cc6213a0b32aaa6aa8cabab`。本任务精确名称、ID 和标签归属的容器均为零，客户端和转发进程已退出，三个临时私有管道关闭，临时 Docker 配置移除。其他 15 个运行容器的完整 ID 集合摘要前后一致，未重启引擎。
- 本轮剩余条件为 `BLOCKED_LOCAL_DOCKER_START_ACK` 与 `BLOCKED_EXTERNAL_ACCEPTANCE`。场站、受管实机、专家与真实供应商、同提交托管 CI 和受保护发布的缺件在 12 月 3 日、9 日、12 日复核中持续存在。已有软件、五项真实依赖和部分镜像验证原件均保留，待引擎响应恢复及相应外部证据到齐后继续。29 个正式源码目录本日全部确认存在，目录检查收据 `application-acceptance-dec12.json` 同目录的 `reference-presence-dec12.json`，未刷新下载快照或执行上游源码。

### 图谱读取、告警规则版本和外部验收输入（2026-12-03）

- 回看上一候选普通结构首轮图谱超时后，用实际生产构建复现工作区单次加载向 `/summary` 和 `/entities/{id}/subgraph` 发出两次后端请求。两条路径均独立核对当前授权和工程原件。调整为同一次审计请求取子图与摘要，复用当次已核对的作用域和原件证明。保留原单独读取接口及图谱期限。红测原件 `.artifacts/plan-continuation-20261203-graph-read/frontend-fanout-red.log` 与 `backend-red.xml`，开始生产构建和定向回归。
- 受保护验收 ZIP 原先可通过解包和门禁，却会在默认 GitHub 制品上传时丢失点号开头的原件路径。用原始 DAST 响应的合成示例复现重新下载后的缺件失败。暂存阶段在提取前拒绝 `reports/` 和 `artifacts/` 内点号开头的路径段，并提示用可见路径归档，在元数据保留原路径。四个红测确认原先放行的情况，锁定环境 218 项发布测试复验全部通过，零失败及跳过。收据 `.artifacts/release-evidence-visible-paths-16b99c56/junit.xml`，SHA-256 `fa85268471b9d0a564b9d7cd65f4368b6dc80f2142c8d61f656eed806b9e03b0`。北京时间 01:45 核对约定接收目录与公开 GitHub，外部材料及托管状态无变化。
- 图谱生产构建单次读取回归通过，覆盖一条带委托的请求及审计失败时返回纯错误。Node 全量 365 项通过，零失败及跳过，覆盖达到既有门槛。TypeScript、ESLint、包体、架构事实和格式检查通过。Node 日志 `.artifacts/plan-continuation-20261203-graph-read/node-coverage.log`，SHA-256 `b1bc8a45151cceb4055e4d7570032e13a567432cc0cdb9744acf31b6ff3d7cb9`。
- FastAPI 结构回归通过当次核对一次原件、摘要和子图均有同一工程主张，以及撤去目标机组授权后拒绝该读取。新应用候选 `08bca775b7c9f2dccab27838b80ba89248b626d55525c32fc0d9b18d9c1334fa` 已冻结，包含 269 个后端源码和 450 个生产构建文件。清单 `.artifacts/plan-continuation-20261203-graph-read/candidate.json`，SHA-256 `dd5640f1b308eadfe68f6edd1b4064a68eb54c530a134d65073a7efabded6903`。全量浏览器已开始，继续定向后端验证和本机依赖复测。
- AI 评测父进程原先会把重复预算键按最后值冻结，并可能舍入 JSON 数值。现以严格十进制读取，在创建输出目录和启动子进程前核对费率与预算，冻结原文件字节并由子进程再次核对两份摘要。锁定定向 145 项全部通过，零跳过，未调用供应商。红绿 JUnit 分别为 `.artifacts/ai-provider-cost-freeze-before.xml` 和 `.artifacts/ai-provider-cost-freeze-after.xml`，绿测 SHA-256 `6aa248e87da1695ff4145e43b94744e36f859a7e6a39b1e329be67f3cebbc8e1`。
- 后端图谱组合首轮 50 项中 49 项通过，既有撤回竞态用例在进入对象核对前被 SQLite 测试审计接收端以 `READ_AUDIT_UNAVAILABLE` 拒绝。源文件及断言不变单独复验通过。首轮 JUnit `backend-graph-green.xml` 的 SHA-256 为 `72942ebf7ecdfb31cb0097193c4a31e652bbd22e3076ef20875987707e97ec91`，相同用例的定向复验 `graph-withdraw-recheck.xml` 为 `862226e00970135d36439649014ccfcda081053b29c66746446739bdb44fca79`，均在 `.artifacts/plan-continuation-20261203-graph-read/`。
- 告警摄取原先允许先保存 `pilot-v1` 的未归组判定，再用改过阈值的同版本创建首组。现按场站、机组、模式和版本核对已有分组与未归组规则快照，再落下按当前策略作出的决定。已归属历史组的成员仍使用原冻结规则。三项红测均先复现拒绝缺失。原告警对照的历史冲突改用已落盘快照模拟，保留原对照断言。锁定 SQLite 回归 24 项、固定摘要 PostgreSQL/TimescaleDB 告警契约 5 项全部通过，零跳过，外部数据库及环回端口已释放。相关收据为 `.artifacts/alarm-rule-version-freeze-final-20261203.xml` 和 `.artifacts/plan-continuation-20261125/postgres-alarm-rule-version-freeze-20261203/result.json`。
- 在另一个隔离 PostgreSQL/TimescaleDB 中增加同版规则负例，确认仅有未归组快照时也会拒绝原版本阈值的改写，且没有新摄取回执或活跃组。原配对契约的唯一用例通过，无跳过，迁移与隔离资源清理通过。收据 `.artifacts/plan-continuation-20261125/postgres-alarm-unassigned-drift-negative-20261203/result.json`，SHA-256 `98134c7cb7b2a6a46f682d9b870767f5fd0895f93d3dec159a8a1bafaaf1a1b3`。
- 全部 396 项 AI 工作流评测测试通过，零失败及跳过。JUnit `.artifacts/plan-continuation-20261203-graph-read/full-workflow-eval.xml`，SHA-256 `6fc340191f1dca44ef3b4c38374aa1be49d778c7f7cbaf5865f3fd2ed6184498`。同一候选 269 个后端源码全部通过 mypy。
- 发布 ZIP 的最终提示文案和同一组 218 项测试复验通过，零失败及跳过。JUnit `.artifacts/plan-continuation-20261203-graph-read/release-final.xml`，SHA-256 `fff9e862ac8998771ae4c1aee3059c4607ece73f1029d8e51eb59b4f9885b81b`。同候选标准 Chromium 126 项全部通过，JUnit `browser-acceptance/chromium.xml` 的 SHA-256 为 `b7344df56df1e4b141077a2457031ce0d7daeb18cb14a0ce2ac8294a2fbcd266`。Windows 持久 WebKit 在同一构建上继续验收。
- 同候选 Windows 持久 WebKit 弱网 17 项全部通过，两个浏览器均零失败、错误、跳过和重试。WebKit JUnit 的 SHA-256 为 `dc2bc4bacfe75c5a6e014ecc159379064d6f0f99079247fcb7dee655d4c6fa2f`。`browser-acceptance/process-result.json` 确认 450 个构建文件相符，监听和持久配置均为零。普通结构真实依赖联测可在隔离时段启动。
- 新候选普通结构真实依赖联测在隔离时段首轮通过，沿用原场景时限和断言，核对 7 份对象原件及隔离资源。报告 `.artifacts/business-e2e/20261202180641-02d399/report.json`，SHA-256 `c6cc7a1c390c0ef57fb9bbde739a8e99cec7ca165e1d18626379a4073b9796c6`，浏览器 JUnit SHA-256 `8fbf5f34848de838b1e11730985535687716dfaa3fd15a2df157bee7a0e3a9da`。上一候选的超时原件继续保留。
- 同候选 WT-023 维护场景通过，核对 5 份 MinIO 对象和隔离清理。报告 `.artifacts/business-e2e/20261202181009-c92d84/report.json`，SHA-256 `872ee1782fc035e528b9c0ac47429ae9cff2477ddd47b72bf81dacefde651c3f`，浏览器 JUnit SHA-256 `233e34b3b95c9996913a59ef54be0ff902b7c3288c50354064788fd9bc0171ce`。标准 API 镜像开始用同候选的 319 个 OCI 输入重建。
- 标准 API 镜像及可移植 OCI 归档已构建并通过清单、配置和层校验，镜像摘要 `sha256:bd5327a968db6b2d045cf8cff4532d104325347efcd830c2826c37cd3409578c`。构建收据 `.artifacts/plan-continuation-20261203-graph-rule-oci/local-linux-bundle-20261202181113-0b1ad5/result.json`，SHA-256 `5a551add005424c7f5a6b564b87ae0ab80bca1ea6ac0938ae07b9611c643be7a`。两个 Worker 使用该不可变 API 父摘要，随后完成运行复验。
- 同候选 30 窗结构模态场景首轮通过，按真实时钟验证复测交接边界并核对 34 份对象原件。原报告 `.artifacts/business-e2e/20261202181555-bdaaef/report.json`，SHA-256 `c0cdc55c37b008d2efe200e6022aa1afdc11033a818d36e776792b6b1643cfc5`。普通结构、WT-023 维护和结构模态已核对 46 份原件，继续验证结构权限与文档 OCR。
- 结构权限场景首轮通过，核对 3 份对象原件及权限和依赖恢复证据。本机 4/5 项已完成，累计核对 49 份原件。报告 `.artifacts/business-e2e/20261202182632-d531f8/report.json`，SHA-256 `84ee8d25bce0172da39506a390d47cccea0ed7cd166d7ecdd55bb431aabb50df`。同候选文档 OCR 场景已开始。
- 文档 OCR 首轮通过，核对两份原件以及索引、数值复核与失败输入隔离。原报告 `.artifacts/business-e2e/20261202183002-d4980a/report.json`，SHA-256 `aca76d40bf491041c54c98785663b867b8978dc696ab7f0b70c012edde485a7d`。同候选五个本机真实依赖场景全部首轮通过，核对 51 份原件。矩阵 `business-matrix/result.json` 的 SHA-256 为 `cc86a0557b93141fac2b9a989768aa6278cefda1e499a9d51e36d32eb3ee964a`。同目录 `live-cleanup.json` 的 SHA-256 为 `0c484cf57889a72193993a2468dd37b7ebf5e322e95af331d115b4dcb74eedf4`，确认没有残留容器、网络、卷或监听，核对 30 个环回端口分配。上一候选图谱超时报告摘要保持一致。
- 北京时间 02:35 再次只读核对四个约定接收目录及公开 GitHub，仍无新增现场、受管实机、专家或真实供应商证据。托管 `main` 仍为 `fed779fac693`，最新 CI 失败，CARE 未分配 runner，受保护发布尚待配置及运行。 [CI 记录](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949) · [发布流程](https://github.com/Ninemilo/OpenVigil/actions/workflows/release.yml)
- 标准结构 Worker 构建和模态运行探针通过，镜像摘要 `sha256:c72ca7d2077aee5efa70da8961364172db229991de5fa4a57181fe8264258dc4`。API 和结构镜像均已核对安装的 269 份 Python 源码及 `0027` 迁移原件。文档 Worker 正在同一标准 API 父摘要上构建。
- 标准文档 Worker 镜像构建及运行探针通过，摘要 `sha256:e4a64ebeb0e95cf4c7358fc0b107672cde83f58008d56f23fb547cb5917f9f2f`。三镜像均匹配当前 269 份源码及 `0027`，API 镜像中的 CARE 断点续跑、幂等重放及清理通过。`oci-layout-verification/result.json` 的 SHA-256 为 `7818cf80152f2cb24990f22de210738984910fb25b804240c486f900e0ca42d5`。继续验证同镜像 TLS/Redis 故障恢复和标准 OCR 输入包。
- 同一标准 API 镜像在四项 TLS 依赖下迁移至 `0035`，就绪状态随 Redis 故障和恢复按 200→503→200 变化，十一项隔离清理均通过。标准文档镜像完成固定 OCR 输入包的禁网复验。OCI 收据 `.artifacts/plan-continuation-20261203-graph-rule-oci/oci-verified.json`，SHA-256 `a1cb0251dfc2999c18836eddae118a087337f00ab803bbf7cbb1d725c5b5f7ee`。最终本机联合收据 `.artifacts/plan-continuation-20261203-graph-read/local-acceptance.json` 对齐浏览器、后端测试、五场景原件和三镜像，SHA-256 `c2633ebad621c2193db4febbeca79aac6628ebce0fa9ae793b6cf92e47293294`。现场、实机、真实专家与供应商和同提交托管发布仍待外部验收。

### 评测账本、前台重连和 Sites 原件绑定（2026-12-03）

- 128 个本机合成案例共登记 2,048 个请求。旧版逐案复制累计收据，生成 186,809,128 字节的运行报告，超过同一工具的 32 MiB 读取限制。新版每案记录收据前缀摘要，最终账本保留完整收据。同规模报告为 2,787,200 字节，128 个案例均通过费用归属核验，外部请求为零。红绿收据分别为 `.artifacts/plan-continuation-20261203-evidence-integrity/oversized-run-red-evidence.json` 和 `compact-run-green-evidence.json`。原有完整前缀格式继续核验。锁定后端 389 项 AI 评测相关测试全通过，零跳过，JUnit `eval-green.xml` 的 SHA-256 为 `a2498bb312a26261fc149bf0849a6ec6f2e6b1785dc2e1a11c366bf0c391b275`。专家对照手册补充核对同一划分和同一发送声明的两个字段。
- Chromium 复现页面前台检查先发起恢复、`online` 随后到达时，原件已上传但缺少一次前台恢复样本。修订复用进行中的恢复过程记录合格事件，原上传和提交键保持不变。5 项定向 Chromium 通过，覆盖重复 `online`、后台事件及两类删失记录。红绿 JUnit 为 `.artifacts/plan-continuation-20261203-field-reconnect-sample/red.xml` 和同目录 `final-chromium.xml`。
- Sites 三项红测复现外层报告绑定本次发布、内层原件仍带旧 release ID、commit SHA 或镜像摘要时被接受。发布报告生成和最终门禁都核对实际 `/api/runtime` JSON 的发布身份、生产就绪和 fixture 回退。9 个发布相关测试模块 244 项全部通过，零跳过。收据 `.artifacts/sites-runtime-release-proof-20261203/result.json`，SHA-256 `708b064db90ee4aa3f21b5a93ab37fbea76ce5ee0244809ac48d8da223e01bdc`。
- 已冻结应用候选 `093766b7dbf86fb9e2c58c2b0afd14b3783da4905f228932fd8b2a5dd8826333`，包含 269 个后端源码和 450 个生产构建文件。清单 `.artifacts/plan-continuation-20261203-evidence-integrity/candidate.json`，SHA-256 `6dca1f16376f33bff4d5fec66210680f9a31f6008389f1d40405da4863084340`。当前候选开始整套浏览器、真实依赖场景和标准三镜像复验。北京时间 00:45 的只读核对没有发现合格的现场、受管实机、专家与供应商或受保护发布材料。
- 同候选 364 项 Node 用例全部通过，行、分支和函数覆盖率为 92.68%、55.34% 和 36.41%。包体和架构事实门槛通过。覆盖日志 `node-coverage.log` 的 SHA-256 为 `29c10bb583ef824162a0ea5bd15ca1991489dccbe5ecd061064074ffba643ab6`。
- 同候选真实依赖维护场景通过，核对 5 份 MinIO 原件及隔离资源清理。报告 `.artifacts/business-e2e/20261202165454-83b367/report.json`，SHA-256 `484984fba7c60e1addfed9d398be4113e0f6c428230fc47f2ec35e19a5ef6e30`。定向联合收据 `.artifacts/plan-continuation-20261203-evidence-integrity/focused-local-acceptance.json` 复核应用候选、两组后端测试和 Node 日志，SHA-256 `46c2dbe32d8bdfb3c63a1ce4d8fc22f8a70b9c732b1adefa2f9e882ce21c761a`。
- 固定生产构建在本机通过两组模拟就绪传输生成实际 `/api/runtime` 响应。门禁接受当前身份的原始响应，并拒绝旧身份的原始响应。外部请求为零，实际 Sites 发布仍待执行。收据 `actual-worker-runtime/result.json` 的 SHA-256 为 `e9babe724b40311850ce4fbfa4ad028c42205e5ccb19fc5c7ab6ea5bc89753dd`。269 个后端源码的 mypy 检查通过，日志 `backend-mypy.log` 的 SHA-256 为 `d1551d7505b0f72e670f7ce485f48a41f695599319658d225ef15e5bd153fc9f`。
- 冻结候选的标准 Chromium 126 项全部通过，零失败、错误、跳过或重试。JUnit `.artifacts/plan-continuation-20261203-field-reconnect-sample/browser-acceptance/chromium.xml`，SHA-256 `2926b166a67509436a7e03ec26057d2678417e53835aeddeafbb3d53ed6a6872`。Windows 持久 WebKit 在同一 450 文件构建上继续运行弱网套件。
- 同一候选的 Windows 持久 WebKit 弱网 17 项全部通过，零失败、错误、跳过或重试。两种浏览器均包含新增的前台重连用例及三个 v1 草稿用例，随后核对全部 450 个构建文件、四个环回端口和临时浏览器配置。JUnit `browser-acceptance/webkit.xml`，SHA-256 `434c1550e5125c36d1b952883768f11db29184b895087f62f42b1dc0a8c7559a`。清理与联合收据分别为 `process-result.json` 和 `verified-candidate.json`。
- 同候选普通结构场景首轮在 `structural-cross-layer.spec.ts:619` 失败。工作区图谱请求收到的 503 为 `KNOWLEDGE_GRAPH_UNAVAILABLE`，用例期望为 `READ_AUDIT_UNAVAILABLE`。首轮报告 `.artifacts/business-e2e/20261202170017-88ecc0/report.json`，SHA-256 `ca4542ddd349753554a819c9e197f64c6b5836dcf8ed77e41434e4261cd52bb6`。首轮资源已清理，正在定位请求失败并准备沿用原时限和断言复验。
- 首轮浏览器图谱请求耗时 10,618 ms，API 日志记录读取 `TimeoutError`。此前的直接授权读取、篡改后拒读、原件恢复和受限主体读取均已通过。日志能确认达到图谱读取期限，具体耗时环节仍待复核。与此同时新候选标准 API 镜像已导出并核对 OCI 清单、配置和各层，清单 `sha256:d44a41ac4f1e752482fdf98c840b6603678fe3b6c3dd73d64ef1c6c3770f394e`，构建收据 `.artifacts/plan-continuation-20261203-oci/local-linux-bundle-20261202165508-1218b6/result.json`，SHA-256 `efdf219eab8b30e4cc4f8ccfcdadf3d4d27458aaaf70db19505d5bb464ed364b`。
- 北京时间 01:12 只读核对四个约定接收目录及官方 GitHub 后，现场、受管实机、专家留出集及供应商签核仍待接收。托管 `main` 仍为 `fed779f`，现有发布流程只有 `release_id` 参数，保护环境和发布运行记录均为空。本地准备与验收两阶段流程仍需同候选提交、绿灯 CI 和受保护环境。 [托管流程](https://github.com/Ninemilo/OpenVigil/blob/fed779fac693a4dfdcd77cf9764664e080da1154/.github/workflows/release.yml) · [CI 运行](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949)
- 同候选 30 窗结构模态联测通过，完成基线和工后复测闭环，按实际采集时段提交并核对 34 份对象原件。报告 `.artifacts/business-e2e/20261202170625-c8aa4c/report.json`，SHA-256 `da0944d9601244fc4ce1da292056240e35e8a19adb1a3b0b9aada616d9ff7149`。
- 同候选结构权限联测通过，覆盖 Redis、Neo4j 和 Worker 故障条件下的授权读取及恢复，核对 3 份 MinIO 对象并确认隔离资源已释放。报告 `.artifacts/business-e2e/20261202171849-934307/report.json`，SHA-256 `298538c57769f0a0577541d44ea81c4dde4684342da3bac17a8812bf269a0a0c`。同一生产构建的文档 OCR 场景已开始。
- 同候选文档场景通过本机 OCR、索引定位、数值复核和对象存储校验，核对 2 份原件。报告 `.artifacts/business-e2e/20261202172225-3ac67a/report.json`，SHA-256 `f781313767b34d12ad27ad0676398563742e0dac9520d422d251a36ff8819203`。首轮矩阵 4/5 项通过，共核对 44 份原件。普通结构准备在独占联测时段使用原用例复验。
- 普通结构用原候选、原时限和原断言在独占时段复验通过，核对 7 份对象原件。报告 `.artifacts/business-e2e/20261202172854-faf292/report.json`，SHA-256 `8bc1ac6b50ddcc444b752850e3811653fa6d9663541c50127698480cfdacb867`。首轮 503 原件继续保留。五项联测现均有原始通过报告，最终清理与同候选对账正在复核。
- 五项同候选联测对账通过，共核对 269 个后端源码、450 个前端构建文件与 51 份 MinIO 原件。五个通过场景的项目均确认容器、网络及卷为零，30 个环回端口分配均已释放。矩阵 `.artifacts/plan-continuation-20261203-business-matrix/rechecked-matrix/result.json` SHA-256 `282fc6d78cb7273a29625591437734cf8d7e4f3dfd2b15e588eb24fd2f3b9fb6`，同目录 `live-cleanup.json` 保存清理结果。首轮 4/5 矩阵与超时日志另行保留。
- 标准 API 和结构 Worker 镜像均通过 269 份应用源码及 `0027` 迁移的镜像内核对。结构 Worker 使用本次不可变 API 摘要并通过模态数值探针，镜像摘要 `sha256:ae35563189072a3ae9f0a9c89884cd315158d48d77080e3fefcb81ba936c4405`。标准文档 Worker 正在同一 API 父摘要上构建。
- 标准文档 Worker 镜像完成构建及运行探针，摘要 `sha256:784f360aeaa49af73d5736b6e4e818d9add2f81596f9c82959e5921a1acc0290`，镜像内同样核对 269 份源码及 `0027`，首次禁网 OCR 和 API 镜像内 CARE 断点续跑及幂等重放通过。三镜像阶段收据 `oci-layout-verification/result.json`，SHA-256 `b3b90dcc6a1f274fc9c9f37532ba67a230af0931691cf64d2fcc99d19230a5de`。继续使用不可变镜像验证 TLS 依赖和标准 OCR 发布输入包。
- 同一 API 镜像在四项 TLS 依赖下迁移到 `0035`，Redis 断开与恢复时就绪码为 200→503→200。文档镜像对标准 OCR 输入包禁网复跑通过。三镜像收据 `.artifacts/plan-continuation-20261203-oci/oci-verified.json`，SHA-256 `0c1c62f6f1b00e84bdcd278b763377ef5c44c8dff18e3cb7738aa85049180596`。同候选最终本机收据 `.artifacts/plan-continuation-20261203-evidence-integrity/terminal-local-acceptance.json` 核对源码及构建、浏览器、评测、发布测试、五项业务与 OCI 原件，SHA-256 `0120535eec8fa19d57db385715d7168197b6c3bc296b352bfd442ffd97f50204`。普通结构首轮失败与清理原件列在收据中。北京时间 01:42 再核对四个接收目录及 GitHub，外部材料、托管 CI 与受保护发布状态无变化。

### 历史质量制品迁移冲突（2026-12-02）

- 隔离的固定摘要 PostgreSQL/TimescaleDB 在 `0026` 写入合法旧报告后，`0027` 回填因截断 ID 触发 `benchmark_quality_artifacts_pkey` 唯一键错误。失败原件 `.artifacts/plan-continuation-20261202-migration-sql-ci/0027-diagnostic-red/junit.xml`，SHA-256 `c87c7de346f4e4abb4582ee33cc0c5532815b8a4520094acdaf37d24d78947c0`。测试另包含摘要重复和候选摘要恰好占用的情况。
- 调整回填顺序。无冲突及每组首条沿用原标识，其余报告用独立前缀生成唯一制品 ID；先保留已有摘要身份，再为其余报告有序分配身份，遇到已占用值继续尝试。六条报告的原制品与掩码摘要、URI、摘要内容、时间和报告关联均核对一致，定向真实数据库复验退出 0、隔离容器和端口已释放。JUnit `.artifacts/plan-continuation-20261202-migration-sql-ci/0027-green/junit.xml`，SHA-256 `f2bf6cd358fc9c7c8965152017ec611080f66a7ea8208a2a723c0ceca00b80de`。
- 新离线 SQL 仍包含 21 个修订，核对 `0027` 外逐字节相等，新 SHA-256 `60fb60da9f6217db6c94a3231ae8856aec5c2df519ec604c27020f923dc53601`。原件及范围差异收据在 `.artifacts/plan-continuation-20261202-migration-sql-ci/bash-render-0027-fixed/`。迁移文件回归已启动。后端 `src` 和生产前端摘要仍沿用应用候选，包含 Alembic 迁移的标准 OCI 镜像须重新构建和验证。
- 固定摘要 PostgreSQL 下完整迁移测试文件收集并通过 13 项，零失败或跳过，隔离容器和环回端口已清理。JUnit `.artifacts/plan-continuation-20261202-migration-sql-ci/0027-migration-file/junit.xml`，SHA-256 `fdee93acc766aae1ed0c7d1963da2e3cff622f110ed59c6d26e52e3b151e68d7`。回归包含空库、受支持前代升级及失败后重试、代表数据和性能门槛。以新 OCI 上下文摘要 `dfa5db532311138d8881ec66f75bebb878a0672377a07f09120dc9602addd7a6` 开始重建 API 与两个 Worker，319 个 OCI 输入中仅变更 `0027`。
- 北京时间 12 月 3 日，标准 API 镜像导出完成，OCI 清单摘要为 `sha256:5f6d6a4223024c06d0afca1a417e460baa860a80b90edac7ca8ece76ab248816`。API 容器中的 269 份应用源码和 `0027` 迁移文件摘要均匹配，结构 Worker 采用该清单构建。日志在 `v1-metadata-fix/final/quality-artifact-migration-oci/local-linux-bundle-20261202155121-4b2a44/`。
- 同一 API 父清单的结构 Worker 已完成标准构建和模态运行探针，269 份应用源码及 `0027` 迁移文件在该镜像内均通过摘要核对。文档 Worker 已开始使用同一父清单构建。
- 从上述不可变 API 镜像禁网渲染了同一离线升级范围。21 个修订与本机 CI 步骤逐行相等，原始字节差异是 Windows 产生的 1,497 个 CRLF 与镜像产生的 LF。保留原始探针和换行核对收据 `.artifacts/plan-continuation-20261202-migration-sql-ci/api-image-offline-sql/normalized-comparison.json`，SHA-256 `208b29270cf2e76d474465fdc527201d9bce0b4f943c4bfd11a7983230301095`，探针容器已退出并自动清理。
- 文档 Worker 的标准构建、镜像内源码和迁移核对通过。首轮 CARE 探针访问 Windows 绑定挂载的夹具时返回 `OSError: [Errno 5]`，原日志 `oci-layout-verification/care-workload-smoke.log`，SHA-256 `45d4eebb4f19eaf5c2f7957db3a0e257c9b7bb7c564f1f9c78bc6920a9efb180`。独立 API 镜像 TLS 演练先行通过，用该镜像完成 `0035` 迁移并验证 Redis 断开时就绪降级及恢复，零供应商调用，隔离资源清理通过。原件 `v1-metadata-fix/final/quality-artifact-migration-oci/ov-local-tls-1796229582-bbfa86/result.json`，SHA-256 `09d4253f5590003fe2944e7c467a72f6c3c0c9022be311200820dc474391a602`。
- CARE 复验用原不可变 API 镜像和同摘要夹具，通过短路径绑定挂载运行，断点续跑、幂等重放和资源清理通过。保留原三镜像和首轮失败记录。重试收据 `oci-layout-verification-retry-1/result.json`，SHA-256 `e16f3678642c546e37f41946f647f257b7f7a67781b64cf3bd25425be544b5c4`。同一文档镜像禁网重放 OCR 输入包通过，结果与原文档探针一致，暂存已清理。三个标准 Linux amd64 镜像的联合收据 `.artifacts/plan-continuation-20261202-idb-upgrade/v1-metadata-fix/final/quality-artifact-migration-oci/oci-verified-retry-1.json`，SHA-256 `7e1501f942c1851343834f29baf664e14b5ed29d2edc8ba20548c4ed45609128`。北京时间 12 月 3 日 00:36 的只读复核未发现新增现场、受管设备、专家与供应商或受保护发布证据。

### 发布离线 SQL 留存与审阅（2026-12-02）

- 后端 CI 原先把 Alembic 离线 SQL 重定向到 `/dev/null`。保留原空库渲染检查，并将受支持的 `0015_alarm_command_state` 至唯一 head 的 SQL 和 SHA-256 文件加入同提交的后端工件。发布手册说明取件位置，以及 `0024` 的在线历史数据检查须查看 PostgreSQL 验收证据。修改前的定向 CI 契约在缺少升级范围产物时失败，原件 `.artifacts/plan-continuation-20261202-migration-sql-ci/missing-sql-red.xml`。
- 本机重放实际 Bash 步骤，确认生成文件匹配 Alembic 的 21 个修订及事务边界，SQL SHA-256 `45fb6ffd932354b53c887f372caaa2aaf91b07a70ac94763fd88777080ac6ae8`。注入渲染中途失败返回 43，未生成可上传的 SQL 或校验值。重放收据 `.artifacts/plan-continuation-20261202-migration-sql-ci/workflow-step-replay.json`，SHA-256 `624370c350b5938828a24534bd1789fc5e1538e964869baff9b5038d07cb1e5e`。发布与运维配置定向 73 项通过，零失败或跳过，托管 CI 尚待执行。
- 同范围 SQL 的 21 个修订已逐项审阅，与历史 PostgreSQL 线上迁移顺序对上。审阅收据 `.artifacts/plan-continuation-20261202-idb-upgrade/v1-metadata-fix/final/migration-sql-review/review-evidence.json`，SHA-256 `b4215ce4c5b233c1fe65eebcd0b669ec956c7d58c2430438039c124fa443ed37`。新增检查点是 `0027` 对历史报告 ID 前缀和制品摘要的唯一性假设，正在用隔离 PostgreSQL 回归复核。

### 旧版草稿首次写入时迁移原件（2026-12-02）

- 持久 WebKit 在候选 `bb05ed95…` 上复现旧队列续租后原件不可读取。首次保留内联 Blob 的实际写入改为两步处理。在原事务结束后读取并核对 SHA-256，再在新事务中重读草稿、重新校验原操作条件并原子写入 v2 原件和元数据。删除、无修改和已有 v2 原件沿用原路径。此举也覆盖了表单保留先前读取的旧原件实例。
- 新候选 `27887523…` 与旧候选的 269 个后端源码逐字节一致，生产构建 450 份制品已冻结。生产构建、包体门槛、架构事实、TypeScript、Prettier 与受影响文件 ESLint 已通过。候选原件 `.artifacts/plan-continuation-20261202-idb-upgrade/v1-metadata-fix/final/candidate.json`，SHA-256 `44040ed579f5032e6d14253bd9c55db3d8e8ef1209f578cc527e1e2f2316a3ab`。
- 新候选的 Chromium 和 Windows 持久 WebKit 各通过三项 v1 定向测试，均无自动重试和残留监听或浏览器配置。可编辑旧草稿仍可恢复和手动提交；旧队列等待确认期间可读回与摘要匹配的 v2 原件。已上传记录沿用原完成键、原请求且零重传，尚未上传记录沿用两个原键完成一次上传与提交。原件 `v1-metadata-fix/final/target/chromium.xml` 和 `v1-metadata-fix/final/target/webkit.xml`，SHA-256 分别为 `271155d802de354d4781205da6ab77d863fe07774a37b2d6d556b5e0914892d3` 和 `48d8c8038e7ac662ce426c75bb9ae168c751bac7c73d16e6b2c5391c12619e13`。全量浏览器及同候选真实依赖矩阵待完成。
- 首轮 Node 364 项中有一项源码契约仍从原页面辅助模块查找 SHA-256。契约检查已跟随共享实现的新位置，并同时断言表单原件和迁移字节都走同一摘要函数。首轮和复验分别保留 `v1-metadata-fix/final/node-coverage.log` 和 `node-coverage-recheck.log`。复验 364 项全部通过，行、分支和函数覆盖率为 93.28%、55.29% 和 36.41%，均达门槛。生产构建摘要保持一致。
- 同候选的标准 Chromium 125 项、Windows 持久 WebKit 弱网 16 项全部通过，均包含三个 v1 场景，无失败、跳过或重试，浏览器监听和持久配置已释放。JUnit 为 `v1-metadata-fix/final/browser-acceptance/chromium.xml` 和 `webkit.xml`，SHA-256 分别为 `25ca1512f07aa1612e100aacf9ed8ae55fbb6a97b37dcd89ee79594056db2386` 与 `6743cca9c302f077f1ac0960441b97f9c3c0e19fbd0a6c9a3c8b21e4b919c21a`。当前候选的真实依赖联测已从维护场景开始。
- 与原联合候选 `9b78b928…` 再次逐字节核对 594 个后端及 CI 输入、319 个 OCI 上下文和发布策略，并检查三个本机 Linux amd64 镜像的不可变摘要。原后端分片、43 项 PostgreSQL、4 项 CARE 和镜像运行继续归属原候选。最新衔接收据 `v1-metadata-fix/final/retained-backend-oci-27887523.json`，SHA-256 `5b9770a55cc59b1abcdca4ba97f7dcbb2f0890b6699f3003c7265a46919adde9`。
- 同候选的真实依赖维护联测通过，核对 5 份 MinIO 对象原件、双设备竞争的唯一有效回执、同批 WT-023 数据的独立评测和隔离资源清理。报告 `.artifacts/business-e2e/20261202150006-cc7c48/report.json`，SHA-256 `30ea36d29a870cdbf26d16b78c4970240da1ca6e534d146a98baa01bf4615ef7`，其浏览器 JUnit SHA-256 为 `597eaea8b7a56c8cad3c259e5ed6ed76d79cee4f2954502f81488ae5501b7e53`。
- 同候选的普通结构场景通过，核对 7 份对象原件、原件访问范围和隔离资源清理。报告 `.artifacts/business-e2e/20261202150247-f59ccd/report.json`，SHA-256 `abc76c9ca0d378100d201691bfdf7c81cc6d72ce83e4e2c351b68762e2e21085`。正在运行 30 窗结构模态场景。
- 同候选的结构模态场景通过，核对 30 窗基线与复测闭环、34 份对象原件和隔离资源清理。报告 `.artifacts/business-e2e/20261202150553-ce4801/report.json`，SHA-256 `f6d1d0c12bc42dde98b895163ca24d35c3fd2f362f68416583fe8b11bc3ccf21`。结构权限恢复和文档 OCR 依次执行。
- 同候选的结构权限与依赖恢复通过，验证部件和传感器作用域、依赖故障时拒绝读取和 Worker 恢复。核对 3 份对象原件和隔离资源清理。报告 `.artifacts/business-e2e/20261202151628-129f68/report.json`，SHA-256 `da11e9aa186515d17c6122d4272f5c83d5a3aa502dc24b3907bb287245dcbd3f`。
- 同候选文档场景通过真实本机 OCR、索引定位及失败输入隔离，核对 2 份对象原件。报告 `.artifacts/business-e2e/20261202152016-a7da9b/report.json`，SHA-256 `731af9bba92dd9eceaacf9e7ca025095c9bc325206f1b762b93adff73a314330`。维护、普通结构、结构模态、结构权限和文档五场景均对齐同一源码与构建，共核对 51 份原件。矩阵 `v1-metadata-fix/final/business-matrix/result.json`，SHA-256 `ffbaef8473f69d3560b1d2e3e5ed4c640a0a6ab6689e7a176f9cee8ae62719ed`。
- 复核五个隔离项目均无容器、卷或网络存留，30 个环回端口分配均已释放，Git 索引和受保护配置与各场景启动时一致。汇总脚本退出 0，校验两类浏览器报告、364 项 Node、五场景原件和历史后端及 OCI 收据。总收据 `.artifacts/plan-continuation-20261202-idb-upgrade/v1-metadata-fix/final/27887523-local-acceptance-final.json`，SHA-256 `4f438d68d4d5fb1c214ce80c186baf8e02f5409717575c5fc9508a04fe342bad`。截至北京时间 23:05，外部入口没有新的合格现场、受管实机、专家与供应商或托管发布材料。

### 弱网修订的完整依赖联测（2026-12-02）

- 候选 `bb05ed95…` 的普通结构场景通过，使用与维护场景相同的 269 个后端源码和 450 个前端构建文件。核对 7 份对象原件及隔离资源清理。原报告 `.artifacts/business-e2e/20261202135656-519b6f/report.json`，SHA-256 `d2420330a595bd471fe8260c94dcc170bf3b296c3640ddf9cd668ab0f5833f84`。结构模态、权限恢复和文档场景依次执行。
- 本轮逐字节核对了既有 `9b78b928…` 的 594 个后端与 CI 输入、319 个 OCI 构建输入和 OCR 制品，并核对本机三个镜像的不可变摘要、后端 JUnit 和 47 项 PostgreSQL 与 CARE 补验原件。上述输入与当前 `bb05ed95…` 工作树一致，后端全量、补验与镜像的实际运行仍归属原候选。衔接收据 `.artifacts/plan-continuation-20261202-idb-upgrade/retained-backend-oci-bb05.json`，SHA-256 `1eec55a1498ef3e8c874499b416938a26eec17ae84c880b902f100cd3beec4bd`。
- 同候选的结构模态场景通过，核对 30 窗基线与复测闭环、34 份对象原件和隔离资源清理。原报告 `.artifacts/business-e2e/20261202140014-ae0739/report.json`，SHA-256 `752646c59f2e0b5e5f5ad8879af269a646cde6314e109a6cb9b74b00c61f4cd4`。
- 同候选的结构权限与依赖恢复通过，覆盖部件和传感器作用域、依赖不可用时拒绝读取及 Worker 恢复。核对 3 份对象原件和隔离资源清理。原报告 `.artifacts/business-e2e/20261202141052-49bba9/report.json`，SHA-256 `a69b8e8c6144114f0eb8daaf3cb50415018a9ebaa7f9fa7e2a3a69d396e8f5b0`。
- 同候选的文档场景通过真实本机 OCR、索引定位和失败输入隔离，核对 2 份对象原件。原报告 `.artifacts/business-e2e/20261202141434-5e0974/report.json`，SHA-256 `d10f82b4cfd659120ebcdf2da8def1fde8ae5a5464482896b2f0da098314bb60`。
- 当前候选五个真实依赖场景全部通过，共核对 51 份对象原件、269 个后端源码、450 个生产构建文件及五份浏览器报告。全部复核 Git 索引和受保护配置未变，30 个环回端口分配均已释放，五个 Compose 隔离项目无容器、网络或卷存留。汇总 `.artifacts/plan-continuation-20261202-idb-upgrade/business-matrix/result.json`，SHA-256 `5641350cca4f39f5b207abec737bca5751718c032de3381c33086c7608871ba7`，同目录 `live-cleanup.json` 保存清理后实测结果。
- 新增已上传的 v1 队列跨升级回归。标准 Chromium 全套 124 项通过，零失败、跳过或重试。类型及 ESLint 检查通过。JUnit `.artifacts/plan-continuation-20261202-idb-upgrade/queued-v1-browser-validation/chromium.xml`，SHA-256 `46ce4a3a1061c2466cb85c2c1f668181f2e95a293daa4121daea668339c30d68`。持久 WebKit 14 项通过，新增用例在完成请求发出但回执仍被拦截时读取本机原件返回 `NotFoundError`。原 JUnit `queued-v1-browser-validation/webkit.xml`，SHA-256 `bc6cef0e0e7a5dd47bd3dca94ca2e1ab83ec422dd0578da89c2acc51d98c09ec`。首轮共 15 项，失败后没有自动重试，监听和持久配置均已释放。开始核对等待回执前的 IndexedDB 写入。
- 首个惰性转换候选 `f9e5cd92…` 通过构建、包体、架构和 Chromium 三项 v1 定向。持久 WebKit 的两种旧队列定向均通过，可编辑旧草稿手动提交却出现本机记录错误，预签前即停止。表单使用的是之前读取的 Blob 实例，与写事务重新读取的实例不同。修订转换条件，使保留任何内联原件的实际写入都先拆分保存。首个修订的 WebKit 原件 `v1-metadata-fix/version-one-target/webkit.xml`，SHA-256 `040f385b8fefb0baa1bdd9f8abd29ad9460342492790a209d18f6b8241d8cffe`，错误上下文与 trace 同目录保存。

### 旧版草稿的多标签升级（2026-12-02）

- Chromium 在已验收的 `9b78b928…` 构建上复现了兼容缺口。另一标签页持有 v1 数据库时，浏览器向旧标签派发升级通知，工单一直显示读取状态。回归在等待阻塞提示时失败，原 JUnit `.artifacts/plan-continuation-20261202-idb-upgrade/chromium-red.xml`，SHA-256 `b37879f8277a67f269be662c0841a605d0d364082a19d06963e8e1828d85623c`。
- 工单接收 IndexedDB 升级阻塞事件，可提示关闭旧标签。旧连接关闭后沿用浏览器原升级请求继续读取草稿，再走现有授权及恢复流程。新生产构建候选 `60d379d5…` 的 269 个后端源码与上一候选一致，原 450 个前端构建文件另存并逐项核验。输入 `.artifacts/plan-continuation-20261202-idb-upgrade/candidate.json`。正在验证 Chromium 与持久 WebKit。
- Chromium 首轮弱网 14 项通过，控制器日志为 `chromium-green.log`。持久 WebKit 的 30 秒夹具首轮有 13 项通过，包含旧版草稿升级，既有冲突副本的清理点击超时。跨浏览器同进程复用了 JUnit 输出环境变量，导致 WebKit 报告覆盖 Chromium 首轮 XML。WebKit 原件按浏览器重新归档为 `webkit-30s-initial.xml`，SHA-256 `35da0c304f7e1595384b415e33013876f4033e4ddb4a4430480a5dd2a68c6050`。后续分别使用独立输出路径。
- 使用既有 60 秒本机 WebKit 夹具预算重跑，14 项全部通过，零重试。冲突清理用例耗时 33.554 秒，旧版升级用例耗时 7.7 秒。测试监听和持久浏览器配置均已清理。原件 `.artifacts/plan-continuation-20261202-idb-upgrade/webkit-60s-recheck.xml`，SHA-256 `5ab4a2f12e4dca8691eb2f80e3a349f58c7870375542d67ef2fe0b93e0527550`。生产构建、包体门槛、架构事实、TypeScript 和改动文件 ESLint 通过。
- 候选 `60d379d5…` 的 Node 364 项及标准 Chromium 123 项均通过。Chromium 重新采集的全套 JUnit `.artifacts/plan-continuation-20261202-idb-upgrade/canonical-chromium.xml`，SHA-256 `786e5324f04cd2519d24504edabf8e124568ca740d9bf0a1701bfc2d27bb17f8`。该构建的 450 个前端文件另存并核对。
- 进一步复现关闭并重开工单后，新读请求排队且收不到相同阻塞通知。原始失败 `.artifacts/plan-continuation-20261202-idb-upgrade/chromium-reopen-red.xml`，SHA-256 `6892cb81fa180ba10f6ea78aa80a94050f6ce55cefda06ca66474395d003b4a2`。候选 `bb05ed95…` 增加两秒等待提示，旧连接释放后自动恢复。Chromium 定向用例通过，验证重开后仍有提示、阻塞期间没有预签和完成写入、同一原件和测量可恢复并取得权威回执。269 个后端源码保持一致，输入 `.artifacts/plan-continuation-20261202-idb-upgrade/candidate-reopen.json`。
- 当前候选持久 WebKit 弱网全套 14 项通过，Chromium 重开定向与 WebKit 的独立 JUnit 均覆盖恢复及写入断言。监听和浏览器配置全部清理。原件 `.artifacts/plan-continuation-20261202-idb-upgrade/chromium-reopen-green.xml` 和 `webkit-reopen-60s.xml`，SHA-256 分别为 `16310ad3315efcd0dc2e636ad9d5a375e30387b9305c7f9a41c2c88641126394` 与 `2b3cc39c05f66623fce017893acfe98f5bdd057d384c96f40845908ada3e45f0`。
- 同候选生产包体、TypeScript、改动文件 ESLint、架构检查及 Node 364 项与覆盖率门槛通过。真实依赖维护联测核对五份 MinIO 对象原件、双设备竞争的唯一有效回执和隔离资源清理。报告 `.artifacts/business-e2e/20261202133536-e4da14/report.json`，SHA-256 `780fbba60fe0b9bec7ec4c87d897bf441222e5ffc26a454a7766c1383f3f61ca`。
- 标准 Chromium 123 项通过，零失败、跳过和重试，监听端口已释放。两次复现原件、双浏览器回归、Node 与真实依赖维护收据已按 `bb05ed95…` 对账，594 个后端与 CI 输入与既有联合候选匹配。本轮总收据 `.artifacts/plan-continuation-20261202-idb-upgrade/reopen-acceptance.json`，SHA-256 `474a4bb8750764557012ff8b2260484dd1b10d54c21d36f568ab6ff410effc96`。受管实机、现场试点、专家与真实供应商以及同提交托管发布仍待外部验收。

### 当前候选的后端全量复验（2026-12-02）

- 再次核对候选 `9b78b928…` 的 269 个后端源码、450 个前端产物和对应的五场景与镜像收据。Python 3.12.13 的 170 个包均匹配 `backend/uv.lock`。冻结 1,182 个仓库输入及 2,461 个测试节点，相比前次新增告警归档接收次序的反序与证据不足回归。采用原 6 个并行分片和单独的时限敏感串行组。计划 `.artifacts/plan-continuation-20261125/backend-full-9b78b928-20261202/execution-plan.json`，SHA-256 `901377d2be235488f610f1edfa77f7fb2d047fd2295a5284f4a3820b54f16cef`。
- 后端控制器实际退出 0。共 2,413 项通过、48 项条件跳过，零失败和错误，冻结源码保持一致。全局行覆盖率 79.23%，改动可执行行覆盖率 92.39%，均达到原门槛。原始结果 `.artifacts/plan-continuation-20261125/backend-full-9b78b928-20261202/result.json`，SHA-256 `99f053724d64b8363c3e92253caad4a73b549aacefae600847d68cc94df7b979`。
- 七个原分片的选择清单、执行完成记录和 JUnit 全量对账。索引复用全部通过的分片并复核覆盖率，匹配 319 个镜像构建输入、364 项 Node 回归、123 项 Chromium 和五场景原件。软件总收据 `.artifacts/plan-continuation-20261125/backend-full-9b78b928-software-join-20261202.json`，SHA-256 `d68ed959bfad396f547a83c824c5ea3d34fae38930e393422e9e9db13e8ec0c3`。本轮实际的 48 项跳过已核对为 43 项常规 PostgreSQL、4 项 CARE 和 1 项真实发布环境与供应商用例。
- 固定 TimescaleDB 镜像内的 43 项常规 PostgreSQL 契约全部通过，含 10 万行查询计划与延迟门槛。594 个后端与 CI 输入匹配全量冻结清单，迁移验证到 `0035_alarm_unassigned_rule`，临时容器清理和端口关闭通过。原件 `.artifacts/plan-continuation-20261125/postgres-9b78-regular-20261202/result.json`，SHA-256 `973a98c55c6b837e922c2fd29d0f88090211a2356ae5991726008bdb191aafb5`。已核对 CARE 批准来源与 7 份输入清单，4 项 CARE 隔离补验已启动。
- CARE 离线、全量回放和两项纵向契约均通过，三个隔离测试库均核对 `0035_alarm_unassigned_rule` 迁移头。全量回放 JUnit 耗时 940.893 秒。批准输入清单保持一致，两个补验容器和环回端口均已清理。CARE 原件 `.artifacts/plan-continuation-20261125/postgres-9b78-care-20261202/result.json`，SHA-256 `facbee10bb6b506f4ec65384963cb9678860b674721e010398835614b64c5134`。
- 本轮冻结的 48 项跳过已补验 47 项，只余 `test_real_release_dependencies_and_providers` 等待正式发布环境和真实供应商。后端、PostgreSQL、前端、五场景和三个镜像已通过同候选对账。候选总收据 `.artifacts/plan-continuation-20261202-cross-layer-9b78/local-acceptance-reconciliation.json`，SHA-256 `1bf27757efe73e72a24c956bfe47bed578b0aece0a27034ee783cf13ace606ac`。20:51 北京时间复核仍待获批的场站、实机、专家及供应商输入，已发布 Git 提交的最新 CI 仍失败，受保护发布暂无运行记录。 [托管 CI](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949) · [分支状态](https://api.github.com/repos/Ninemilo/OpenVigil/branches/main)

### 当前候选的 Linux 制品补验（2026-12-02）

- 本轮从候选 `9b78b928…` 的五场景收据固定 269 个后端源码及 450 个生产构建文件。本机标准 OCI 构建输入含 319 个文件，摘要 `bd72fcc02d19326449ec45a4a20e5ae68d9fe5de866ab9e7c8cec89acdd07396`。锁定 Python 3.12.13 环境的 170 个已安装版本与 `backend/uv.lock` 一致。输入收据 `.artifacts/plan-continuation-20261202-cross-layer-9b78/oci-and-locked-runtime-inputs.json`。
- 本机标准 API 镜像构建和 OCI 导出通过。父摘要 `sha256:7a417e8ab3135b006a15205bcee6eaf98884339c61191ee6942df59e3a3a32d9`，归档 SHA-256 `b22ed757f2c1cd48838a6a31a73a512b0cbeeab9ba4dc73b647465c6f7ce55a7`。原始收据 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261202110938-1ede98/result.json` 验证 OCI 描述、构建输入和受保护配置未变。已启动同一父摘要的运行探针与 Worker 标准构建。
- API 容器逐文件匹配 269 个已安装 Python 源码，非 root 运行、依赖锁及 CARE 依赖闭包检查通过。四项隔离 TLS 依赖验证和迁移 `0035_alarm_unassigned_rule` 通过。Redis 断开后同一 API 的就绪状态由 200 转为 503，恢复后回到 200。TLS 演练的 11 项资源清理检查全部通过，供应商调用为零。原件 `.artifacts/plan-continuation-20261125/ov-local-tls-1796210564-ee0d29/result.json`，SHA-256 `803d83444e61d42d17300658b9ca41bee10edb0384082404131b14a9ba25366d`。
- 结构 Worker 使用同一 API 父摘要，标准镜像及运行探针通过，269 个安装源码一致。合成模态探针返回 0.5 Hz 并拒绝平线输入。原件 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261202110938-1ede98/oci-layout-verification/structural-runtime.json`，SHA-256 `4f9f66bf8e69748f87b7c1909b8fe8714fd59b7362e7911f81787bc730b7841d`。标准文档镜像开始构建。
- 同一父摘要的标准文档 Worker 通过构建、OCR 探针及 269 个安装源码核验。合成扫描件读取 2 页、15 个段落和 9 个表格单元。CARE 容器冒烟验证通过断点恢复和幂等重放。三镜像原件 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261202110938-1ede98/oci-layout-verification/result.json`，SHA-256 `d56890e477d1aaed86a400202b53096686878c951a71e937f8ca9bcbea4ab93b`。
- OCR 输入 ZIP 核对 13 个文件，含 10 个模型文件，并在同一文档镜像内禁网重放。解析摘要与镜像探针一致，暂存目录已清理。原件 `.artifacts/plan-continuation-20261202-cross-layer-9b78/ocr-input-proof/result.json`，SHA-256 `e76211ff976f9461bdb0a1aebbd9094f6a48e12250c2a7265b9ca5bbf9f010c1`。
- 本机综合收据 `.artifacts/plan-continuation-20261202-cross-layer-9b78/oci-verified.json`，SHA-256 `f054e718ed4965d021aa687323b72867f183392c333c90a4f418c6acc68b04b0`。交叉核对同一候选五份业务原报告、API OCI 归档、两个 Worker 父摘要、三个安装源码清单以及 TLS、CARE 和 OCR 探针。三类镜像均为 `linux/amd64`、以 UID/GID 10001 运行。场站、实机、专家、真实供应商及同一 Git 提交的托管 CI 与受保护发布待外部验收。

### 当前候选的跨层补验（2026-12-02）

- 使用候选 `9b78b928…` 的原生产构建完成全量 Node 回归，364 项通过，覆盖率为行 92.87%、分支 55.34%、函数 36.41%，达到仓库门槛。日志 `.artifacts/plan-continuation-20261202-cross-layer-9b78/node-coverage.log`，SHA-256 `26069fabf2183c9166e904e86d6d83feaea9119d7c942b9ed4faca722ef670db`。
- 结构联测首轮中，前序直接图谱读取及篡改原件后的拒绝判定通过。组合图谱查询约 10.46 秒后返回 `KNOWLEDGE_GRAPH_UNAVAILABLE`，与该用例只允许重试读审计不可用的断言不符。组合入口并行请求摘要与子图，两者各执行一次受 10 秒时限约束的结构证据校验。原件 `.artifacts/business-e2e/20261202103014-110c49/report.json`，SHA-256 `75b2302ab49333f300f20357d3a0671b0ec3ce6e9b14bd06fd000c956df32ff5`。临时资源已清理，故障尚无定论。
- 同候选标准 Chromium 全套 123 项通过，零失败、错误、跳过和重试，浏览器测试端口已释放。JUnit `.artifacts/plan-continuation-20261202-cross-layer-9b78/canonical-chromium.xml`，SHA-256 `c67e90eda1b39a13ae4ab0af281d08fe1522fffcbcf2eecd6424961adaffb9b6`。架构事实检查与生产包体门槛同步通过。已按维护联测重验 269 个后端文件和 450 个生产构建文件，生成本机 OCI 构建输入 `.artifacts/plan-continuation-20261125/9b78b928-current-oci-input-20261202.json`。该输入仅绑定工作树，当前镜像与托管验收仍未验证。
- 同候选在隔离负载下按原时限和断言重跑结构联测，通过并核对 7 份对象原件。复验报告 `.artifacts/business-e2e/20261202104247-034c06/report.json`，SHA-256 `c4b4c37496d406a65cfee139b879bc8f7e04b814317f138eb22ad15eb5cf462f`，临时资源清理通过。首轮 503 收据继续保留。
- 同候选结构模态通过 30 窗基线与复测闭环，核对 34 份对象原件及隔离资源清理。原件 `.artifacts/business-e2e/20261202104622-aafc82/report.json`，SHA-256 `b29b86022f0c0803f78f864ba793d80f36f412c8b8c09c0009b4153060c57dd6`。
- 同候选结构权限与依赖恢复场景通过，核对 3 份对象原件及隔离资源清理。原件 `.artifacts/business-e2e/20261202105700-89971c/report.json`，SHA-256 `e99036c621cc53204190ee60ca524e5da078fe464a395563ae6151f213bd99d2`。
- 同候选文档场景用真实本机 OCR 解析扫描件，核对索引后的原件定位和失败输入的隔离，共校验 2 份对象原件。原件 `.artifacts/business-e2e/20261202110041-f41fb0/report.json`，SHA-256 `326b4ecdb4e71ebac2b3b4a97ea4f6d8fcfd8fa49bc9e15544142d09453f6f6d`。
- 五个真实依赖场景均通过，对齐 269 个后端源码、450 个生产构建文件和 51 份对象原件。重新计算五份原始报告的摘要，核对 Git 索引和受保护配置未变，30 个环回端口分配均已释放。五轮通过和首轮失败的本地 Compose 项目均无容器、网络或卷残留。汇总 `.artifacts/plan-continuation-20261202-cross-layer-9b78/business-matrix/result.json`，SHA-256 `279a35f3165423054393c250a4ec95edf59b43d28a510533daefeaf28e620ae1`。本机依赖联测的范围与现场、专家、真实供应商及受保护发布验收分别记录。
- 严格 PostgreSQL 告警补验收据的 594 个后端和 CI 输入与当前工作树一致。相较较早全量后端收据，594 个同作用域输入中有 589 个一致，差异涉及告警试点归档实现、契约测试和交接文档。源清单对账见 `.artifacts/plan-continuation-20261202-cross-layer-9b78/backend-input-comparison.json`。当前候选的后端全量仍未单独复跑。

### 弱网冲突原件下载复验（2026-12-02）

- 隔离 WebKit 探针记录到可信点击、26 字节的原件 File、活跃的用户手势以及同一事件内的对象 URL 撤销。只延迟撤销的探针通过一次，同样的改动进入生产构建后，完整 WebKit 回归仍为 11/13。原始探针和完整回归分别保存在 `.artifacts/plan-continuation-20261202-field-webkit/diagnostic-native-01.xml`、`diagnostic-deferred-01.xml` 和 `object-url-fix-webkit.xml`。上传授权到期的失败轮是在重新提交前读取本机原件时结束，单独复验已通过重传与唯一回执，失败轮的重传行为仍未验证。
- 冲突原件使用原生下载链接，审阅期间保留对象 URL，链接卸载后延迟回收。双设备用例继续核对下载文件名、原始字节、取消和确认清理、待提交草稿以及服务端胜方回执。候选 `0463e545…` 的构建、包体门槛、TypeScript、ESLint 及 Chromium 弱网 13 项通过。临时持久 WebKit 在同一构建上重复执行双设备用例，1 次完整通过，1 次在下载点击后等不到下载事件。测试端口和临时配置已清理。 [下载入口](components/pages/field-task-evidence.tsx) · [双设备用例](tests/e2e/work-order-weak-network.spec.ts)
- 同一候选 `0463e545…` 的隔离维护联测通过，使用 Worker、FastAPI、真实 PostgreSQL、Redis、MinIO 和 Neo4j，核对五份 MinIO 原件和双设备唯一完成回执，并复核资源清理。原件 `.artifacts/business-e2e/20261202101051-b86fab/report.json`，SHA-256 `a0bca6bbb92336b4bea27c2256948f8bb43e24db9e3a2ad1d8e13372db03ee7c`。

### 弱网原件的二进制持久化（2026-12-02）

- 在原生下载点击前读取 IndexedDB 原件时复现 `NotFoundError`，此前界面仍显示草稿文件名。失败原件 `.artifacts/plan-continuation-20261202-field-webkit/native-original-read.xml`。新草稿将原件字节和元数据在同一事务写入两张表。上传和冲突审阅按任务键、摘要与长度读取原件，租约续期及状态更新只更新元数据。可读的 v1 Blob 草稿保留，已确认的冲突清理原子删除该任务的独立原件。 [草稿存储](lib/field-evidence-store.ts) · [设备试点手册](docs/runbooks/collection-performance.md#field-evidence-reconnect-pilot)
- 候选 `9b78b928…` 的生产构建、包体门槛与 51 项定向 Node 回归通过。Chromium 弱网 14 项通过，包含以实际 v1 草稿启动并完成上传、原件写入已排队后元数据配额失败的原子回滚、双设备竞争后仅清理指定原件。浏览器端口已清理。
- 同一构建的 Windows Playwright WebKit 弱网全套 14 项通过，零失败、跳过和重试。该夹具使用 iPhone 15 配置、临时持久浏览器配置、模拟连网事件与实际环回 PUT 字节接收。Chromium 收据 `.artifacts/plan-continuation-20261202-field-webkit/field-original-v2-chromium.xml`，SHA-256 `6eb4be272e4ed30a05ba01ac864d9e36766453675e26cac8ca4939ee2d820941`。WebKit 收据 `field-original-v2-webkit.xml`，SHA-256 `ebad71b29cd99acf3c96ed8e90767870b4c434ac5578e78deb54e93e5af163c7`。临时配置和端口已清理，受管 Android 与 iOS 的实机证据仍待验收。
- WebKit 单独复验先前偶发失败的双设备冲突和上传授权到期，两项均通过。原件 `.artifacts/plan-continuation-20261202-field-webkit/field-original-v2-webkit-recheck.xml`，SHA-256 `60001f4be499c2f68efcaf1dcadf023a7e432e0effc543c2c34e0ce9af814fdc`。同候选隔离维护联测通过，核对 Worker、FastAPI、PostgreSQL、Redis、MinIO 和 Neo4j 下的唯一胜方回执及五份对象原件。原件 `.artifacts/business-e2e/20261202102308-02ae05/report.json`，SHA-256 `478ae6c49a2f0a2952b3bd67780b3bc66330ff23e2bf69cce5013ad220efbe28`。Compose 容器、卷、网络及测试监听均已清理，Git 索引及根 `.env` 摘要核对通过。

### 告警复放接收顺序（2026-12-02）

- 两份本机归档使用同一规则、事件和专家标签。仅将候选的两个源事件倒序摄取，早观测事件成为 `late_unassigned`，漏归并从 0 增至 1，旧报告仍通过同规则检查。新增 `--require-same-receipt-order`，按持久化时刻对两侧事件排序并比较摘要。正式对照拒绝顺序不同、缺少时刻或时刻并列的输入。描述性报告仍可生成，保留 `matched`、`different` 或 `unverified` 状态。 [试点手册](backend/ALARM_PILOT.md#生成对照)
- 定向回归 23 项通过，覆盖实际摄取倒序、接收时刻缺失与并列，以及原有归组和审计。隔离 PostgreSQL 配对归档 1 项通过，确认 `receipt_order.status=matched`、迁移头 `0035` 及资源清理。269 个后端源码文件通过 mypy。该项源码匹配当前候选 `d156c963…`。本机 JUnit 原件 `.artifacts/plan-continuation-20261202-field-webkit/alarm-receipt-order-green.xml`，PostgreSQL 收据 `.artifacts/plan-continuation-20261125/postgres-alarm-receipt-order-final-20261202/result.json`，SHA-256 `66100ea0c0e9809f1b317e7092892c48e7f24a7bd4a6c09218c88090d06f36c8`。

### 弱网工单 WebKit 复验（2026-12-02）

- Windows Playwright 的非持久 WebKit 上下文在写入原件 Blob 时返回 IndexedDB 错误。原 13 项失败、持久上下文的首轮结果及首次环回请求被 CSP 拦截的原件均保留。独立探针核对临时持久配置可以读取和保存同一文件，实际 PUT 字节以环回端点的接收结果核对。
- 使用 Playwright 的 iPhone 15 配置、临时持久 WebKit 和生产前端构建验证 1 项关键路径。关闭并重启浏览器后恢复同一原件和测量，按生产 CSP 配置准入的独立环回端点收到一份原件。完成响应丢失后按原键和原正文取得回执，切换账号后旧回执不可见。两个环回端口和临时配置均已清理。JUnit 原件 `.artifacts/plan-continuation-20261202-field-webkit/webkit-persistent-restart-allowed-origin.xml`，SHA-256 `b017adaa18cf0f9388b5083697b33eb56a4e1768583963868314d96e7846cef2`。受管 Android 和 iOS 实机仍须分别验收。
- 修订夹具的 13 项全套通过 11 项，原件 `.artifacts/plan-continuation-20261202-field-webkit/webkit-persistent-full-allowed-origin.xml`。单独复验上传授权到期后保留原件并取得回执通过。双设备冲突的单独复验曾成功核对已下载的文件名与原件字节，随后在清理步骤超时。滚动测量证明被吸附页脚遮挡的按钮可以移至可点击区域。最后一次 60 秒复验中点击成功，浏览器未报告下载事件，双设备清理闭环仍未验证。JUnit `.artifacts/plan-continuation-20261202-field-webkit/webkit-persistent-conflict-scroll-60s.xml`，SHA-256 `586f0cc66fcd9bff0a250b47d0ef83cdde325a2162a8b0540c579f3f3b2b0f21`。原套件文件保留，修改限于隔离测试夹具。

### 现场与受保护发布交接复核（2026-12-02）

- 修复 `qualify` 中 CARE 冒烟和备份的目录所有权。容器以 UID 10001 写入每次新建的独立私有目录，结束后交回 runner 读取，正常退出和失败均清理临时目录。隔离 Linux 对照使用 UID 1001 运行工作流脚本，CARE 使用当前 API 镜像的实际命令，备份使用私有嵌套文件夹具。旧步骤均因权限失败，修订后读取报告或校验摘要通过，模拟容器退出 42 时仍清理且保留原失败码。复核容器已移除。原件 `.artifacts/plan-continuation-20261202-release-ownership/linux-permission-proof.log`，SHA-256 `c79cbecc76c08aee999d320164a3d7c0ea74938a0f154394e551b158d14bee3a`。 [发布工作流](.github/workflows/release.yml)
- 弱网手册明确后台事件恢复成功但没有前台样本时，以实机试验登记和权威台账核对，合并统计的分母不增加。专家手册补齐开发集、留出集和划分清单，要求确认 `holdout_preflight.paired_bound`，避免将成功写出报告当成已绑定留出集。 [实机试点](docs/runbooks/collection-performance.md#field-evidence-reconnect-pilot) · [专家复核](backend/WORKFLOW_EXPERT_REVIEW.md#查看成对结果)
- 发布和工作流评测定向回归 168 项通过，JUnit 原件 `.artifacts/plan-continuation-20261202-release-ownership/targeted.xml`。CI 与发布通过 Actionlint，发布的 33 个 Bash 步骤通过语法检查。应用候选指纹仍为 `0e559353…`，29 个登记的参考目录全部存在，Git 检出 7 个、源码快照 22 个。
- 17:20 CST 复核 GitHub `main` 仍为 `fed779fa…`。最新 CI 失败，CARE 作业取消且没有 runner，公开 API 返回零发布运行、零环境和空分支规则。此次发布验证覆盖本机脚本和权限，实际场站、受管实机、批准的专家留出集及真实供应商证据、同提交 CI 和受保护发布仍待验收。 [主分支 CI](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949) · [CARE 作业](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949/job/138424230030)

### 同候选全量回归与发布前本机验证（2026-12-02）

- 重新核对 `0e559353…` 的 269 个后端源码、450 个生产构建文件和 34 个集成变更文件。全量回归已冻结 2,460 个用例，比 `e9b66a73…` 新增 44 个用例，覆盖告警归档、图谱取消、发布准备和诊断评测。当前 Python 环境中 170 个已安装版本均匹配 `uv.lock`。计划原件 `.artifacts/plan-continuation-20261125/integrated-alarm-0035-full-backend-20261202/execution-plan.json`。
- 已重验同候选的结构和维护原始报告。其余结构模态、结构权限和 OCR 文档三个真实依赖场景单独补跑，完成后按源码、构建、对象及清理收据核对。Windows 本地进程所有权测试通过，完整 Chromium 预检收集 26 个文件的 122 个用例。现场数据、实机、专家材料和托管发布仍按既定条件验收。
- 30 窗结构模态场景通过，核对 34 份对象原件与临时服务清理。并行负载期间 Neo4j 探针曾超时，随后恢复。保留探针记录和成功报告，原件 `.artifacts/business-e2e/20261201231556-0b9164/report.json`，SHA-256 `82480bc7865114f6fb8e2e8476cf2d3f22cba0445f3eeb4b73cdd10ea4c26bea`。
- 结构权限场景通过，核对组件与传感器权限、混合数据、依赖失败及 Worker 恢复，核对 3 份对象原件和临时服务清理。原件 `.artifacts/business-e2e/20261201233054-ed9d64/report.json`，SHA-256 `a9152d4c43cfd5d29c9ad435868e07b21f4660eb55a945c2e08bffdf43a8fb9c`。
- OCR 文档首轮在等待 Worker 能力就绪时达到 150 秒上限，Worker 日志记录运行时预检失败。保留原浏览器轨迹、日志、失败收据与成功清理证据，原件 `.artifacts/business-e2e/20261201233747-f79baf/`。另行对同一 Docling 输入执行原预检后，再以同一候选和原门槛复验文档场景。架构事实校验、标准启动的 Demo 入口与无有效配置的生产入口检查通过。
- 后端全量 2,460 项执行完毕，2,412 项通过、48 项条件跳过，无失败和错误。全局行覆盖率 79.22%，改动可执行行覆盖率 92.31%，均达到门槛。原始 JUnit 的 48 项跳过对应 43 项常规 PostgreSQL、4 项 CARE 与 1 项真实发布环境及供应商用例。全量收据 `.artifacts/plan-continuation-20261125/integrated-alarm-0035-full-backend-20261202/result.json`，SHA-256 `7c663ad4eb16dd24cef5d71ba73330587001e18393a82540a2c1cea7b2baf4d6`。
- 从文档首轮配置载入同一模型、依赖锁和预检入口。独立预检用时 73.891 秒，通过原有 90 秒时限。原件 `.artifacts/plan-continuation-20261202-pilot-evidence/document-preflight-diagnostic/result.json`，SHA-256 `73f238ef36b2b47b5eecbd55a56a35524b197964959eb6b0ed79bf6ad7679673`。串行分片结束后仅复跑文档，原四份通过收据与首轮失败原件均保留。
- 文档单独复验通过，检查 Worker 停止、排队及恢复，核对扫描页索引和两份对象原件。复验原件 `.artifacts/business-e2e/20261201235031-5f37a0/report.json`，SHA-256 `2a1d4960578d20db34e131dc98486cba953ec3305828a60038d0923174235dbd`。五场景按同一候选核对源码、构建、浏览器 JUnit、清理及共 51 份对象原件。已逐文件对账后端全量的源码清单。联合收据 `.artifacts/plan-continuation-20261202-pilot-evidence/complete-application-reconciliation.json`，SHA-256 `8625a51cbe0f5d8a829894fc7c7e1a55f82b0e816aafdfc4549d28a14115a814`。
- 根据冻结 JUnit 的跳过名单补验，同一候选的 43 项常规 PostgreSQL 契约全部通过，包括十万行工单集合查询的延迟门槛。复核唯一迁移头 `0035_alarm_unassigned_rule`、隔离容器清理和端口关闭。原件 `.artifacts/plan-continuation-20261125/postgres-0e559353-regular-20261202/result.json`，SHA-256 `2ac46cae603fba2511d8f91bc128334290e325c3967c9146069b16bdaf87688e`。
- Chromium 全套件首轮调用采用 `4195`，套件中部分用例显式访问默认 `4179`，对应失败为连接被拒绝。已结束本轮所启动的进程树，核对两个端口均已释放，保留原日志和轨迹。默认端口 `4179` 的无重试复跑另存原件。端口记录 `.artifacts/plan-continuation-20261202-pilot-evidence/windows-chromium-port-attempt.json`。
- 恢复后逐项核对默认端口复跑的 Windows Chromium JUnit，122 项均通过，零失败、错误和跳过。原件 `.artifacts/plan-continuation-20261202-pilot-evidence/windows-canonical-chromium.xml`，SHA-256 `554f0ef728eeaa6668539b67645518ab1c2214a7fbbb3e9db91d777886867d9f`。原切换端口的日志与轨迹继续保留。
- 已用批准归档完成 4 项 CARE 契约，逐条对账同轮全量跳过名单。43 项常规 PostgreSQL 与 4 项 CARE 合计补验 47 项，核对 594 个后端及工作流输入文件、迁移头 `0035` 和隔离资源清理。余一项要求真实发布环境及供应商。联合收据 `.artifacts/plan-continuation-20261125/integrated-0e559353-postgres-reconciliation-20261202.json`，SHA-256 `a474564286ef33950ffb842fc993e356b1270654d3cf91d987c441d1737067ab`。
- 独立 Worker 轮换冒烟通过 1 项真实 TLS FastAPI 和隔离 PostgreSQL 用例。待轮换状态就绪接口返回 503，授权确认后返回 200，数据库保留恰好一份完成回执。Redis 与 MinIO 采用该测试的就绪夹具。核对原候选和资源清理，收据 `.artifacts/plan-continuation-20261202-pilot-evidence/openvigil-worker-rotation-20261202084026-ab9cdb/result.json`，SHA-256 `abe11d8507bac2f42e31071fdf900b12f645e82eaa37db9799496f6acd692c09`。
- API 镜像在暂停前已完成标准构建，导出留有 248,520,704 字节的部分归档。确认原导出进程已结束后，从原不可变镜像 `sha256:6c2340382d573a6cfe997545fe92e32fc77a78ba03ea6187b2fbaeec2e42f977` 在新目录导出。新归档 558,944,256 字节，SHA-256 `06bf42f666f72463836ebe65d2ef1d1d309640ec6951b32b6dcbb94df63e2a24`。逐对象核对 OCI 清单、配置和各层，原构建输入及旧归档留存。API 父镜像收据 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261202084402-7ff302/result.json`，SHA-256 `dd41b61f899644651b05cf81c298d2264c75fbe9c186071427f869277740adc9`。
- 同一 API 镜像在隔离的 PostgreSQL、Redis、MinIO 和 Neo4j TLS 依赖下完成 `0035` 迁移和就绪检查。未受信 Host 返回 400。中断 Redis 时存活 200、就绪 503，恢复后就绪 200。复核 11 项清理及镜像归属标签，供应商调用为零。收据 `.artifacts/plan-continuation-20261125/ov-local-tls-1796201798-086654/result.json`，SHA-256 `0d7ad2b1d581d9aa9588a51eb91a6ba492adb3f4b3a71bedd8fe70765e788b41`。
- 使用发布手册中登记的自托管标签配置 Actionlint 后，CI 与发布工作流通过静态检查。对 51 个 CI Bash 步骤与 33 个发布 Bash 步骤单独做语法检查，均通过。再次核对五个 Compose 项目的容器、网络、卷和 30 个环回端口已释放，Git `HEAD`、索引和受保护配置摘要一致。
- `0e559353…` 的 API、结构、文档三个标准 Linux amd64 镜像均通过本机验证，逐镜像核对 269 个已安装源码文件。两种 Worker 采用同一 API 父摘要。结构探针、文档 OCR 探针及 CARE 容器工作流冒烟通过。OCR 输入包核对 13 个文件，禁网重放与标准文档镜像的 2 页、15 个段落及 9 个表格单元结果一致，暂存资源已清理。OCI 核对收据 `.artifacts/plan-continuation-20261202-0e559353-oci/oci-verified.json`，SHA-256 `48a0c487baa655ca10267741a8c388e1c79aa0e757b92a202dd1e7f82caa8129`。
- 本机总收据将全量后端、五场景、Windows Chromium、Node、PostgreSQL、Worker TLS 与三个 Linux amd64 镜像对账到同一候选，并复核 Git `HEAD`、索引和受保护配置。原件 `.artifacts/plan-continuation-20261202-pilot-evidence/local-acceptance-reconciliation.json`，SHA-256 `a121db6986b6c7b214d5b322c3a7f7df840a26e32474be795bd9717ca46a50a7`。
- 16:40 CST 复核托管状态。`main` 仍指向 `fed779fa…`，最新 CI 失败，CARE 作业取消且未分配 runner。公开 API 返回零发布运行、零环境和空分支规则。实际场站归档、受管设备试验、批准的诊断数据、真实供应商和受保护发布证据仍待取得。 [主分支 CI](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949) · [CARE 作业](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949/job/138424230030)

### 完整试点取证与联测复验（2026-12-02）

- 固定 `09dd9770…` 工作树复验五项真实依赖场景。维护、30 窗结构模态、结构权限、文档均通过，共核对 44 份对象原件。结构场景在图谱读取收到 `KNOWLEDGE_GRAPH_UNAVAILABLE`，API 记录前置校验超时和随后的异步迭代器清理异常。已保留浏览器轨迹、截图、JUnit、API 日志和资源清理结果，原件 `.artifacts/business-e2e/20261201223347-07ce7a/`。五场景原件 `.artifacts/plan-continuation-20261125/pilot-evidence-five-scenarios-20261202/result.json`，SHA-256 `c42cfcd971c62f5f0176517445409fe53c30d59964138d946c9c93177fdde828`。该候选的 TypeScript 和 269 个后端源码的 Linux 目标 Mypy 检查均通过。
- 复现完整告警批次含迟到未归组、单位不符两种合法判定时，同规则对照缺少绑定。复现工单台账的响应正文卡住时，已确认回执后仍阻塞下一次前台恢复。复现持久化诊断缺引用、缺证据字段或证据错绑时，供应商观察仍可使评分通过，或令专家包生成整体报错。隔离阶段的原件分别在 `.artifacts/plan-continuation-20261202-{alarm-unassigned-rule,field-ledger-refresh,ai-persisted-evidence}/`。
- 告警暂存修订通过 43 项本机测试和 5 项真实 PostgreSQL 契约。配对试点有 6 条源回执、5 条原始告警，迟到与单位不符的两种未归组告警均可用接收时持久化的规则进行对照。实际回退到 `0034` 后读到原批次，严格对照拒绝证据缺失；重新升至 `0035` 后历史记录仍保持缺证状态。原件 `.artifacts/plan-continuation-20261202-alarm-unassigned-rule/postgres-staged-0035-retry/result.json`，SHA-256 `c48603452892087f13bebf12a40f0ff11de7aa8aad2da522454755bbc729df6e`。
- 工单台账修订在隔离生产构建通过包体门槛及 19 项无重试 Chromium 测试。卡住的台账正文在 35 秒后取消读取，下一次连网可继续核验权限。台账可单独重试，证据上传和完成命令仍各一次。诊断评分修订让缺失或错绑引用的案例留在分母，专家包生成继续并标记该案例不可评审，评测与留出集共 186 项通过。图谱取消时完成有界迭代器清理并释放内存计数，23 项定向回归通过，原超时分支仍拒绝不完整的读取。
- 四处修订的合并回归通过 238 项，零失败、错误和跳过。依据冻结清单合入工作树，核对 34 个目标的原始内容与写入摘要，并核对 279 个后端源文件及受影响文件。Git 索引、`HEAD` 及受保护配置通过对比。JUnit `.artifacts/plan-continuation-20261202-pilot-evidence/combined-reviewed/combined.xml`，SHA-256 `3cc0477b3e81b360490661d5d7104fbbbc705536913840e997809ac1a5c4910d`。
- 工作树候选 `0e559353f1db55d2d4a405bcf5651685ed2258f449118e251e4b88ba41f32dd4` 的生产构建、包体门槛、8 个变更源码的 Mypy 和唯一迁移头 `0035_alarm_unassigned_rule` 校验通过。364 项 Node 回归、19 项无重试 Chromium 回归皆通过。原件 `.artifacts/plan-continuation-20261202-pilot-evidence/integrated-{bundle.log,frontend-coverage.log,browser.xml}`。已独立复核前一候选五个隔离项目均已清理，30 个环回端口分配均已释放。
- 同候选的 5 项隔离 PostgreSQL 告警契约再次通过，独立结构联测沿用原时限通过，核对 7 份对象原件及审计与清理收据。本轮 API 原件无图谱读取超时和异步清理异常。两项运行均逐文件核对同一份 269 个后端源码摘要。PostgreSQL 原件 `.artifacts/plan-continuation-20261125/postgres-integrated-alarm-0035-20261202/result.json`，SHA-256 `cabc27d4d5aef2d0709eaa8ac82d37b1f5c727ae768fb61d5d808e836127a3a8`。结构原件 `.artifacts/business-e2e/20261201230609-b052f8/report.json`，SHA-256 `a6c9dccf862355262f863149a374235f9882c950567a8234e52ea1ee46a9ddbe`。
- 同候选的维护场景通过，独立核对 WT-023 评测、双设备竞争回执及 5 份对象原件。结构与维护共核对 12 份对象原件、269 个后端源码、450 个生产构建文件。复核容器、卷、网络和端口清理及受保护配置和 Git 索引。维护原件 `.artifacts/business-e2e/20261201230945-b7258b/report.json`，SHA-256 `023ea8fe84c03523009088e996436717b331614be94f8cca7cebb199d827789a`。合并收据 `.artifacts/plan-continuation-20261202-pilot-evidence/integrated-reconciliation.json`，SHA-256 `15dbf19ee27aa7364ad5571025f27d30b8b274a4f59ef89ebf9b5cce763bb9c3`。这两项联测及定向回归归属 `0e559353…`，同候选的其余三个场景、全量后端和制品门禁另有待验收。
- 复核 GitHub `main` 仍为 `fed779fa…`。最近 CI 已完成且失败，发布工作流的运行数为零。正式场站试点、实机、专家及真实供应商验收继续等待外部输入。 [GitHub CI](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949)

### 试点指标与评审包核对（2026-12-02）

- 告警配对报告修订跨班次的重复 Mission 口径。按持久化创建时间识别同组首条，按源告警发生时间归班次，旧快照按源事件顺序并记录实际口径。配对反例在旧实现把重复条目计入后一班，修订后归入前一班，旧快照回退也通过。告警试点、归组和 WT-023 的 23 项本机回归通过。原件 `.artifacts/plan-continuation-20261202-alarm-mission-order/{red,green}.xml`。
- 专家评审包可复现接纳审核目标错绑和五类审核缺失的案例。修订要求已持久化审核匹配同一推荐方案。两个反例保留不可评审状态及分母，合格案例的业务分类与定量主张继续供专家复核。评审、评分、留出集、对照和工作流矩阵的 182 项本机测试全部通过。原件 `.artifacts/plan-continuation-20261202-pilot-evidence/expert-{red,green}.xml`，操作手册 `backend/WORKFLOW_EXPERT_REVIEW.md`。
- 使用 `e9b66a73…` 前端构建复现权限读取阶段被隐藏中断的弱网尝试漏计。修订将已开始的前台恢复计入删失，同一草稿重新可见后沿用原提交键。新候选 `09dd97702cbf7dd0fef1b1385a9812f67b9c5cf383fb754842faea53587f12e0` 构建和包体门槛通过，364 项 Node 用例、18 项无重试 Chromium 验证通过。浏览器反例与修订后的原件分别为 `.artifacts/plan-continuation-20261202-field-auth-censor/red.xml` 和 `.artifacts/plan-continuation-20261202-pilot-evidence/browser.xml`。 [恢复口径](docs/runbooks/collection-performance.md#field-evidence-reconnect-pilot)
- 同候选通过隔离 PostgreSQL 的 5 项告警契约和真实依赖维护场景。复验核对两次运行的 269 个后端源码文件、维护场景的 450 个前端构建文件，以及 WT-023 评测、弱网双设备竞争和 5 份对象原件。临时容器、网络、卷和端口均已清理，Git 索引和受保护配置未变。PostgreSQL 原件 `.artifacts/plan-continuation-20261125/postgres-pilot-mission-order-20261202/result.json`，SHA-256 `6868e29830b4092e95b6ae37bf8db9821561efd520ad8f484f42073abad3c4b7`。维护原件 `.artifacts/business-e2e/20261201222357-22d2c3/report.json`，SHA-256 `cb4c60144529f6b6ede5d4857cce946254d3ad94b0e7656fc4ced7c9be6da1e4`。
- 已再次逐项核对方案中登记的 29 个本地源码目录及 127,220 个条目，7 个 Git 检出的提交与清单一致。方案保存在 `docs/open-source-research-and-implementation-2026-11-24.md`，当前命中仓库 `/docs/*` 忽略规则。场站与 OEM 规则、实机对账、获批的专家留出集和供应商，以及同提交托管验收仍待外部证据。本机新增验证适用于上述定向范围，五场景、全量后端及三类镜像汇总仍对应 `e9b66a73…`。

### 镜像制品与两阶段发布（2026-12-02）

- 复现原发布流程的时序问题。它在构建前要求已登记独立验收 ZIP，又为每次运行重新构建带 provenance 的镜像。用同一最小构建输入禁网生成两份 OCI，镜像索引和证明摘要均不同。实验收据 `.artifacts/plan-continuation-20261202-e9-oci/provenance-digest/result.json`。 [Docker 构建证明说明](https://docs.docker.com/build/metadata/attestations/slsa-provenance/)
- 受保护工作流现分为 `prepare` 和 `qualify`。准备阶段签名、扫描并记录三个不可变镜像及业务 CI、OCR 输入和发布策略。资格阶段从同仓库同提交的成功准备尝试导入收据，核对三个构建证明后按原摘要执行现有门禁。原件 `.artifacts/plan-continuation-20261202-e9-oci/release-contracts-final.xml` 记录 266 项测试通过，零失败、错误和跳过。Actionlint 1.7.12 通过，33 个 Bash 运行步骤通过语法检查。发行流程改动独立验证，应用源码、前端构建与 `e9b66a73…` 业务候选保持一致。 [发布手册](docs/runbooks/release-acceptance.md#先准备镜像再执行验收)
- `e9b66a73…` 的 API、结构及文档三个标准 Linux amd64 镜像完成本机验证，每个镜像均核对 269 个已安装 Python 文件。首次结构镜像依赖下载遇到上游读超时，保留失败原件，以同一 API 父摘要和同一配方重试通过。结构 FDD、文档禁网 OCR、CARE 断点恢复及幂等运行均通过。文档探针核对 2 页、15 个段落、9 个表格单元格和数值复核标志。
- 同一 API 镜像在四项 TLS 依赖下完成迁移和就绪检查。Redis 故障时存活为 200、就绪为 503，恢复后就绪为 200，临时资源清理通过。OCR 输入 ZIP 复验通过，官方暂存逻辑校验 13 个文件，禁网复跑输出与标准文档镜像探针相符。当前 OCI、运行、OCR 和发布契约联合收据 `.artifacts/plan-continuation-20261202-e9-oci/reconciliation.json`，SHA-256 `a7003add1f9d64ecc289e3176afa4040c031ec61b55c77df603e412db812c367`。受保护的镜像准备和资格阶段仍待 GitHub 上执行。

### 历史评测天气时点复核（2026-12-02）

- 暂停前的候选 `5fe8c229…` 五项真实依赖场景均通过，核对同一后端和构建、51 份对象原件、浏览器 JUnit 与资源清理。复核确认五个 Compose 项目无残留容器、网络或卷，30 个环回端口均关闭。原件 `.artifacts/plan-continuation-20261125/pilot-workflow-five-scenarios-20261126/result.json`，SHA-256 `93ae7c59dab62b6131b9f150aeef84581879e325844d2127726b003f93621c91`。
- 用实际生产编排和固定的 2099 年运行时钟复验。初版反例沿用机组级授权，该授权本身就不能读取场站天气。复验分别保留机组级授权和声明了 `asset` 读权限的模拟场站授权。只有后者应返回 `EVAL1-WEATHER`，绕过时点修订后该分支按预期失败。软件评测现仅在当前案例的 Outbox 执行期间使用冻结的 `as_of`，退出时恢复默认时间来源。两个授权分支通过，均保持人审停点和零审批、工单写入。原件 `.artifacts/plan-continuation-20261202-weather-clock/authorized-{red,green}.xml`。 [评测手册](backend/WORKFLOW_EVALUATION.md#输入与标签)
- 将同一场站天气读取权限纳入独立评分。复现仅机组授权、缺资产数据域、实体授权不匹配三个误通过，修订后这三类记录都无法进入专家评审主张。定向评分和专家评审 97 项通过，零失败与跳过。独立 CLI 用模拟授权的历史输入确认推荐 `EVAL1-WEATHER`，到达人审后清理通过，审批、工单、供应商调用均为零。原件 `.artifacts/plan-continuation-20261202-weather-scope/green.xml` 与 `.artifacts/plan-continuation-20261202-weather-clock/approved-fixture/run.json`。
- 新候选 `e9b66a73…` 的锁定后端全量 2,416 项，2,368 项通过、48 项条件跳过，零失败和错误。冻结清单与当前字节相符，全局行覆盖率 79.20%，改动可执行行覆盖率 92.16%，Linux 目标类型检查覆盖 269 个文件，通过。首轮收集后又修订了天气权限评分和测试输入，已停止该轮并保留日志。复验原件 `.artifacts/plan-continuation-20261125/weather-scope-clock-full-backend-20261202/result.json`，SHA-256 `90cbe76a9f2381b04a378cb657f3bc03ab344d83e3a042e1bedc19e7a7d8a9f3`。
- 48 个条件跳过用例与上一轮归档逐项相同。隔离 PostgreSQL 补验通过 43 项常规契约及 4 项 CARE 契约。常规组独立测量了十万行工单查询门槛，CARE 使用批准归档覆盖离线、全规模及业务纵向链路。核对 591 个冻结文件摘要、迁移头、归档摘要、临时容器清理和端口关闭。余一项需要真实发布环境与供应商。对账收据 `.artifacts/plan-continuation-20261202-weather-clock/postgres-reconciliation.json`，SHA-256 `0ae525a240f20ad2fade135ba1e75cc6a8aaede4f6823f36bc4acf9aac685248`。
- 同一新候选的五个真实依赖场景全部通过。维护、普通结构、结构模态、结构权限、文档分别核对 5、7、34、3、2 份对象原件，共 51 份。逐项核对 269 个后端源文件、生产前端构建、浏览器 JUnit、Git 索引与根环境保护。实查五个临时 Compose 项目无残留容器、网络或卷，30 个环回端口均已关闭。全量与五场景联合收据 `.artifacts/plan-continuation-20261125/weather-scope-clock-reconciliation-20261202.json`，SHA-256 `24e9407d7630b915011d48566a0807174d5a1ea641b2b9ef2a8f334b681b6df5`。
- 12 月 2 日复核公开 GitHub 状态。主分支仍为 `fed779f`，最近主分支 CI 终态仍为失败，CARE 在上一轮未获分配运行器。发布流程运行数为零，公开环境列表未列出 `production-release`，主分支保护字段为 `false` 且公开分支规则为空。仓库管理员需核验专用 runner，配置保护环境和分支规则，再以实际候选提交验收。 [主分支 CI](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949) · [发布工作流](https://github.com/Ninemilo/OpenVigil/actions/workflows/release.yml) · [环境列表](https://api.github.com/repos/Ninemilo/OpenVigil/environments) · [主分支规则](https://api.github.com/repos/Ninemilo/OpenVigil/rules/branches/main)

### 试点恢复与发布操作复核

- 发布验收手册明确业务场景重跑需用 **Re-run all jobs**。局部重跑保留旧构建或场景结果，当前汇总按同一次尝试编号取件。OCR 发布输入交接补齐包摘要与模型清单摘要两项独立配置。业务矩阵及发布收据定向回归 107 项通过，原件 `.artifacts/plan-continuation-20261126-next-release-readiness/release-contracts.xml`。 [发布验收手册](docs/runbooks/release-acceptance.md#主分支-ci-的执行前提)
- 使用 `f85daa9e…` 生产构建复现弱网授权读取悬挂。锁定 Node 分别复现会话响应头停滞和工单响应正文截断。修订以同一 35 秒期限读取完整会话和工单权限，覆盖一次读审计重试；超时仍保留原件及请求键，并释放提交租约。新构建的真实浏览器在工单请求停滞后恢复，核对原件只上传一次、完成命令仍使用原键。单测红绿原件 `.artifacts/field-read-deadline-20261126/`。
- 告警详情时间线增加独立游标，可回查被后续事件挤出首屏的严重度升级。保留最新 50 条首屏、原始成员分页及授权约束。告警与试点定向 14 项通过，真实 PostgreSQL 告警契约 5 项通过。测试执行环境曾中断，按收据清理该次的容器与端口后另行重跑。红绿原件 `.artifacts/alarm-timeline-pagination-20261126/`；数据库绿收据 `.artifacts/plan-continuation-20261125/postgres-alarm-history-5fe8c229-resumed-20261126/result.json`。
- 告警和工单的生产构建通过包体门槛，17 项 Chromium 回归无重试通过。Node 全量 364 项通过，覆盖率达到门槛。首次全量发现执行进度链接指向 Git 忽略的本地调研文档，改为文本路径并保留首次失败原件。前端收据 `.artifacts/plan-continuation-20261126-next-release-readiness/`。
- AI 独立评分以冻结场站、有效时段和适用性校验非空推荐天气窗。伪造、异场站、不适用及在冻结时点已结束的窗口不能进入专家主张包。确定性推理去掉写死的天气 ID，以旧版 WT-023 输入重跑仍到达人审，审批、工单与供应商调用均为零。正在复核有效历史窗口与执行日期的关系。原件 `.artifacts/workflow-eval-weather-window-20261126/`。

### 当前候选的数据库与发布输入交接

- 单独复核了调研清单和本地源码索引的 29 个正式目录，共 127,220 个跟踪条目或源码文件。7 个 Git 检出核对上游地址、固定提交、跟踪条目数和工作树状态，22 个快照核对文件数，InvenTree 和 MLflow 两个快照另复算 12,863 个文件的 SHA-256 与 Git blob。本地调研文档 `docs/open-source-research-and-implementation-2026-11-24.md` 补充了当前实现入口、试点顺序和外部验收条件。
- 候选 `f85daa9e…` 的 43 项常规 PostgreSQL 契约和 4 项 CARE 契约全部通过。常规组含五项告警契约和十万行工单查询门槛，CARE 使用已批准的历史归档，覆盖离线、全规模和业务纵向链路。核对了 591 个冻结后端及 CI 输入摘要、迁移头、CARE 归档摘要、临时资源清理及端口关闭。47 项均与全量回归的 48 个条件跳过身份匹配，剩余一项需要受保护发布环境和真实供应商。联合收据 `.artifacts/plan-continuation-20261126-f85-completion/postgres-reconciliation.json`，SHA-256 `568fabed5f2d223e420f5f7455dceee430b8806b8be604797cfb0858472cbcbe`。
- 已复核可交付给发布管理员的 OCR 输入包。正式暂存脚本校验 13 个文件，使用当前已验证的文档 OCI 镜像禁网复跑，输出与候选探针一致。原包 `.artifacts/improvements-20261111/ocr-release-preflight-v1/windops-document-inputs.zip`，SHA-256 `a1baad177fc56b67adf2d96e992824d27795033b4cc497b28034bc8e69b4a284`。本机收据 `.artifacts/plan-continuation-20261126-f85-completion/ocr-input-proof/result.json`，SHA-256 `40d3cc4449629cac084a44c927a96ddbc1a586f2a62679566b92861ffbe841c5`。发布管理员需为 `production-release` 配置受保护的 HTTPS 地址 `WINDOPS_DOCUMENT_INPUTS_URL`、包摘要 `WINDOPS_DOCUMENT_INPUTS_SHA256`、包内模型清单摘要 `WINDOPS_DOCUMENT_MODEL_MANIFEST_SHA256` 和只读下载密钥 `WINDOPS_DOCUMENT_INPUTS_TOKEN`，再按受保护流程验收。该包的模型清单摘要为 `811ead7bd95a4498960e57be7f09c5e4cbc1de5a4a6ebf381c775e15565a1350`。 [发布配置](.github/workflows/release.yml)
- 数据库补验冻结后，补写评测手册中专家评审文件摘要不匹配时的 `compare` 退出行为。发送声明与专家评审合同定向复验 16 项通过。该手册是此后冻结清单内唯一的文件改动，生产候选指纹仍为 `f85daa9e…`。JUnit 原件 `.artifacts/plan-continuation-20261126-f85-completion/eval-documentation-check/junit.xml`。 [评测手册](backend/WORKFLOW_EVALUATION.md#证据与评分边界)

### 分享时间窗、预签与评测证据复核

- 用上一候选的已核验生产构建复现告警分享窗口截到分钟，同时通过正式流程和独立 SQLite 业务夹具复现影子组可从正式详情入口取得。修订保留未编辑的绝对时间，按实际时点校验起止顺序，正式面板通过 `group_mode=grouped` 查询。旧详情请求与显式影子查询继续可用。告警及试点后端定向回归 21/21。浏览器红测 `.artifacts/alarm-share-precise-window-20261126/red.chromium.json`，后端红绿报告 `.artifacts/plan-continuation-20261126-recovery/`。
- 半截预签响应复现草稿租约持续占用。预签与完成 POST 共用 35 秒期限，断网或超时保留原件、冻结正文和请求键并释放租约，恢复后只上传一次。锁定 Node 定向 40 项通过，失败与复测原件 `.artifacts/field-presign-deadline-20261126/`。
- 评测复现仅有接收历史的非目标事件能够冒充遥测证据，以及另有诊断成功的案例仍被判为合格拒答。修订核对实际导入的同机组 SCADA 样本及其接收记录，保留目标告警及源事件标识。合格拒答要求唯一一次诊断执行在预期门禁失败。定向回归 142 项通过，两套现有报告重新评分均为 5/5，WT-023 原件继续通过七条来源绑定与人审停点。原件 `.artifacts/workflow-eval-telemetry-and-refusal-20261126/`。
- Node 22 重新构建生产前端，包体达到门槛。361 项前端测试、覆盖率门槛及 15 项告警和弱网 Chromium 用例通过。后端格式与检查通过，Linux 目标类型检查覆盖 269 个源码文件。新候选指纹 `f85daa9eece781aa08c341a88eb3ad762caf8ff6f4c6844d6ade83f00bfc2752`，文件清单及之前保留的 450 个构建文件都存于 `.artifacts/plan-continuation-20261126-recovery/`。候选文件 SHA-256 `2f487f5f8f61f3e3c1cb865fc5f225b872aab96206b4b79ef0f2d53d23f83eab`。同候选五真实依赖场景开始执行。
- 新候选的维护场景通过，逐层核对应用按原绝对窗口查询正式组、浏览器审批、权威工单回执、五份原件和 WT-023 软件评测的人审停点。原报告 `.artifacts/business-e2e/20261126045122-acca8a/report.json`，SHA-256 `0d4699a0f7333f8dfa0dac6bb2ec0eea9e9308ce5e37521200e179c1f8642fdf`。清理与相同候选核对通过，候选收据 `.artifacts/plan-continuation-20261125/f85daa9e-oci-input.json`。
- 普通结构场景同一候选通过，独立核对七份对象原件和清理。原报告 `.artifacts/business-e2e/20261126045353-782187/report.json`，SHA-256 `c5c9c35d83db5224935db4755d6d1f7bceb4fc8471c261dfbc9d91c98a8a79c3`。锁定解释器重新收集 2,403 个后端用例，上一候选的 2,397 个身份全部保留，新增六个用例都与已通过的定向 JUnit 逐项匹配。对照收据 `.artifacts/plan-continuation-20261126-recovery/backend-case-inventory/comparison.json`，SHA-256 `26e2b13875b43e18dba086f8f0433378149d2b30875991d4dc05952a65d2edeb`。
- 结构模态场景同一候选通过，验证 30 个基线窗和工单后复测，核对 34 份对象原件及清理。原报告 `.artifacts/business-e2e/20261126045655-ce2a78/report.json`，SHA-256 `e3f74c65ecd561d9d2776bf5c09a2f844c1c48b989225cce145bc9a8f0238727`。
- `f85daa9e…` 的五个真实依赖场景全部通过，逐项核对同一后端源码和生产前端构建、51 份对象原件及资源清理。文档场景保留实际 OCR 和工作进程停启证据。矩阵收据 `.artifacts/plan-continuation-20261125/recovery-evidence-five-scenarios-20261126/result.json`，SHA-256 `b3752b23f59b921c7e735479db8f2d9958c54a59f82191334b21047ee1ea7acd`。
- 同候选的 API、结构和标准文档三个 Linux amd64 制品通过运行探针，各核对 269 个应用源码文件。标准禁网 OCR 提取 2 页、15 个段落和 9 个表格单元格，保留数值复核标志。API 镜像完成四项 TLS 依赖与迁移，Redis 中断时就绪 503、存活 200，恢复后就绪 200。临时资源清理和工作树检查通过。联合收据 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261126051658-0a9c0e/candidate-artifacts-and-readiness.json`，SHA-256 `56228af85084bdddca5b6fb64cdce20c771c8521644123e091c965b3b91c5941`。
- 同候选的锁定后端全量执行 2,403 项，2,355 项通过、48 项条件跳过，零失败和错误。48 个跳过身份与上一候选逐项一致。整体行覆盖率 79.17%，改动可执行行覆盖率 91.94%，两者均达到门槛。九分片原件、269 个源码摘要、五场景与制品收据都绑定同一个候选指纹。全量与五场景联合收据 `.artifacts/plan-continuation-20261125/recovery-evidence-candidate-locked-20261126.json`，SHA-256 `199c305fa5d9eeb2e58096dac40e6a70f291c57d3250ab2dbe0768f168abe58d`。
- 在独立 PostgreSQL 上补验本候选的五个告警合同，逐项匹配全量跳过清单和 591 个后端与 CI 输入摘要。迁移头、临时资源清理及端口关闭通过。对账收据 `.artifacts/plan-continuation-20261125/recovery-evidence-postgres-alarm-reconciliation-20261126.json`，SHA-256 `97a234d145f9b43fe507b89461685339cdb7ab36e53807e2f26678ce4429bbcf`。仍缺已批准的真实场站及移动设备试点材料、专家留出集和供应商所需授权，以及同提交受保护的 CI 与发布证据。已核对的主分支 CI 第 1 次尝试终态仍为失败。 [已发布 CI](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949)

### 当前候选五场景和发布前证据

- `d97cb1a2…` 的五个真实依赖场景全部通过，逐一核对同一后端清单、生产前端构建、原报告与浏览器 JUnit。维护、普通结构、结构权限、文档和结构模态分别核对 5、7、3、2 和 34 份对象原件，合计 51 份。文档验证真实 OCR 及 worker 停止与恢复，结构模态验证 30 个基线窗和工单后复测。清理通过。矩阵原件 `.artifacts/plan-continuation-20261125/evaluation-gate-five-scenarios-20261126/result.json`，SHA-256 `b5d6aa1375d22613bc0a2fc92fb8bc87329ac16654876a97b0830578fbca872a`。
- 使用当前评分器和专家包生成器重评同一候选的五例软件评测原件。269 个源码摘要与当前工作树及维护原件逐项一致，评分完全复现 5/5，专家包含三例可评审、两例合格拒答和六条待专家确认的主张。审批与工单计数为零。离线收据 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/offline-rescore-exact-current-20261126.json`，SHA-256 `540b9319744b157ac9a0114f6835fc84cb11c968618267e719e1e97a4d2ef403`。
- 通过 GitHub Jobs 结论及有权限的作业日志复核已发布的 `fed779f`。前端唯一失败为全局 CSS 规则流摘要，Linux 后端为九项 Windows ctypes 类型错误，浏览器作业未通过 Windows 本机进程所有权前置自检，文档作业的解析器或输入路径被物理目录边界拒绝，业务汇总因此失败。CARE 等待专用运行器满 24 小时后取消，发布工作流无运行。Node 22 当前工作树重跑原 CSS 摘要用例通过。结构化诊断 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/published-ci-diagnosis-20261126.json`。 [已发布 CI](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949) · [发布工作流](https://github.com/Ninemilo/OpenVigil/actions/workflows/release.yml)
- 当前 Windows 工作树用独立 PowerShell 执行同一所有权自检，退出 0，无残留测试哨兵。覆盖 CIM 字段暂缺时重查、已知不匹配立即拒绝、停止幂等和端口保留。收据 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/published-ci-current-windows-ownership-recheck.log`。当前文档 CI 以复制方式生成项目内 Python，仍按锁定哈希安装；既有 Linux 探针对照证明相同边界会拒绝目录外的符号链接解释器并接受项目内副本。同候选托管 CI 待运行。
- 远端日志的九项类型错误分别来自两个 Windows 采样实现。当前 Linux 目标类型检查的缓存核对为 `platform=linux`，两模块原始字节均与缓存身份一致，269 文件的最终类型检查原件摘要 `d1551d7505b0f72e670f7ce485f48a41f695599319658d225ef15e5bd153fc9f`。工作树保留 Windows 原生采样及 Linux 的独立采样路径。
- 用锁定解释器重新收集当前后端用例，当前 2,397 项，上一候选的 2,383 项身份全部保留，新增 14 项与工作树直接通过的 JUnit 用例逐项相同。收集对照 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/current-backend-case-inventory/comparison.json`，SHA-256 `d37213722e43ddd2ec60caf2af8ae8afc82888bfcadbe5d102afa464eb4b3157`。冻结输入清单 1,179 项，差异仅为评测五个源码文件、三个测试文件和评测手册。
- 用本轮五份真实依赖原件的原始字节测试发布门禁。失败的已发布运行先被作业结论拦截。单独验证身份限制时，同样的五份本机报告也不能绑定到该运行的第 1 次尝试。两条反例均通过且无 CI 矩阵收据生成。收据 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/pre-release-local-verdict-rejection.json`，SHA-256 `ec21dab220e3cfaa300714a6e47ce2f74f41c8be5571c1391be5d1fed3ddac73`。
- 同一候选已构建并核验三个 Linux amd64 制品，各核对镜像内 269 个应用源码文件。API 清单为 `sha256:d7f176f222bae366dbd70f9325a700d0a018781c20987c2c07b6249baf8f8354`，结构和文档镜像均以该摘要为父镜像。标准文档配方的禁网 OCR 提取 2 页、15 个段落和 9 个表格单元格，保留数值复核标志。结构合成探针和 CARE 工作负载回放也通过。构建上下文 SHA-256 `b53e61ce0f001f8b1b5e5a4ec6a724f440918a0f53771978ec842a630d6b9bfb`。
- API 使用上述镜像在隔离环境通过生产配置演练。四项 TLS 依赖就绪，镜像内迁移到 `0034_alarm_grouping`，Docker 健康检查通过。Redis 中断时存活检查 200、就绪检查 503，恢复后就绪检查 200。临时配置、容器、卷及网络清理通过，Git 和环境文件检查通过。联合制品收据 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261126032919-fcdc69/candidate-artifacts-and-readiness.json`，SHA-256 `c4953a49b21dcba4ef4e98bf2ce0a20985c6331250279340b671527770c7a93e`。
- `d97cb1a2…` 的锁定后端全量回归 2,397 项，2,349 项通过，48 项条件跳过，零失败和错误。九分片的 JUnit 用例身份唯一，48 项跳过的测试身份与上一锁定候选逐项一致。全局行覆盖率 79.18%，改动可执行行覆盖率 92.05%，均达到门槛。同一 269 个源码摘要匹配五场景联合构建。联合收据 `.artifacts/plan-continuation-20261125/evaluation-gate-candidate-locked-20261126.json`，SHA-256 `6763b3c8a294a9243d30466a16429e68bb440316635be880ce00a47f8b689d1d`。
- 隔离 PostgreSQL 常规组首轮 43/43，包含 10 万行工单筛选 500 ms 性能门槛。CARE 离线、全量和纵向三库初次执行 4/4，七份已批准归档清单摘要保持一致。迁移头、资源及绑定端口清理通过，并按两套临时容器 ID 复核无残留。对原始跳过的 48 项逐例对账，47 项补验通过，余一项依赖受保护的真实发布服务与供应商。联合收据核对 591 个后端与 CI 输入摘要，路径 `.artifacts/plan-continuation-20261125/evaluation-gate-postgres-reconciliation-20261126.json`，SHA-256 `7a05961b043c64741f2c1ae2fe89382928a381692e7b3b0dedf95c9aace40ecb`。

### AI 人审停点和公开资料定位复核

- `e61ad759…` 的既有维护场景收据重读后匹配本机前端与后端清单，其余四个场景沿用同一候选继续验证。首轮归档目录 `.artifacts/plan-continuation-20261125/visibility-holdout-five-scenarios-20261125/`。
- 复现合格公开状态夹带审批标识、工单标识或超前流程阶段时，旧父进程收据、独立评分和专家包仍接受报告。另复现拒答状态夹带审批标识。四个反例均失败，旧报告缺少可选字段及保留合法草拟决策的两个对照通过。原件 `.artifacts/workflow-eval-human-approval-boundary-20261125/`。
- 复现诊断结论或审核摘要里的未知站内资料链接绕过旧评分和专家包，供应商观察器也保留了同类模型输出。三条反例失败，三条授权对照通过，对照覆盖授权链接、结构化引用、普通日志和冻结原文摘录。原件 `.artifacts/workflow-eval-public-document-links-20261125/`。两项修订在隔离源码副本构建，工作树在真实依赖验证完结前保持冻结。
- 两项修订的隔离源码回归 178/178，Ruff 检查通过。人审和资料定位定向反例 14/14，其中含共享授权链接前缀的非法资料标识。隔离父进程重新核对既有 WT-023 的原报告，生成的执行收据与归档原收据一致。收据 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/`。
- 旧候选的普通结构和结构权限场景相继通过，核对七份和三份对象原件。首次文档回归以浏览器挑战超时终止，浏览器工作进程异常退出，文档预检日志记录失败，临时资源、Git 索引和环境文件通过清理与保护检查。原报告 `.artifacts/business-e2e/20261125100722-4795c9/report.json`，SHA-256 `22bcc1c6a9b1e01ad6bce80815dd4a4f8197f08601845a493de0b58525f35016`。
- 结构模态完成 30 个基线窗与工单后复测，核查 34 份对象原件。同一旧候选首次矩阵通过四个场景，核查 49 份对象原件。文档按原默认设置单独复测。
- 隔离源码使用类型收窄显式表达公开状态约束。最终隔离稿 Ruff 通过，Linux 平台类型检查覆盖 269 个源码文件。同版本重新执行全部 178 项定向回归，零失败和跳过。原件 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/staged-final.xml`，SHA-256 `48d4e48e34b23c28d1dd95d4ad772905b244725f5c0553a763cbd602958b47b4`。
- 文档按默认门限复测通过，核对 OCR、进程停止和恢复，以及两份对象原件。冻结候选 `e61ad759…` 的五个真实依赖场景全部通过，核对同一后端与前端构建、清理记录与 51 份对象原件。合并收据 `.artifacts/plan-continuation-20261125/visibility-holdout-five-scenarios-retry-20261126/result.json`，SHA-256 `8464f391cd93127ef25634d7db138e1bddb99c5bb94fcb9751903195001ff8a0`。
- 两项 AI 修订在旧候选所有验证进程退出后进入工作树，五个产品源码文件切换前逐一核对基线摘要，切换后逐一匹配已通过回归的隔离副本。候选 `d97cb1a2122692a9ed36e08a311c9e1bff2166f1ba5581e40464685f116830d3` 复用原前端构建。切换收据 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/applied-sources.json`。
- 新候选工作树直接通过 14 项人审和资料定位回归，Ruff 与 Git 差异检查通过。原件 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/worktree-focused.xml`，SHA-256 `d16dfbb24fbfd542f911bb25c2b95a4863b88c3a8a3aec5eb27e3986b09316d4`。
- 同一新候选的真实依赖维护场景通过。Chromium、Worker、FastAPI、PostgreSQL、Redis、MinIO 与 Neo4j 贯通告警、工单证据及 WT-023 软件评测，核对五份对象原件和人审停点。父子进程均退出 0，环境文件与 Git 索引保护通过，按独立项目标签复核无残留容器、卷、网络或进程清理错误。收据 `.artifacts/plan-continuation-20261125/evaluation-gate-proof-20261125/maintenance/result.json`，SHA-256 `50329e21be69d74fafdb7fc9cccdede2ca91da6dc47ba8f2fe1225e026bc9a98`。远端同提交受保护 CI 与发布、真实场站、专家与供应商仍待外部验收。

### 前台恢复与留出样本隔离复核

- 冻结候选 `35b821e4…` 的五个真实依赖场景全部通过。补验结构权限和结构模态，分别核对三份和 34 份对象原件。合并五个场景时复核了源码、前端构建、原始报告字节和资源清理，最终核对 51 份对象原件。联合收据 `.artifacts/plan-continuation-20261125/trial-evidence-bindings-five-scenarios-20261125/result.json`，SHA-256 `fb450ee47d87d1943f1258be9e96cf98535cd8069058f9e30eadf52c4f0d1a49`。
- 聚合关闭开关的隔离 ASGI 探针通过。关闭规则后新异常独立创建 Mission，原组仍有两条成员，旧源事件重放保持同一原始告警及主 Mission。组变化事件数保持 2，五条授权读取审计已落库。探针及收据 `.artifacts/plan-continuation-20261125/alarm-grouping-rollback-probe-20261125/` 绑定 `35b821e4…` 的完整后端源码与前端构建。
- 弱网前台统计缺口用组件内存探针复现。页面全程隐藏并触发 `online` 时，旧实现仍发送一次，且前台报告记录一次成功。两项新增 Chromium 回归在原构建均复现失败，分别断言隐藏重连不得进入恢复以及前台预签途中转为隐藏应释放租约。隔离组件通过三项内存复验，包括快速隐藏再显示和取消租约等待计时器。原始浏览器失败在 `.artifacts/plan-continuation-20261125/visibility-and-holdout-20261125/browser-red.xml`。
- AI 留出集预查旧实现仅核对两侧目标告警、输入事实与声明血缘。两侧的目标源事件可作为对侧实际可查询的 SCADA 样本导入，并被误计为共享背景。三种交叉样本、供应商父进程准入及旧工作进程收据五个反例已复现，真正共享背景的两个控制均通过。离线隔离副本加入双向核对，前置准入新证据为 `target_event_in_opposite_samples`，历史报告仍可读取。失败原件 `.artifacts/workflow-eval-cross-split-samples-20261125/`。隔离副本的留出集回归 52/52，收据 `.artifacts/plan-continuation-20261125/visibility-and-holdout-20261125/staged-holdout.xml`。
- 在完成原候选矩阵及浏览器反例之后，两项修订进入工作树。三个产品文件的原始摘要均逐项匹配 `35b821e4…` 基线，并与隔离验证的修订字节核对。切换凭据 `.artifacts/plan-continuation-20261125/visibility-and-holdout-20261125/applied-sources.json`。
- 新候选 `e61ad759cb4c8a14ed29b0d65f2f7b2a481cbe7a6163154d20d057b961f16234` 通过当前工作树 94 项后端定向回归、Ruff 和 269 个源码文件的 Linux 平台类型检查。Node 22.23.5 的前端格式、ESLint、TypeScript、生产构建及包体门槛通过。358 项 Node 用例全部通过，行、分支、函数覆盖率分别为 93.51%、55.28%、36.35%。
- 新构建的弱网与告警 Chromium 用例 14/14 通过。两项新用例核对隐藏时无新发送及无前台成功样本、恢复可见后的权限检查与原键提交，以及在途预签被中止后释放租约和记录删失。旧双页任务竞争回归继续通过。收据 `.artifacts/plan-continuation-20261125/visibility-and-holdout-20261125/`。
- 同一 `e61ad759…` 候选的真实依赖维护场景通过。Node 22.23.5 Chromium 贯通告警、人工审核、弱网工单及独立软件评测人审停点，核对五份对象原件。原始报告及浏览器收据通过验证，临时依赖清理、Git 索引和项目环境文件通过核对。原件 `.artifacts/business-e2e/20261125092401-fd5f31/report.json`，候选收据 `.artifacts/plan-continuation-20261125/visibility-and-holdout-20261125/maintenance/result.json`。
- `e61ad759…` 的锁定后端全量回归收集 2,383 项，2,335 项通过，48 项条件跳过，零失败或错误。九个分片的 JUnit 用例身份唯一，48 项跳过与上一份锁定全量收据逐项一致。冻结源码逐项核对，整体行覆盖率 79.16%，改动可执行行覆盖率 91.96%，两项门槛均通过。结果 SHA-256 `be994fd83619fe5988b6e0dd7b080b2ab834a6c83bddcc33ac800817752c51c6`，原件 `.artifacts/plan-continuation-20261125/visibility-holdout-full-backend-20261125/`。

### 班末证据绑定和诊断耗时复核

- 复现班末抓取文件在规则与归档版本变化后仍被标为已审核的交班存量。旧对照只核对同批摄取摘要、机组、班次和模式。复核覆盖了规则与摄取批次一致、同一条原始告警标识不同的两份归档。班末存量解决方案在隔离源码副本使用 v2 文件，按运行模式绑定两份规范化归档的 SHA-256。
- 独立诊断评分将未执行案例的 0 ms 兼容占位值计入案例样本，并纳入该行遗留的节点观测。三个新增用例复现失败。隔离修订仅对实际执行行计算时延，保留真实 0 ms 和冻结质量分母。两条修订及既有对照在隔离源码副本定向 91/91，原件 `.artifacts/plan-continuation-20261125/trial-evidence-bindings-20261125/staged-green.xml`。
- 隔离修订的五例软件工作流均通过独立评分，三个案例到达应有人审门禁的结论路径，另两例符合拒答契约。案例时延样本为 5，审核节点时延样本为 3。运行、评分和 JUnit 保存在 `trial-evidence-bindings-20261125/staged-workflow-matrix/` 和 `staged-workflow-matrix.xml`。
- 修订前候选 `09f8423836f19efa40ce400623468d4147b5054d59813e6f80b81c86eb58dd19` 的结构普通场景在受限读取断言返回 503。浏览器追踪确认响应为 `READ_AUDIT_UNAVAILABLE` 且原因为入队超时。原结果和清理收据在 `.artifacts/business-e2e/20261125080616-dbe686/`，其他独立场景继续按同一源码执行。
- 同一修订前候选的结构模态场景通过，核对 34 份 MinIO 原件及更换后的独立复测波形。其浏览器用例运行 658.748 秒。原件 `.artifacts/business-e2e/20261125080931-b3f0cd/report.json`。
- 修订前候选的五场景矩阵最终 3/5。维护、结构模态和结构权限通过，合计核验 42 份对象原件。结构普通场景保留审计入队超时；文档场景的解析工作进程预检失败，浏览器等待健康超时。五场景临时服务均已清理。联合收据 `.artifacts/plan-continuation-20261125/async-recovery-complete-local-matrix-20261125/result.json`，文档原件 `.artifacts/business-e2e/20261125082816-fcc367/`。
- 为复查已发布前端作业使用的 Node 主版本，从官方发布归档校验取得 Windows x64 Node `22.23.5`。CSS 模块边界及弱网命令相关测试在该运行时 40/40。原件 `.artifacts/plan-continuation-20261125/node22-runtime-probe-20261125/`。托管 Ubuntu 作业仍以同提交 CI 收据为准。
- 两处修订已进入当前工作树。合并指纹 `35b821e41340c6032d4857ec915e2db0be6b8db8563a7738236e274a7028b20f` 核对 269 个后端源码与 450 个前端构建文件。当前锁定回归 129/129，五例软件评测经同一套测试重新验证。四个变更 Python 文件的 Ruff 检查及全 269 个源文件的 Linux 平台 mypy 通过。文档中的 v2 JSON 样例通过实际 Pydantic 模型。原件 `.artifacts/plan-continuation-20261125/trial-evidence-bindings-20261125/`。
- 同一修订在真实隔离 PostgreSQL 上通过告警配对归档用例 1/1，数据库处于唯一迁移头，临时容器清理且发布端口已释放。班末签核绑定的正反用例另由 SQLite 归档及实际对照 CLI 覆盖。原件 `.artifacts/plan-continuation-20261125/trial-evidence-bindings-paired-postgres-20261125/result.json`。
- 对此前文档 worker 失败执行独立离线数值预检。复用矩阵的固定解析解释器、模型目录和默认 90 秒期限，实际 OCR 管线初始化在 40.312 秒通过。核对解析代码、固定库版本、模型清单和包锁摘要，预检临时目录已清理。收据 `.artifacts/plan-continuation-20261125/trial-evidence-bindings-joined-smoke-20261125/preflight.json`。先前文档全场景失败记录继续保留。
- 当前修订 `35b821e4…` 通过隔离真实依赖维护联测。Chromium 贯通告警、人工审核和弱网工单，核验五份对象原件和独立评测的人审停点。全部源码、构建文件、浏览器收据及对象证据按同一候选复核，临时依赖清理、Git 索引和项目环境文件核验通过。原件 `.artifacts/business-e2e/20261125083917-9dfa8c/report.json`，联合收据 `.artifacts/plan-continuation-20261125/trial-evidence-bindings-joined-smoke-20261125/result.json`。
- 当前修订的文档场景在默认期限下通过。真实性证据包含浏览器用例、解析 worker 停止和恢复两项挑战、两份对象原件及临时资源清理。原件 `.artifacts/business-e2e/20261125084336-d88fa5/report.json`，隔离补验索引 `.artifacts/plan-continuation-20261125/trial-evidence-bindings-failed-scenario-rechecks-20261125/result.json`。
- 当前修订的普通结构场景按默认审计设置通过，核对七份对象原件。与同一候选的维护和文档报告复核源码、构建、浏览器 JUnit、14 份对象原件及资源清理。三个场景的容器、卷和网络均无残留。结构原件 `.artifacts/business-e2e/20261125085012-89ba0f/report.json`，联合收据 `.artifacts/plan-continuation-20261125/trial-evidence-bindings-governed-business-20261125.json`。结构模态和结构权限记录对应修订前候选。

### 告警、弱网和评测恢复边界复核

- 告警聚合窗口关闭后，后端继续计算未解决主告警的重新确认标志，组详情继续提供按主告警状态和角色授权判定的处置入口。可信恢复关闭窗口前后的主告警、Mission、严重度修订和关闭时间均有定向断言。旧前端构建复现隐藏确认按钮，锁定后端的告警与评测联合回归 123/123。独立的告警回归记录为先失败、修复后 17/17。
- 弱网队列在请求预签、上传原件、提交完成以及 POST 传输自动重试前，原子核对并续订同页租约。另一页接管后，旧页停止发起写入。完成回执的 35 秒期限覆盖响应头和响应体，给网关 30 秒期限预留响应时间。超时后释放租约，保留原件、完成命令和幂等键，以便用原账号核验回执。三个写入前租约反例、两个传输重试租约反例和两个完成响应停滞反例均先失败后通过。命令、试点报告和通用 API 幂等相关 Node JUnit 42/42。
- AI 配对报告将审计和清理超时纳入总体、场站、机型及风险分组，逐例去重并保留原冻结分母。定向红测复现两项漏计，修复后评测对照、评分和案例费用 106/106。无真实供应商调用。
- 含传输重试修复的构建通过 TypeScript、包体积预算、前端 358 项测试和告警及弱网 Chromium 回归 12/12。行覆盖率 89.46%，分支覆盖率 52.69%，函数覆盖率 33.54%。
- 首轮维护联测在修改传输重试前启动。浏览器用例和五份对象字节校验通过，收尾检查发现 `field-evidence-command.ts` 在运行期间已修改，拒绝签发该轮结果。隔离依赖已清理，原始报告保留在 `.artifacts/business-e2e/20261125074747-566bb8/report.json`。
- 冻结构建的首次维护联测在聚合详情浏览器断言失败。追踪记录四个受审计读取返回 503 `READ_AUDIT_UNAVAILABLE`，响应明示审计入队超时，其中两次为聚合详情读取。隔离依赖已清理，报告和浏览器追踪保存在 `.artifacts/business-e2e/20261125075559-efb941/`。原有审计入队期限、测试断言与构建均保留用于隔离复测。
- 同一冻结候选 `09f8423836f19efa40ce400623468d4147b5054d59813e6f80b81c86eb58dd19` 的默认审计设置隔离复测通过。真实 Worker、FastAPI、PostgreSQL、Redis、MinIO 和 Neo4j 贯通维护业务，核对五份 MinIO 原件及 WT-023 软件评测的人审停点。浏览器 1/1，临时依赖清理、Git 索引和项目环境文件核验通过。收据 `.artifacts/plan-continuation-20261125/acceptance-async-recovery-20261125/final-transport-lease-retry-1/result.json`，业务原件 `.artifacts/business-e2e/20261125080016-f0c5ba/report.json`。
- 原始收据在 `.artifacts/plan-continuation-20261125/acceptance-async-recovery-20261125/`。下列全量回归、五个业务场景与镜像收据均保留其各自原始候选身份。

- 文档镜像标准配方在 BuildKit 构建阶段缓存下载，并为锁定安装设置 60 秒读取超时与 8 次连接重试。固定基础镜像内 pip 25.0.1 支持这些参数，`--require-hashes`、原依赖锁和 `pip check` 继续生效。文档制品、发布门禁和导入边界共 138 项测试通过。标准配方在已通过 TLS 及迁移演练的 API 摘要 `sha256:fdcb7422244599234bd00a465f67df8b6211ed38cb05a226e8ae3707c92975de` 上完成构建。文档镜像 `sha256:422da40ad39e5dc51e930c50e94dacece0094711941488dcdce23ff1c11f61dd` 安装的 269 个 Python 文件与当前候选一致，禁网 OCR 复核 2 页、15 个段落、9 个表格单元格及数值复核标志。最终镜像无 pip 下载缓存，结构和 CARE 探针亦通过。标准配方 SHA-256 `2259c87c1ee4db3f3f9676810713b15d6066f6c56e7a650cfc6d2c1eac03db39`。原件 `.artifacts/plan-continuation-20261125/document-transport-release-regressions-20261125/junit.xml` 与 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261125062315-d2315e/candidate-artifacts-and-readiness-retry-3.json`。重新封装的另一 API OCI 归档单列在 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261125065746-e27000/`。
- 当前联合候选 `2f7114222730e976972de30c3723f6256bebc76e7adeab25925bcb6487eba0d4` 的三个 Linux amd64 本机制品均通过制品探针。API 清单摘要 `sha256:fdcb7422244599234bd00a465f67df8b6211ed38cb05a226e8ae3707c92975de`，独立构建上下文摘要 `50f471e404fbdfdc64f1e312d68232bd25d2a21a16082ea43cdb97e737bf4767`。两个派生镜像均使用该 API 摘要。三个镜像分别核对了实际安装的 269 个 Python 文件，与锁定回归和业务联测逐项一致。结构合成探针识别 0.5 Hz 并拒绝平线；文档禁网 OCR 核验 2 页、15 个段落、9 个表格单元格和数值复核标志；相同 API 镜像的 CARE 三行 Parquet 探针完成断点恢复和幂等重放，未向 CARE 桶发布。联合收据 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261125062315-d2315e/candidate-artifacts-and-readiness.json`。
- 文档镜像标准构建首轮从官方 wheel 地址收到空内容，`omegaconf==2.3.1` 的安装被哈希校验拒绝。单独复核同一官方地址返回 79,502 字节，SHA-256 `3d701d14e9a8828f1edd28bb70b725908b34277cdd72cf7d6a83f94dadc6b6a0` 与锁文件一致。标准构建重试时 Python 官方文件服务读取超时。两次原件分别在 `oci-layout-verification/` 和 `oci-layout-verification-retry-1/`。在该轮使用与锁文件一致的上一套已验证 Linux 解析依赖构建本机文档变体。核对 85 项实际解析依赖、来源镜像摘要、变体配方摘要及当前应用源码。原件在 `document-dependency-cache/` 和 `oci-layout-verification-retry-2/`。
- 当前候选 API 镜像的隔离 TLS 演练独立通过。默认入口在非 root、只读容器中运行，镜像内迁移头为 `0034_alarm_grouping`。PostgreSQL、Redis、MinIO 和 Neo4j 就绪，停止 Redis 时存活为 200、就绪为 503，恢复后就绪为 200。Docker 健康、临时资源清理与工作树保护检查通过，供应商调用为零。原件 `.artifacts/plan-continuation-20261125/ov-local-tls-1795588910-6aa780/result.json`。
- 当前源码在锁定环境的完整后端回归通过。2,370 项用例中 2,322 项通过、48 项依赖隔离服务的用例跳过、零失败或错误。全局行覆盖率 79.13%，变更可执行行覆盖率 91.85%，均达到门槛。核对当前工作树 SHA 清单、逐项用例身份和九个分片收据，48 项跳过身份与前一候选一致。原件 `.artifacts/plan-continuation-20261125/backend-full-authority-locked-20261125/`。
- 同一锁定环境顺序执行维护、结构、结构模态、结构权限范围和文档场景，5/5 通过。逐份核验报告原件、浏览器 JUnit、临时资源清理、51 份对象原件与 269 个后端源码摘要。所有场景与本轮全量回归逐文件一致，构建指纹 `2f7114222730e976972de30c3723f6256bebc76e7adeab25925bcb6487eba0d4`。原件 `.artifacts/plan-continuation-20261125/pilot-real-matrix-authority-locked-20261125/`，联合收据 `.artifacts/plan-continuation-20261125/authority-candidate-locked-reconciliation-20261125.json`。日常环境的五场景最终通过 3/5，原件独立保存。
- 当前候选隔离 PostgreSQL 常规补验首轮 42/43。10 万行工单过滤端到端 P95 为 533.359 ms，超过固定 500 ms 门槛。SQL 最大 9 次、响应 90,241 字节均与前一候选一致。CARE 结束后在同一锁定环境、新建同镜像数据库中隔离复测，原断言通过，工单过滤 P95 为 412.119 ms。两次测量和清理原件分别保存在 `.artifacts/plan-continuation-20261125/postgres-authority-regular-locked-20261125/` 与 `.artifacts/plan-continuation-20261125/postgres-authority-performance-retest-20261125/`。
- 当前候选在真实隔离 PostgreSQL 上补齐原 48 项跳过中的 47 项。常规组取原 42 项通过和隔离复测通过的 1 项，CARE 离线、全量和纵向组 4/4。复核 CARE 已批准归档摘要不变、三套数据库均在 `0034_alarm_grouping`，所有临时服务、卷和端口按收据清理。联合收据 `.artifacts/plan-continuation-20261125/authority-current-postgres-reconciliation-20261125.json` 核对 591 个后端与 CI 工作流文件摘要、每项 JUnit 身份及原件摘要。唯一未补验用例为 `test_real_release_dependencies_and_providers`，需受保护发布服务及真实供应商。
- 当前修订完整收集 2,370 项后端测试。首轮从日常虚拟环境启动，LiteLLM `1.96.2` 与锁定的 `1.100.4` 不符，22 项传输隔离断言失败，首轮分片保留原件和环境边界。锁定环境逐包核对 `uv.lock` 中的 170 个安装版本，使用它重跑传输、评分与专家评审 92/92。原件 `.artifacts/plan-continuation-20261125/backend-full-authority-20261125/` 与 `.artifacts/plan-continuation-20261125/authority-locked-transport-20261125/`。
- 联合指纹 `2f7114222730e976972de30c3723f6256bebc76e7adeab25925bcb6487eba0d4` 的首轮五场景尝试使用日常环境。维护场景的受限读返回 `503 READ_AUDIT_UNAVAILABLE`，结构场景的 Neo4j 在 180 秒内未通过就绪，两个失败原件和清理记录保留。结构模态通过并保留结果。锁定环境复验单列。原始日志 `.artifacts/plan-continuation-20261125/pilot-real-matrix-authority-20261125/`。
- 告警对照逐条核验同一源事件是否保留了原始告警。修复前，两侧摄取一致但候选丢了一条原始告警时，专家统计会错误地少计一对漏归并。常规和严格对照现均拒绝生成报告。两侧均无告警的入库记录及独立的 Alarm ID 仍受支持。17 项定向通过，Ruff 与文档格式通过。锁定 PostgreSQL 配对归档 1/1，唯一迁移头及容器、端口清理已核对。原件 `.artifacts/plan-continuation-20261125/pilot-raw-alarm-parity-20261125/` 和 `.artifacts/plan-continuation-20261125/postgres-alarm-raw-presence-20261125/result.json`。
- 弱网工单把当前任务版本和完成状态校验放在预签收据读取之前，并持有与完成命令一致的工单行锁。修复前，合法主体持旧键在任务已完成或显式 schema 已变更时仍能重取上传授权。回归分别核对 422 和 409，活跃任务的合法预签重放、授权后的原键完成回执继续通过。API 定向 1 项及相关组 16 项通过。这项改动控制 API 重发授权，客户端已获取 URL 的有效期仍由对象存储控制。原件 `.artifacts/plan-continuation-20261125/authority-regressions-field-20261125/presign-current-state.xml`。
- AI 评分在拒答停点核对无持久化诊断，专家包将停点异常标为不可评审。已保存明确诊断和格式错误的空数组均触发失败，缺失、null 与空对象按原契约处理。三项回归先失败后通过，评分、专家包、配对和运行等相关组 174 项通过，当前 SQLite 工作流矩阵 3 项通过。重评既有实际 PostgreSQL 软件归档，两条合法拒答仍通过，另外三条进入人工评审。零供应商调用。原件 `.artifacts/plan-continuation-20261125/authority-regressions-ai-20261125/`。
- 当前修订的真实依赖维护场景通过。Chromium 完成告警、人工批准、弱网取证及双设备竞争，并复核五份 MinIO 对象。独立工作流评测停在人审。该场景使用 FastAPI、Worker、PostgreSQL、Redis、MinIO 和 Neo4j，核对临时资源清理、Git 索引及既有环境文件。联合指纹 `2f7114222730e976972de30c3723f6256bebc76e7adeab25925bcb6487eba0d4`。原件 `.artifacts/plan-continuation-20261125/authority-regressions-maintenance-20261125/result.json` 与 `.artifacts/business-e2e/20261125041324-90a43f/report.json`。前一候选的五场景全量和实际镜像演练各保留本身的源码身份。
- 八个相关 Python 源码及测试文件通过 Ruff 和格式检查，Linux 平台配置下 mypy 核对当前 269 个后端源码文件，无错误。
- 通过 Git 远端和 GitHub Actions 重新核对已发布的 `main` 仍为 `fed779fac693a4dfdcd77cf9764664e080da1154`。运行 `45388095949` 的 CARE 作业仍排队，前端、后端、浏览器和业务汇总仍失败。当前工作树的定向修复尚无同源码候选远端运行。 [已发布基线运行](https://github.com/Ninemilo/OpenVigil/actions/runs/45388095949)

前一候选状态 **LOCAL_VERIFIED**。同一候选的五个真实依赖场景均通过，后端全量 2,317 项通过、48 项因隔离服务前提跳过、零失败，覆盖率门槛通过。隔离 PostgreSQL 已补验其中 47 项，余一项为受保护发布服务和真实供应商联合测试。整体仍待现场、真实模型和同版本远端验收。任务原文为本地 `docs/open-source-research-and-implementation-2026-11-24.md`。真实每例费用和关键主张支持率仍需按实际账单及独立专家判断取证。

- 按 API 镜像 OCI 清单及配置摘要核对本地实际制品，在无外网出口、零发布端口的独立 Docker 网络，用临时 CA 验证 PostgreSQL、Redis、MinIO 与 Neo4j。复用发布冒烟的只读、非 root 和能力限制参数，另挂载本机 CA，从镜像内执行 Alembic 到 `0034_alarm_grouping`，再以默认 `windops-api` 启动并通过生产设置校验。Docker 健康、五个对象桶、四个依赖、响应身份头和不受信 Host 的 400 检查通过。只停止隔离 Redis 时 `healthz` 仍为 200，`readyz` 为 503 `DEPENDENCY_UNAVAILABLE`，恢复 Redis 后同一 API 回到 200。零供应商请求，临时资源及配置清理通过，工作树状态、索引和既有环境文件复核一致。原件 `.artifacts/plan-continuation-20261125/ov-local-tls-1795579454-13c0bf/result.json`，SHA-256 `621c6b2f3d2c3a8086415e5a73f05767dc1ac1587d7858702f3adf06a1ef28b1`。本机镜像修订值为构建上下文 SHA，受保护发布仍待验收。
- 演练保留两次失败原件。Docker Desktop 返回 OCI 清单 ID，改用内容描述符同时核对清单及配置摘要后继续。SQLAlchemy 会以关键字转发 URL 的 `sslrootcert`，asyncpg 拒绝该参数，改用 `PGSSLROOTCERT` 注入临时 CA 并保留 `ssl=verify-full` 后通过。两次清理均已核对，收据分别在 `.artifacts/plan-continuation-20261125/ov-local-tls-1795579287-cdee5d/` 和 `.artifacts/plan-continuation-20261125/ov-local-tls-1795579317-3baed8/`。

- 当前工作树的 API、结构和文档 Linux amd64 镜像均按仓库锁和固定基础镜像实际构建。冻结构建上下文 318 个文件，269 个后端源码摘要与五场景联合候选完全一致。镜像身份标记为工作树构建上下文 SHA `79256e15fbc2ebd033557a4a0ad686dd443e7a7d7d5d0d09245c54855464904d`。三个实际 OCI 摘要、两个专用镜像的精确 API 父层、运行时锁和验证原件 SHA 已逐一核对。原件 `.artifacts/plan-continuation-20261125/local-linux-bundle-20261125032830-95abb6/oci-layout-verification/result.json`，远端 CI 与正式发布仍待验收。
- Docker 引擎向本机登记端口做 blob HEAD 时连接被拒，首次失败和回环服务清理收据保留。直接按 Docker 镜像库本地名称做 BuildKit 父层解析也失败。导出的 OCI 布局实际匹配 API 内容摘要 `sha256:85b41b0fa79623be9747c29b3fedefb7942464303c4592c95fac972ff87e5326`。采用指定该摘要的本地命名构建上下文完成两套专用镜像。本机登记容器、卷和端口均已清理。失败原件在同目录 `api-registry.log`、`base-input-probe.log`。
- Linux 实机探针通过。API 核对 20 个入口、哈希锁、pip 依赖和三个 PostgreSQL 客户端 16.14。结构镜像的合成 FDD 主频为 0.5 Hz，平线拒绝通过。文档镜像禁网运行，复验固定 PDF 2 页、15 个段落、9 个表格单元格和数值复核标志。相同 API 摘要的 CARE 打包工作负载完成 3 行 Parquet 写入、断点恢复和幂等重放。原件在 `oci-layout-verification/` 下的三个 `*-runtime.json` 与 `care-workload-smoke/care-execution-plane-smoke.json`。现场精度、真实供应商和正式签核各自待验收。

- CARE 的离线、全量和纵向契约在三个新建迁移数据库中分别通过 1、1、2 项。正式门禁使用的本地证据校验器通过，核对 7 份归档文件摘要不变，三个数据库均位于唯一迁移头，容器和端口已清理。证据根为 `cdf2262597df511b526823d67e7547c754ac54e4f037e55a7a4b96454a15e376`，原件 `.artifacts/plan-continuation-20261125/postgres-care-frozen-20261125/result.json` 和 `local-care-contract-evidence.json`。
- 将常规 43 项和 CARE 4 项逐一对回冻结回归的跳过清单。JUnit 用例身份无重复，591 个后端和工作流文件摘要与本机当前候选一致。唯一未在本机补验的用例是 `test_real_release_dependencies_and_providers`。两组原件摘要及剩余用例见 `.artifacts/plan-continuation-20261125/postgres-skip-reconciliation-20261125.json`。

- 按当前冻结 JUnit 的确切用例身份补跑隔离 PostgreSQL。48 项跳过中，43 项对应常规 PostgreSQL CI 合同，4 项为 CARE 合同，1 项需受保护发布服务和真实供应商。常规组 43/43，零失败、错误或跳过，唯一迁移头 `0034_alarm_grouping`、容器清理及端口释放均通过。用例清单、原始 JUnit 和收据位于 `.artifacts/plan-continuation-20261125/postgres-full-frozen-20261125/`。同一锁定环境的 170 个已安装包版本与 `uv.lock` 匹配。
- 补验前已用仓库的信任锚核验既有 `.artifacts/improvements/care-real-20260927` 档案的批准谱系。此前本地验收收据及 537 条引用路径齐备，当前 CARE 锁定依赖检查通过。各组 JUnit 留在 `.artifacts/plan-continuation-20261125/postgres-care-frozen-20261125/`。受保护 Linux runner 和发布资格仍独立验收。

- 后续验收复核发现两项会影响统计结论的缺口，旧候选全量任务已主动停止并保留 2,361 项计划及分片原件 `.artifacts/plan-continuation-20261125/backend-full-provenance-20261125/`。以下修正将纳入新候选的完整验证。
- 告警试点报告增加实际基线和影子预测两个专家归并口径，老字段语义保持。此前两条独立处置的同事件告警被按影子预测记为零漏归并。回归验证实际基线漏归并 2 对、影子预测漏归并 1 对的不同结果，定向 17/17，锁定 PostgreSQL 成对归档 1/1，迁移头和临时服务清理通过。原件 `.artifacts/alarm-pilot-expert-modes-20261125/before.xml`、`final.xml` 和 `.artifacts/plan-continuation-20261125/postgres-alarm-expert-modes-20261125/result.json`。
- 独立 AI 评分、对照和专家包校验运行声明的实际发送范围。原版会把内部可读却不在发送声明的引用评为通过。现拒绝无效声明，并对声明有效但含未批准引用的案例记失败。该案例的专家包不生成主张。定向 199/199，真实离线 CLI 复现及复验，零供应商调用。原件 `.artifacts/workflow-eval-holdout-20261125/send-score-final.xml`、`send-score-direct-cli/verification.json`。
- 查询 GitHub 已发布基线 `fed779f` 的 CI `45388095949` 和原作业日志。Linux mypy 的 9 处 Windows ctypes 断言在本地用相同版本复现。现守卫仅 Windows 的计数代码，并按既有 FFI 方式解析 Windows 进程取样 API。两平台定向 mypy 均通过，Linux 平台配置下后端 269 个文件无错误，资源用例 31/31。前端失败为旧全局样式摘要，本工作树已有更新，全量 Node 348/348。Windows 浏览器作业在启动浏览器前停止于进程归属自检。针对本地复现的 CIM 字段不全做有限重试，已出现的身份不符仍立即拒绝，停止后等待已核验进程退出。本机门禁 5/5，未遗留哨兵。远端日志未记录字段值，无法确认其拒绝原因。原件 `.artifacts/ci-required-gates-followup-20261125/` 和 `.artifacts/remote-ci-platform-20261125/`。
- 发布基线的文档作业在接受 OCR 输入路径前退出 2。隔离 Linux 3.12 复验验证 venv 链接解释器解析到 `.artifacts` 之外，复制解释器仍运行在隔离环境且通过路径限制。CI 改用 `python -m venv --copies --without-pip`，保留 OCR 安装哈希和同一工作树限制。矩阵、发布和收据定向 174/174。原件 `.artifacts/ci-required-gates-followup-20261125/linux-document-interpreter.json`、`document-gate-red.xml` 和 `document-gate-green.xml`。CARE 作业仍排队，当前候选同提交远端验证仍待执行。
- 新联合候选 `a212846e2fd21c8ee16fc43f68399d570a28150eccb92ef8f52db37ede21b70c` 的维护联测已通过，5 个对象原件及清理通过，报告的 269 个后端文件摘要与新全量回归计划逐项一致。全量计划共 2,365 项，其他场景及回归继续执行。维护原件 `.artifacts/business-e2e/20261125014503-c0af87/report.json`。
- 本轮首次标准 Chromium 全量用了自选端口，日志记录 54 次夹具访问默认端口 `4179` 被拒，汇总为 87 项通过、27 项失败、1 项重试后通过。首轮 JSON 为 `.artifacts/ci-required-gates-followup-20261125/browser-full.json`。已确认默认端口空闲并按 CI 配置启动隔离复验，保留该原件。
- 标准 Chromium 按默认端口重新执行 115 项，113 项首跑通过、2 项重试通过、零失败或跳过，端口清理通过。两个首次异常分别是等待 Mission 权威记录占位和演示指南的全案时限。原件 `.artifacts/ci-required-gates-followup-20261125/browser-default-port.json`，计划单独复验两个用例。
- 新联测的混塔结构首轮中，塔筒部件 GET 返回 `503 READ_AUDIT_UNAVAILABLE`。首次读取无缓存时页面保留「重试」，采集控件尚未出现。真实浏览器在直接选择控件时超时，临时依赖完成清理。完整原件 `.artifacts/business-e2e/20261125015141-2a81c0/report.json` 和已保留的 `trace.zip`、`error-context.md`。计划在其余运行结束后使用相同候选指纹单独复验。
- 首轮其余四个真实依赖场景通过。首轮结束后，混塔结构单独复验通过，覆盖相同的采集、工作流、工程复核和权限路径。合并核对五份原件的提交、联合指纹、报告摘要与清理，核查 51 个存储对象。五场景 5/5，269 个后端摘要与全量回归计划一致。首轮和复验汇总为 `.artifacts/plan-continuation-20261125/pilot-real-matrix-expert-release-followup-20261125/result.json` 和 `pilot-real-matrix-expert-release-recovered-20261125/result.json`。
- 新后端全量的第 5 分片有一项本机真实回环负载用例失败。报告记录 204 次计划请求、零启动，API 的 `ready.json` 在 45 秒启动等待结束后才落盘，临时端口和进程树均已清理。保留首轮失败报告 `.artifacts/performance-e2e/33d813b64ed2460196d1100623aa9a14/report.json`，待其他运行结束后在同一源码上复验失败分片。
- 其他运行结束后，第 5 分片的 257 个用例全部完成，包含原启动超时用例通过和 3 项外部前提跳过。逐项核对首轮库存和同源码复验，不重复计数。最终 2,365 项中 2,317 项通过、48 项因隔离 PostgreSQL 或真实发布服务前提跳过、零失败或错误。覆盖率 79.13%，改动可执行行 92.14%，门槛通过。首轮及复验分别记录在 `.artifacts/plan-continuation-20261125/backend-full-expert-release-followup-20261125/result.json` 和 `backend-full-expert-release-recovered-20261125/result.json`。
- 标准 Chromium 的两个首轮不稳定用例在其他验证结束后单独执行，关闭重试后 2/2，端口清理通过。原 115 项报告保留 113 项首跑通过和 2 项重试通过的记录。复验原件 `.artifacts/ci-required-gates-followup-20261125/browser-two-cases-isolated.json`。

- 最新联合指纹为 `5e58b8cfe8b1a1e9b858d665c4cca4141c141dbd98b58a1292bc678c26d8fbaa`。维护、混塔结构、结构模态、结构权限和文档五场景 5/5，同用 269 个后端文件及 450 个构建文件。逐份复算五份报告的 SHA-256，核验 51 个对象原件，全部临时依赖完成清理。维护联测获得 5 次有效完成和 3 次同键有效回放。原件 `.artifacts/plan-continuation-20261125/pilot-real-matrix-provenance-20261125/result.json`。本轮通过发布脚本和收据测试，受保护的远端发布还需对该候选提交执行。

- 后续告警补证修复后，已关闭组在只覆盖迟到成员的交班时间窗可再次查到。新写入更新末次观测摘要，旧记录回读匹配成员观测时刻。关闭、恢复来源、严重度和处置身份保持。旧实现回归 1 项失败，新实现定向 17/17。原件 `.artifacts/alarm-backfill-window-20261125/before.xml` 和 `final.xml`。
- PostgreSQL 首次复验的 4 项断言通过，收据因预期用例清单遗漏既有重确认用例而未通过。加入补证时窗合同后，第二次复验准确收录 5 项，其中新增用例以 `401` 拒绝未带测试主体的请求。为测试客户端配置限 WT-023 告警域的主体后，锁定镜像上的告警合同 5/5，覆盖新写入和旧数据回读、竞争、影子对照和重确认。三轮的迁移、头版本检查和临时服务清理通过。原件位于 `.artifacts/plan-continuation-20261125/` 下的 `postgres-alarm-backfill-followup-20261125/result.json`、`postgres-alarm-backfill-exact-20261125/result.json` 和 `postgres-alarm-backfill-final-20261125/result.json`。
- 留出集供应商运行要求独立的资料发送声明，冻结其原始字节与摘要。案例内只导入批准资料，受控嵌入和推理再次检查。配对报告核对同一声明。缺失声明和改动正文均在写输出及启动执行前失败。定向 142/142，四次 CLI 验证均为零供应商调用，实际批准真实性仍待核验。原件 `.artifacts/workflow-eval-holdout-20261125/send-declaration-final.xml` 和 `send-declaration-direct-cli/verification.json`。
- CI 聚合在五场景全通过后写出唯一构建指纹、提交和尝试，以及五份原报告摘要。发布流程核验同提交的成功尝试和实际汇总任务，两个收据进入 `external_release` 证据。发布、矩阵及发布门禁回归 208/208，工作流 YAML 和发布 Bash 语法通过。原件 `.artifacts/business-release-provenance-20261125/focused.xml`。受保护发布仍待同提交远端执行。
- 弱网原件 PUT 及响应体受本次授权的有效期限约束。控制时钟证实旧实现可在授权到期后持续持有租约，新实现会终止本次尝试并保留原件与完成键。定向 Node 35/35，生产构建上的弱网 Chromium 8/8，通过到期释放租约和同键恢复用例，测试端口已清理。Node 全量 348/348，行、分支和函数覆盖率分别为 89.42%、52.66% 和 33.53%，通过门槛。类型检查、生产构建和 2,729,598 字节活动包门槛通过。原件 `.artifacts/field-put-deadline-20261125/chromium.json`、`node-after.log` 和 `.artifacts/business-release-provenance-20261125/node-coverage.log`。

- 当前冻结后端全量回归共 2,330 项，2,283 项通过、47 项因外部前提跳过、零失败，104 项串行用例全部通过。268 个后端文件摘要逐项匹配五场景收据。全局行覆盖率 79.06%，改动可执行行覆盖率 91.92%，通过覆盖率门槛。原件 `.artifacts/plan-continuation-20261125/backend-full-ci-candidate-final/result.json`、`execution-plan.json` 和 `coverage-budget.log`。

- 最新候选五场景 5/5。启动前使用同一联合摘要绑定 268 个后端源码文件和 450 个构建文件，汇总再次逐份比对。51 个对象原件均已核验，五个场景临时依赖全部清理。原件 `.artifacts/plan-continuation-20261125/pilot-real-matrix-candidate-20261125/result.json`。本地仿照构建任务生成候选并核验文件传输，远端工作流仍待在候选提交上执行。

- CI 的五个业务场景改用一次构建发布的 `dist`，启动和汇总均核对由构建任务提供的联合摘要。旧汇总接受摘要缺失、无效、单份不一致或五份同时换候选的报告，十个回归反例修复后均被拒绝。业务汇总与发布门禁定向 158/158。本地压缩传输逐项核对 450 个构建文件，保留隐藏的托管清单，错误候选在服务启动前退出 2。真实依赖场景正使用这一指纹复跑。原件 `.artifacts/ci-candidate-20261125/green.xml` 与 `bundle-verification.json`。
- 告警试点对照逐条匹配两侧接收或隔离状态。旧对照把候选多隔离一条同源信号后少建的 Mission 归到聚合收益，并可标记规则匹配；现在两种对照模式都会拒绝该差异。两侧状态一致的隔离回执保留。定向 7/7，前后收据 `.artifacts/alarm-pilot-admission-20261125/before.xml` 和 `final.xml`。使用 CI 固定镜像在本机执行 PostgreSQL 配对 1/1，当前迁移头与清理均通过，原件 `.artifacts/plan-continuation-20261125/postgres-alarm-admission-20261125/result.json`。
- AI 对照现在逐侧核对运行、发送前审计和父进程收据原件，确认双方是否绑定本次声明。定向 86/86。离线 CLI 证实原声明可绑定两个在准备阶段终止的独立收据，仅改清单字节后两侧均报告不匹配，供应商调用为零。原件 `.artifacts/workflow-eval-holdout-20261125/comparison-binding-direct-cli/verification.json` 和 `.artifacts/workflow-eval-holdout-20261125/comparison-binding-final.xml`。

- 当前冻结后端全量回归共 2,310 项，2,263 项通过、47 项因外部前提跳过、零失败，104 项串行用例全部通过。源文件前后摘要一致，现有五场景报告的 268 个后端文件摘要逐一匹配回归清单。全局行覆盖率 79.05%，改动可执行行覆盖率 91.85%，通过覆盖率门槛。原件 `.artifacts/plan-continuation-20261125/backend-full-wt023-joint-final/result.json`、`execution-plan.json` 和 `coverage-budget.log`。

- 维护夹具调整后通过真实依赖复跑，第三项任务的专用拦截器随页面销毁，保持原 15 秒台账断言与同键回执校验。维护、结构、模态、结构权限和文档 5/5，逐一核对 268 个后端源码文件和 450 个生产构建文件摘要。只有维护验收夹具更新，四条场景的已验证原件按 SHA-256 保留，共核验 51 次对象原件，所有临时依赖均清理。维护原件 `.artifacts/business-e2e/20261124232941-15c058/report.json`，本地汇总 `.artifacts/plan-continuation-20261125/pilot-real-matrix-joint-final-20261125/result.json`。最新冻结后端全量回归已启动。

- WT-023 联合验收现从同一个运行时冻结文件获取六条合成信号。浏览器原样提交，PostgreSQL 逐条验证生产回执及实际测量。一条独立的软件评测从同一组事实启动，移除触发路径中的诊断提示，保留真实告警、摄取时点及工作计划。真实维护场景通过，绑定 1 组 3 条原始告警、主动分析派发、审批、工单及 5 个 MinIO 原件。独立评测经 7 个节点停在 `under_review`，实际审批、工单和供应商请求为 0。CI 汇总现在要求源数据、冻结输入、评测报告及父进程收据相互绑定。原件 `.artifacts/business-e2e/20261124225857-bae08a/report.json` 与同目录评测原件，临时依赖全部清理。
- 弱网取证收到两种明确的读审计 `503` 时，当前会话和工单范围读取等待一秒并重新核验一次。权限拒绝、普通 `503` 和写命令沿用原处理，离开页面会取消等待，PUT 前仍核验授权到期。受控旧版 7 项回归失败，新版定向 32/32、类型与样式检查通过。原件 `.artifacts/field-scope-read-retry-20261125/`。
- 合格留出集路径把开发集、待发送输入与审批清单的本地预查绑定到供应商运行。父进程拒绝不完整、错绑和重叠输入，子进程在初始化供应商路径前再核验冻结输入与预查摘要。定向 101/101。实际 CLI 验证合格声明的三处摘要一致、重叠运行在生成目录前停止，以及原探索调用的范围标记。三次 CLI 均无供应商调用。原件 `.artifacts/workflow-eval-holdout-20261125/provider-run-final.xml` 和 `provider-direct-cli-final-summary.json`。
- 评测对照按场站、机型和风险报告组成员、各侧完整费用计数、完整配对和十进制费用差额。对账证据不足时保留分母及原因，金额留空。离线 CLI 使用两条合成配对记录，三个分组维度各自核对差额 `0.000015`，供应商调用为零。定向 77/77，原件 `.artifacts/workflow-eval-case-cost-20261125/cohort-final.xml` 和 `offline-cli-cohort-final/verification.json`。
- 联合证据、真实摄取模板及发布门禁定向 148/148。前端 Node 345/345，覆盖率百分比分别为行 89.57、分支 52.65 和函数 33.52，均通过门槛。生产包体通过。告警和工单 Chromium 11/11，在同一工单恢复过程中分别触发台账和实体范围两次独立的 `503`，均按各自时限恢复，原件只上传一次。原件 `.artifacts/wt023-joint-20261125/final.xml`、`node-coverage.log` 和 `chromium.json`。
- 同一工作树更新后的五场景复跑中，维护场景的第三项任务仍以原键和原正文取回 `200` 权威回执，但其后台账读取在 15 秒内无响应。轨迹显示该 GET 开始于 Playwright 撤销第三个任务写入拦截的窗口内，先前几个台账读取均已正常返回。维护测试终止并完成清理，原件 `.artifacts/business-e2e/20261124230546-31d787/`。其余场景继续按原冻结代码运行，维护夹具的拦截释放顺序仍待复验。

- 最终后端冻结回归共 2,288 项，2,241 项通过、47 项因外部前提跳过、零失败，104 项串行用例全部通过。前后工作树源码摘要一致，五场景报告的 268 个后端源文件摘要逐一匹配回归清单。全局行覆盖率 78.96%，改动可执行行覆盖率 91.51%，通过原门槛。原件 `.artifacts/plan-continuation-20261125/backend-full-pilot-scope-final/result.json`、`execution-plan.json` 和 `coverage-budget.log`。

- 告警试点对照绑定已归档的规则版本、单位和完整规则摘要，摘要只排除影子或启用模式。旧版误接受同批源码回执、同规则版本但可信恢复源不同的对照。新版拒绝已知不同规则，正式同规则对照可用 `--require-same-rule` 同时拒绝缺失或不完整的规则证据。老归档和关闭归组基线仍可读并标记未验证。SQLite 4/4，锁定 PostgreSQL 配对合同 1/1，迁移头及临时服务清理通过。原件 `.artifacts/alarm-pilot-rule-binding-before-20261125.xml`、`alarm-pilot-rule-binding-final-20261125.xml` 和 `.artifacts/plan-continuation-20261125/postgres-alarm-same-rule-20261125/result.json`。
- 弱网工单在新原件 PUT 前再次查询当前账号、角色与工单权限，并在权限检查返回后重核上传授权有效期。用延迟授权响应复现旧版在权限撤销后仍尝试上传或完成，修正后两请求均未发出，保留本机字节和原键。恢复授权后同键继续。定向 Node 20/20、Chromium 7/7，Node 全量 336/336 和覆盖率门槛通过。当前生产活动包 2,728,872 字节，包体门槛通过。原件 `.artifacts/field-pre-put-scope-20261125/chromium.json` 和 `.artifacts/plan-continuation-20261125/pilot-scope-node-coverage.log`。已签发 URL 仍按存储服务现有到期策略管理。
- 当前文档联测预置资产已就绪。旧缓存的清单标记旧解析器版本，原样被身份门禁拒绝。按当前已审阅清单重暂存，逐一核对 10 个实际模型文件与合成 PDF 摘要。仓库内独立 Python 环境按原锁和哈希安装，验证解析器、OCR 和 CPU 推理所需的 12 个依赖版本及原生导入。已在同一工作树和同一生产构建上启动五场景真实依赖矩阵。
- AI 工作流在运行开始前冻结有效设置，运行、专家评审包和配对报告记录经校验的安全摘要与有效诊断门槛、超时和重试配置。用实际 SQLite CLI 分别设置本地配置参考值 0.73 与 0.25，两个运行的评测门槛仍为 0.5，有效设置摘要相同，参考值关系分别记录。子进程原件和父进程收据可复核，评分保持独立 1/2，未发起供应商调用，实际生产等价性保持 `UNVERIFIED`。冻结定向 146/146，原件 `.artifacts/workflow-eval-settings-20261125/final.xml`、`actual-verification.json` 和 `actual-comparison.json`。
- 五场景矩阵首轮的维护场景失败且完成清理。真实请求轨迹显示上传前两次权限核验及 PUT 均返回 200，第一份完成请求已由后端返回 200，浏览器端按试验注入 503。刷新后工单台账的读审计准入发生 `503 READ_AUDIT_UNAVAILABLE`，台账未自动恢复，工单抽屉未挂载，同键回执未能继续。原始报告、JUnit 和本地浏览器轨迹保留在 `.artifacts/business-e2e/20261124203532-eec44b/`。余下真实依赖场景继续使用原冻结源码，台账恢复回归按该失败路径准备。
- 生产工单台账现对读审计准入的两种明确 `503` 代码沿用告警读取的一次延迟重试。浏览器夹具复现旧包只收到一次台账 `503`，新包收到 `503` 后恢复到 `200`，按原命令键和正文取回已提交的权威回执，原件只上传一次。弱网和告警 Chromium 11/11，定向 Node 26/26，类型、格式、定向 lint 和生产包体门槛通过。前后浏览器原件 `.artifacts/field-ledger-audit-recovery-20261125/red.json` 与 `green.json`。已启动同一修正后生产包的五场景复验。
- 当前生产包的 Node 全量测试 337/337。行、分支和函数覆盖率分别为 90.31%、52.63% 和 33.52%，全部通过门槛。原件 `.artifacts/plan-continuation-20261125/pilot-ledger-final-node-coverage.log`。
- 五场景复验的维护场景成功跨过首次刷新失败，第 1 项同键回执、第 2 项双会话竞争、第 3 项恢复后的同键回执均取得 `200`。随后测试在 5 秒内未见第 4 项表单，轨迹停在尚未返回 HTTP 状态的台账请求。快照同时显示第 3 项权威回执和「正在刷新工单台账」。测试退出并清理，未验证该读请求的最终结果。原件 `.artifacts/business-e2e/20261124211912-730c3a/`。
- 首轮五场景矩阵的混塔结构、结构模态和结构权限均通过。文档场景用当前锁定的解析器完成真实 OCR、15 个段落索引、9 个表格单元、MinIO 原件摘要及 PDF 页内定位。旧夹具随后试图填写只读的「修正后单位」，直到外层超时，独立审批和后续坏文件分支未执行。现已改为校验只读状态和自动保留的 `kN`，真实流程与超时不变。原件 `.artifacts/plan-continuation-20261125/pilot-real-matrix-20261125/result.json`、`.artifacts/business-e2e/20261124205756-6476d2/report.json` 及其轨迹。首轮临时依赖均清理。
- 复验的三条混塔场景再次通过，共核验 44 个对象。文档的真实 Chromium 用例通过，分别记录错误修正驳回、作者自审拒绝、PDF 原件定位、独立审批和刷新后的有效状态。直接运行脚本时，随后独立 PostgreSQL 证据步骤导入 `scripts` 包失败，故文档场景整体仍返回失败并完成清理。原件 `.artifacts/plan-continuation-20261125/pilot-real-matrix-final-20261125/result.json`、`.artifacts/business-e2e/20261124213832-a5e11b/report.json` 和 `document-browser.json`。
- 维护场景的下一任务断言按实际读取时限等待最多 15 秒，失败时附台账 GET 状态及耗时。应用、网关和写命令重试策略保持。单场景复验完成五项任务，验证 5 个 MinIO 原件、5 次有效完成事件和 3 次有效回执重放，竞争结果与浏览器证据一致，临时依赖完成清理。原件 `.artifacts/business-e2e/20261124214424-b7ca36/report.json`。同一生产构建的最后一条文档场景正在复验。
- 文档后置核验支持直接脚本和包两种导入方式，保留直接入口导入失效的红测，定向 29/29 通过。随后真实文档场景在重开知识页时收到生产身份门禁的 `503 READ_AUDIT_UNAVAILABLE`，响应记录 Redis 读审计准入超时。旧辅助函数未先检查导航响应，等待页面上不存在的原件按钮，场景超时并完成清理。现先检查导航，对该明确门禁等待一秒后重读一次并附上状态，其他响应立即按原门禁失败。生产授权和审计参数保持。原件 `.artifacts/document-evidence-import-20261125/before.xml`、`after.xml`、`.artifacts/business-e2e/20261124214712-0ea4b6/report.json` 与轨迹。已启动新一轮真实文档场景。
- 真实文档场景随后越过导航并在目标段落写入第 3 版确认提议，但独立审核重开时，测试取了列表中第一个「对照原件」，抢在目标引用定位完成前打开同一 PDF 的另一段。轨迹记录了两条不同的数值复核段落 ID。现以「当前引用」和准确摘录定位原件，把查找和录入限制在该段落内。最后一次场景已重新启动，前一轮清理通过，原件 `.artifacts/business-e2e/20261124220314-2be6b0/report.json` 及其轨迹。
- 修正引用定位后的真实文档场景通过，核验 15 个段落、两份 MinIO 原件、独立数值复核第 4 版 `approved`，并重建 PostgreSQL 保存的解析结果摘要。维护、结构、模态、结构权限和文档 5/5 共用 268 个后端源文件及 450 个生产构建文件的同一组摘要，各场景的临时依赖都完成清理。维护和文档使用修正后的验收夹具，已保留原失败证据。本地汇总 `.artifacts/plan-continuation-20261125/pilot-real-matrix-cited-document-20261125/result.json`，文档原件 `.artifacts/business-e2e/20261124221855-3151c6/report.json`。CI 运行身份为空。已启动同工作树最新后端全量冻结回归。
- 告警分组在交班时依据已授权主告警的确认与升级事件顺序计算「需重新确认」，近期变更仍限 50 条。旧实现在 53 条组成员后丢失提示。新版后端 13/13、独立锁定 PostgreSQL 契约 1/1、Chromium 4/4，验证首次待确认和升级重确认的区别、主告警重新确认后清除提示及旧告警详情兼容。原件 `.artifacts/alarm-reack-before-20261125.xml`、`alarm-reack-after-20261125.xml`、`alarm-reack-chromium-20261125.xml` 和 `.artifacts/plan-continuation-20261125/postgres-durable-reack-20261125/result.json`。
- 弱网工单允许原账号逐条确认清理已终结冲突的本机副本，离线可执行。仅清理选中记录的原件、测量、结论和冻结键，保留冲突标记。独立浏览器会话验证取消、换账号隔离、同账号离线清理、无重发、其他待提交草稿原样和胜出回执可见。Chromium 6/6，Node 定向 16/16，前端全量 332/332 且覆盖率门槛通过。生产应用包 2,728,742 字节，包体门槛通过。原件 `.artifacts/field-conflict-compact-browser-20261125/` 和 `.artifacts/plan-continuation-20261125/pilot-lifecycle-node-coverage.log`。
- CI 业务汇总新增维护场景归档告警、重连回执计数和浏览器收据原始字节摘要校验。维护场景只额外上传脱敏的竞争任务标识及两份原件摘要，胜出摘要必须对应已复核的存储对象。旧汇总错误接受十种缺证或错证，修正后业务矩阵和发布管线单测 142/142。现有真实依赖维护报告按新版证据校验通过并保留本地身份。原件 `.artifacts/plan-continuation-20261125/pilot-business-matrix-before.xml`、`pilot-business-matrix-after.xml`。
- 新版真实依赖维护首次联测通过。两个会话竞争后，落败会话下载并校验原件，再确认清理、刷新并保留冲突状态，最终核对服务端胜出回执和 5 个 MinIO 原件。浏览器收据原始字节摘要绑定到本地报告和 PostgreSQL 竞争任务。原件 `.artifacts/business-e2e/20261124192130-f8b360/report.json`，临时依赖已清理。CI 运行身份为空，同提交远端验证仍待执行。
- AI 工作流评测现在由父进程核对冻结输入、逐例完整性、公开成功证据与子进程退出状态，并保留独立执行收据。用同一份身份有效但缺失公开审核证据的空产物复现父进程误报通过。修正后子进程原始退出码仍为 0，父进程返回 2，原始报告字节摘要不变。实际 SQLite 软件运行 2/2 到达人审、零审批或工单、清理通过，独立旧夹具评分仍为 1/2。配对超时计数纳入账本已核对的供应商超时，后续预算停跑不误算为超时。最终定向 171/171。原件 `.artifacts/workflow-eval-run-receipt-20261125/final-frozen.xml`、`empty-success-after/verification.json` 和 `actual-software-final/verification.json`。无供应商调用。
- 真实维护依赖联测 1/1，校验竞争原件、浏览器收据与 5 个存储对象，临时依赖清理通过。原件 `.artifacts/business-e2e/20261124192809-b7cd8c/report.json`。同一源码的全量冻结回归覆盖 2,261 项，2,211 通过、47 项因外部前提跳过、3 项失败，覆盖率门槛通过。两个失败是按路径加载维护运行器时无法找到新收据模块，另一个是 Windows 关闭测试中报告成员列表不完整或超限。保留原件 `.artifacts/plan-continuation-20261125/backend-full-pilot-lifecycle-final/`。Windows 关闭原用例独立重跑 1/1，通过原件 `pilot-windows-job-isolated.xml`。
- 收据校验从运行器 CLI 入口加载，按文件路径导入、脚本启动和模块启动均可用。涉及运行器、矩阵、发布管线和导入边界的 155 项通过，原件 `.artifacts/plan-continuation-20261125/pilot-runner-import-after.xml`。Windows Job 列表在两个计数均不超过原上限时，允许固定缓冲区内复查一次；只使用完整成员列表，超限、API 失败或复查仍不完整均保留失败。原并行失败未记录计数，保留原因不确定性。用受控成员列表复现原处理拒绝，修复后合成边界测试 9/9。原件 `.artifacts/windows-job-count-before-20261125.xml` 和 `windows-job-count-after-20261125.xml`。
- 修正后的真实依赖维护联测再次通过，5 个存储原件、胜出回执和浏览器竞争收据绑定一致，临时依赖已清理。`.artifacts/business-e2e/20261124195834-7800af/report.json` 中的 267 个后端源文件摘要与最终冻结回归逐一匹配。最终后端回归 2,270 项中 2,223 项通过、47 项因外部前提跳过、零失败，104 项串行用例全部通过。全局行覆盖率 78.86%，改动可执行行覆盖率 91.01%，通过门槛。原件 `.artifacts/plan-continuation-20261125/backend-full-pilot-lifecycle-post-cleanup/result.json`。
- 最终冻结源码后端回归收集 2,223 项，2,177 项通过、46 项因外部前提跳过、零失败。全局行覆盖率 78.76%，改动可执行行覆盖率 90.84%，通过原门槛。85 项串行时间窗用例全部通过。最新真实依赖维护联测与该轮的 266 个后端源文件摘要一致，原件 `.artifacts/plan-continuation-20261125/backend-full-pilot-final/result.json` 和 `.artifacts/business-e2e/20261124184445-67b86b/report.json`。真实依赖已清理，环境文件和 Git 索引保持。
- 告警归档补充截止前成员完整性检查。两侧清单同时漏掉已涉及分组的跨班次成员时拒绝导出，也检查已登记的可信恢复回执。截止后收到的事件和独立未涉及的分组保持原口径，旧版已导出报表仍可比较。新版 SQLite 专项 4/4，锁定 CI 镜像的 PostgreSQL 告警契约 3/3，零跳过，迁移头和清理均验证通过。原件 `.artifacts/alarm-pilot-member-completeness-final-20261125.xml` 和 `.artifacts/plan-continuation-20261125/postgres-alarm-completeness-20261125/result.json`。
- 弱网工单已在新发生的异键竞争中保留落败设备的原件、测量、结论及冻结命令。允许同账号核对与下载，终态不会自动重发。历史已清除的原件无法恢复。Node 定向 16/16、Chromium 弱网 6/6，验证两个独立会话提交不同字节、刷新后原件逐字节恢复、换账号隔离。正常生产构建及包体门槛通过，应用包 2,727,906 字节。真实依赖双设备联测通过，核对 5 条有效回执、1 条竞争回执和 5 个 MinIO 原件。浏览器下载的落败原件与原提交逐字节匹配，摘要与 PostgreSQL 绑定的胜出摘要不同。新增的收据校验覆盖正确、错任务、错胜出摘要和同字节四种情况。原件 `.artifacts/business-e2e/20261124181509-fbe708/report.json` 和 `field-competition-browser.json`。临时服务已清理。
- AI 评测新增 `verify-holdout`，对冻结开发集和留出集检查目标告警、事实摘要和已登记的同事件血缘。配对命令可按本次实际输入重算预查，共用背景历史单独计数。88 项定向通过，既有两组回归夹具实测检出两组共享目标事件，审计正确退出 1，未发起网络请求。原件 `.artifacts/workflow-eval-holdout-20261125/selected.xml` 和 `offline-cli/existing-fixture-cross-split-audit.json`。真实留出集、血缘真实性和批准仍需外部核验。
- 用 CI 固定镜像补跑上轮跳过的 41 个常规 PostgreSQL 契约。首轮 40 项通过，十万行集合性能用例的诊断列表端到端 P95 为 522.342 ms，超过原 500 ms 门槛。单独复测该用例通过，诊断列表 P95 316.174 ms，五组查询最高 P95 321.199 ms，原查询、迁移、测试及门槛保持。两个轮次各自核对迁移头、服务清理和端口释放。原件分别在 `.artifacts/plan-continuation-20261125/postgres-contract-20261125/` 和 `postgres-performance-isolated-20261125/`。新版告警相关契约另按变更后源码验证。41 个用例身份及各轮摘要核对见 `postgres-contract-reconciliation-20261125.json`。
- 修复前的冻结回归收集 2,221 项，2,173 项通过、46 项因外部前提跳过，2 项时间窗用例失败。覆盖率门槛通过，原件 `.artifacts/plan-continuation-20261125/backend-full-pilot-integrity/`。负载测量用实际 `asyncio` 取消和可控耗时复现截止状态被漏记。按事件循环超时状态补齐分类，原始实际耗时保持。修正前 1 失败、1 通过，修正后涉及调度、测量和设置的 65 项通过。红绿原件 `measurement-timer-before-20261125.xml` 和 `measurement-timer-after-20261125.xml`。另一个用例用 350 ms 审计延迟复现 0.2 秒预算在网络前耗尽，拆成已连通后触发真实截止及未联网自然到期两个场景。保留准确错误码、图客户端关闭、请求与断开计数、零越界读取断言。同等注入修正后 2/2，全文件 31/31。原件 `.artifacts/postflight-timeout-before-20261125.xml`、`postflight-timeout-after-20261125.xml` 和 `postflight-timeout-module-20261125.xml`。

- 调研文档及源码索引各有 29 条。独立复核 `C:\coding\reference` 下 29 个目录，共 127,220 个跟踪条目或文件。7 个 Git 检出的远端、提交与跟踪条目数匹配索引，22 个归档或快照目录逐项计数匹配。另复算 InvenTree 和 MLflow 留存清单的 SHA-256。其余归档沿用索引中的下载时摘要。
- 告警试点报告以实际 Mission 同专家事件组绑定计算重复率，另保留规则代理量。班末快照按收据和审计时点重建，晚到确认留在对应的缺证据分母。SQLite 定向 3/3，真实 PostgreSQL 两份隔离归档对照 1/1，均无跳过。原件 `.artifacts/alarm-pilot-cutoff-final-20261125.xml` 和 `.artifacts/alarm-pilot-paired-postgres-final-20261125.xml`。原始信号及专家标签均为软件夹具。
- 工单新增匿名重连报告合并命令。按固定时延区间合并计数，保留进行中和删失口径，重新计算比例与分位数上界。两份合成试验得到 8 次尝试、6 次有观测、4 次已验证，检查原件 `.artifacts/field-reconnect-report-merge-20261125/synthetic-aggregate.json`。Node 全量 332/332 及原覆盖率门槛通过。
- AI 试点新增冻结主张评审包及配对评分入口。按运行、案例和证据摘要绑定独立评审，保留拒答、不可评与未判定分母。实际 SQLite 和 PostgreSQL 合成运行命令各导出 5 例、6 条候审主张和 2 例拒答。空评审演练保留全部待审，并将支持率差值留空。接入逐案例费用核对，合成收据的两个案例差额之和精确等于总差额。AI 与导入边界共 146 项通过，费用及独立 CPU 本地 transport 分组 143 项通过，两组部分重叠。联合原件 `.artifacts/workflow-expert-review-20261125/integrated.xml`、`empty-review-comparison.json`，费用原件 `.artifacts/workflow-eval-case-cost-20261125/offline-cli/verification.json`。无付费调用，真实专家资格与收费仍待验收。
- 真实依赖维护场景 1/1 通过。浏览器完成诊断、人审和弱网取证路径，PostgreSQL 保存只读告警快照摘要及 5 条有效回执，包含 3 次同键回放，另核对 5 个完成事件和 5 个 MinIO 原件。临时依赖已清理，项目环境文件与 Git 索引未变化。原件 `.artifacts/business-e2e/20261124171643-887928/report.json`。
- 最新冻结源码后端回归覆盖 2,208 项，2,162 通过，46 个外部用例按前提跳过，零失败。73 项时间窗定向串行测试全部通过。首轮两个并行分片被 Windows 进度文件读取锁打断，独立夹具复现了追加写入权限错误。停止读取活动日志后，两片原计划用例在相同源码上全部执行到收尾，并与七份原通过收据核对全部用例身份。全局行覆盖率 78.70%，改动可执行行 90.24%，通过原门槛。首轮与恢复收据分别为 `.artifacts/plan-continuation-20261125/backend-full-acceptance/result.json` 和 `.artifacts/plan-continuation-20261125/backend-full-recovery-final/result.json`，复现结果 `.artifacts/workflow-expert-review-20261125/file-share-proof.json`。维护 E2E 和该轮计划的 265 个后端源码文件摘要逐项一致。

- 在 SQL 校验入口仅向跨租户测试请求注入 3.25 秒延时，复现上轮 `postflight_deadline_exceeded` 掩盖 `postflight_sql_source_invalid` 的失败。该测试的 SQL 分类阶段改用独立的 15 秒测试窗口。跨租户拒绝、对象及图零读取断言保留，待入库分支仍用 0.1 秒时限。注入复验 1/1，未注入的后置校验与 CARE 命令测试 33/33。原件在 `.artifacts/plan-continuation-20261125/postflight-delay-before.xml`、`postflight-delay-after.xml` 和 `postflight-and-care.xml`。
- 本机 Docker 服务端实查为 Linux x86_64。GitHub `main` 当前为 `fed779fac693a4dfdcd77cf9764664e080da1154`，试点增强内容仍在本地工作树，当前无同版本正式发布证据。
- 工单联网恢复修复。原构建复现进行中的提交错过联网事件，后续 503 卡在待确认。修复后当前请求结束会合并检查一次恢复，同键、同正文取得权威回执，原件仅上传一次。新增手动导出仅计数和时延分布的本次弱网统计。浏览器定向 6/6，Node 原覆盖率门禁 328/328，2,726,585 字节包体及 PDF 门禁通过。收据在 `.artifacts/field-reconnect-pilot/`。
- 告警离线试点报告使用两份源回执和班次一致的只读归档，按首次确认审计事件测延迟，保留缺失和越窗分母，支持可选专家归并标签及带摘要的交班待处置记录。两份真实 SQLite 合成归档、CLI 和导入边界 7/7。操作手册 `backend/ALARM_PILOT.md`，原件 `.artifacts/alarm-pilot-with-import-boundary-20261125.xml`。
- AI 离线配对工具对同一输入及标签重算两侧工作流评分，绑定逐案及原文件摘要，可按审核后场站、机型、风险分组，并区分时延交集和费用完整性。比较、评分、输入及运行 113/113，边界 5/5。同一合成案例的 SQLite 和 PostgreSQL 原始报告已运行配对命令。本机与现场资格分别取证。
- 最终 Chromium 111/111。真实依赖联测初次在 Neo4j 就绪阶段超过 180 秒，未进入浏览器并完成清理。重跑通过，SQLite 对照之外取得实际 PostgreSQL 只读告警快照摘要。浏览器验证进行中的首次完成回执丢失后，用相同键和正文恢复成功，导出仅含统计的一个重连样本。数据库核对 3 次同键回放、5 条有效回执、5 个完成事件及 5 个 MinIO 原件摘要。真实依赖收据为 `.artifacts/business-e2e/20261124165035-ae8171/report.json`，临时依赖已清理。单个合成样本仅验证度量链路。
- 冻结版本后端分片用例 2,180 项，2,133 通过、45 个外部用例跳过、2 项时间窗失败。同一源码下独立串行复验 2/2。原八片和串行复验各自保留，代码与断言保持，冻结源码摘要一致。原覆盖率门槛通过，整体 78.53%、改动可执行行 89.11%。证据在 `.artifacts/plan-continuation-20261125/backend-full/` 和 `backend-round-reconciliation.json`。

---

# 项目改进验收历史（2026-11-11）

状态：**BLOCKED_EXTERNAL_ACCEPTANCE**。重新逐项核对 [改进建议](docs/project-improvement-recommendations-2026-10-23.md) 和 [验收矩阵](docs/improvement-execution-2026-10-23.md)。工作树起点干净，本地与远端 `main` 均为 `68092168dc49db2c2fbeeb6047962310fe64e424`，当前补丁在本地工作树。本地候选已完成当前可执行验证，整体目标等待外部验收。下方保留上轮实施和结构重构的历史记录。

- 外部验收阻塞复核连续三轮确认。09:15、09:18、09:19 的官方查询均为旧 SHA 的 CI 失败，本机 Docker 服务端查询超时，WSL `docker-desktop` 停止，CARE 制品变量未设置。用户已确认 CARE runner、真实制品、专家案例和有限预算尚未准备。远端同提交验证需要提交并推送候选，现已准备 v18 补丁和草稿 PR 说明，授权问题等待回复。当前无可独立推进的剩余验收步骤，目标状态更新为 `blocked`。证据为 `external-acceptance-audits.jsonl` 和 `external-audit-3-*.json`。
- IMP23-01 候选 v17 `f1a250646f36baed23abc89ab82bd2fa441307c8` 在独立克隆完成冻结安装和 15 项前置检查。完整后端回归 2099 项通过、40 项预期外部跳过、零失败，覆盖率门槛通过（全局 78.04%，改动可执行行 88.37%）。按身份核对 2139 个用例及全部跳过原因，v16 的两项失败均在同一轮通过。报告 `clean-ci-v17-audit.json` 关联原始 JUnit、日志和覆盖率。08:18 查询确认旧 SHA 的 CI 仍为失败，本机 Docker 服务端及 Desktop 状态查询超时。
- IMP23-01 后端候选 v16 在独立克隆通过冻结安装、15 项前置检查及覆盖率门槛（全局 78.04%，改动可执行行 88.37%）。完整轮次 2097 项通过、40 项预期外部跳过、2 项失败。上一轮的超大响应测试通过。重定向测试记录 96 次 HTTP 302 和 4 次请求超时，服务器只收到 96 个请求。结构图测试在并发修改前等待对象校验入口超时。完整报告为 `clean-ci-v16-audit.json`。07:16 官方查询确认旧 SHA 的 CI 仍为失败，本机 Docker 服务端查询超时。
- IMP23-03/07 候选 v17 将普通回环夹具的单请求时限从 5 秒调到 15 秒。为前四个请求注入 6 秒发送前等待时，旧配置复现 96 次 HTTP 302 和 4 次超时，新配置收到全部 100 个请求并保留无重试断言。结构图并发修改测试使用独立的 30 秒测试窗口，并报告对象校验前提前返回的 HTTP 状态。加入 10.5 秒校验前等待时，旧夹具超时，新夹具完成真实 SQLite 修改并得到预期 HTTP 404。显式短时限及 HTTP 503 断言继续覆盖失败路径。带覆盖率的定向复验 120 项通过。证据为 `redirect-fixture-v17-proof.json`、`graph-concurrency-v17-pressure-*.xml` 和 `fixtures-v17.xml`。
- IMP23-01 后端候选 v15 在独立克隆通过冻结安装、15 项前置检查及覆盖率门槛（全局 78.05%，改动可执行行 88.37%）。完整轮次 2098 项通过、40 项预期外部跳过、1 项超大响应分类用例失败。v14 的单请求超时用例本轮通过，2139 个用例身份及 40 个跳过原因与前轮一致。原件 `clean-ci-v15-audit.json`。06:22 官方查询确认旧 SHA 的 CI 仍为失败，Docker 服务端只读查询超时。
- IMP23-07 v15 的超大响应分类用例记录 100 条样本，服务器收到 96 个请求，整轮正常结束。v16 为请求数量断言加上错误码计数，普通回环夹具的单请求时限从 1 秒调到 5 秒。向前四个请求注入 1.3 秒发送前等待时，旧配置记录 4 次请求超时及 96 次超大响应，新配置收到全部 100 个请求并在读取响应体前完成超大响应分类。完整轮次缺少未到达请求的错误码，实际原因仍待确证。覆盖率插桩下定向复验 106 项通过，包含显式短时限和无重试断言。证据 `oversize-fixture-v16-proof.json` 与 `load-fixture-v16.xml`。
- IMP23-01 后端候选 v14 在独立克隆使用 Python 3.12.13 完成冻结安装，15 项前置检查及覆盖率门槛通过（全局 78.04%，改动可执行行 88.37%）。完整轮次 2098 项通过、40 项预期外部跳过、1 项单请求超时夹具失败。v13 的断连用例本轮通过，2139 个用例身份与上一轮一致，40 个跳过身份和原因一致。保留 `clean-ci-v14-audit.json` 及原报告。05:28 官方查询确认旧 SHA 的 CI 仍为失败，Docker 服务端只读查询超时。
- IMP23-07 候选 v15 将回环测试夹具的默认总时限设为 30 秒，保留专门验证总时限的 0.25 秒和 0.15 秒配置。v14 唯一失败来自 5 秒总时限提前结束单请求超时测试。控制对照对每次调度加入 230 ms 等待，旧配置完成 64 个单请求超时，剩余 36 项因总时限中止。使用 30 秒后实际发送 100 次，全部记录为原 50 ms 单请求超时。保留断连无重试、真实并发和部分响应断言。覆盖率插桩下定向复验 106 项通过，记录为 `load-fixture-v15.xml` 与 `request-timeout-fixture-v15-proof.json`。按用例合并为 2099 项最新通过、40 项预期外部跳过，完整轮次与定向复验分别保留。
- IMP23-01/06 后端候选 v13 在独立克隆完成冻结安装和 15 项前置检查。完整回归收集 2139 项，2098 项通过、40 项按原因核对为预期外部跳过、1 项负载断连夹具失败。此前六项文档复核夹具错误在本轮均通过，新增复核门禁也通过。覆盖率门槛通过（全局 78.04%，改动可执行行 88.37%）。保留原 JUnit、日志与 `clean-ci-v13-audit.json`。
- IMP23-07 候选 v14 将 HTTP 失败分类用例的夹具总时限从 5 秒调整为 30 秒。完整轮次服务器仅收到 76 个请求，运行器已保存全部 100 条计划记录。每次请求注入 250 ms 等待的回环对照中，旧时限收到 72 个请求，新时限收到 100 个，均得到预期的断连分类。单请求 1 秒时限、100 次实际请求和无重试断言、专门验证总时限的用例及生产代码保持。`disconnect-fixture-v14.xml` 记录 106 项定向通过，`disconnect-fixture-deadline-proof.json` 保存对照。按用例身份合并后为 2099 项最新通过、40 项外部跳过，完整轮次和定向复验分别保存。
- IMP23-01/03 远端新证据：同提交 CI `41029126119` 第 1 次运行已结束。前端、运维及三个结构场景通过；真实跨层主体步骤通过，收尾 pip 缓存失败；Windows 浏览器在启动测试前被进程身份断言拦截；文档场景在 OCR 模型清单比对失败，五场景汇总随之失败。PostgreSQL 契约有一项时间戳断言失败，后端有四项回归失败。CARE 没有实际执行，任务取消。
- 本机 Docker daemon 当前不可达，两个 CARE 制品根均未设置。专家案例和有限预算仍按用户确认保留为外部待办。
- 已验证子项：移除三个仅用 `uv` 安装的 CI 任务中的 pip 缓存设置。新增的配置断言修复前 3 项失败，修复后随发布、文档与业务入口 94 项回归通过。OCR 清单失败哈希与同一批模型条目按 Linux 路径顺序生成的字节吻合。改用显式顺序后，新下载的模型生成了既有审核清单 SHA `3d2fdba8…`，依赖锁与模型哈希校验保持。Windows 启动模拟首轮 CIM 缺字段时复现同一报错，等待完整身份后所有进程归属断言通过。
- 后端定位：报告序列化归属测试在当前源码可复现。性能三项在父测试进程 RSS 超过原上限时全部复现远端失败；正在复验独立测量进程与公共报告写入修复。PostgreSQL 失败来自待审核时间戳的契约误列，修复将分别检查待审核可空与批准时强制记录审核人和时间。
- 子项复验：独立测量进程在父测试进程 RSS 约 1.18 GB 的同条件下 3/3 通过。六个修改的后端源码通过严格 mypy，488 个文件 Ruff 格式检查和全量 lint 通过。报告独占创建、迁移及评审契约等 44 项通过。重新下载的模型通过实际 Windows OCR，原扫描件 2 页、15 段、9 个表格单元格及数值复核标志均符合冻结预期，收据 `ocr-real-windows-v1.json`。PostgreSQL 离线渲染确认待审核时间戳可空、批准约束与审计触发器；真实 TimescaleDB 复验待执行。扩大后端与浏览器回归进行中。
- 扩大回归：原锁环境的后端相关套件 638 项通过，报告写入改动的可执行行覆盖率 85%（17/20，门槛 65.5%）。Windows Chromium 在 CI 默认端口单轮 96 项通过，构建及包体预算通过，测试端口已释放。首轮随机端口与部分测试的固定地址冲突，失败日志保留。容器与结构锁导出核对、唯一迁移头、官方 CARE 参考源码契约通过。
- 后续门禁：全量 Bandit 报告两条固定 Python 评测子进程的通用告警。已核对固定解释器与模块、独立参数、超时和受控输出，显式禁用 shell 并记录两条调用位置的审查范围，完整扫描复验通过。依赖审计报告 API/结构环境 7 个包共 43 条命中，OCR 环境 5 个包共 73 条命中。后端已在隔离目录解析到修复版本，待安装与复审。OCR 的冻结 Docling 依赖要求 Pillow `<13`，而当前报告的修复版本为 `13.0.0`，正在核对上游兼容范围。
- 依赖更新已应用：重建后端锁及两个容器导出，验证冻结安装和依赖一致性，后端审计 169 个外部包无公告命中。升级 OCR 到支持 Pillow 13 的 Docling 2.150.0，87 个锁定包实际安装，保留其余 77 个包的锁条目。新模型清单 SHA `811ead7b…` 与旧清单仅 Docling 版本不同，Windows 实际解析再次满足原扫描件 2 页、15 段、9 个表格单元格和复核标志。OCR 审计常规包无命中，两个 `+cpu` wheel 正以对应上游版本单独核对。最新版源码扩大回归正在运行。
- 冻结锁补充证据：OCR 审计覆盖 85 个常规包，两项 `+cpu` wheel 的对应上游版本单独复审，均无公告命中。Linux x64 哈希约束解析分别为 API 131 包、结构 136 包、OCR 84 包。当前严格 mypy 255 个源文件通过，部署镜像实际安装及正式扫描留待 Linux 环境。
- 新锁环境扩大后端轮次为 1212 通过、2 失败。资源采样轮次的 `completed_duration` 为假，固定时钟探针复现提前采样；已按单调时钟重查每个时隙和绝对结束边界。正向并发测试触及 5 秒测试窗，已改为真实四请求同时到达的屏障，保留 204 请求、用户、Cookie、预热与清理断言。保留 `final-backend-v1.xml`，正在对采样、调度及其实际调用方重新执行回归。
- 采样和调度重验 127 项全通过。合并原轮次与重验后，1215 个不同后端用例的最新结果通过（包含新增受控时钟用例），两份报告分别保留。改动可执行行覆盖率 37/41（90.24%，门槛 65.5%），范围为当前改动行。最终 255 源 mypy、488 文件 Ruff 格式、全量 lint 和 Bandit 通过。
- IMP23-07 当前软件实测使用原 9000 行档。204/204 HTTP 成功，机组查询 P95/P99 为 1165.38/1262.65 ms，超过 500/1000 ms 参考值，结论为 `measurement_only`、`qualified=false`。历史序列为 1017.32/1151.71 ms。5 个进程共 805 个 RSS/CPU 观测，覆盖率均为 100%，原进程身份与端口均已释放，业务表保持一致。收据 `software-baseline-v1-receipt.json` 绑定实测原件与当前源码。
- 剩余验收沿用原矩阵。IMP23-01/03 需要提交后的 CI 和 CARE，IMP23-02 需要真实 Linux 镜像及签名、SBOM、扫描和联合报告，IMP23-04/06 需要真实 Redis、PostgreSQL、MinIO 与 OCR 闭环，IMP23-05 需要专家案例和预算，IMP23-07 需要多服务及容量测试，IMP23-08 的真实 CARE 和业务场景保留待验。IMP23-09 的本地状态入口已更新，历史报告与失败原件保留。
- 审阅候选及其验证收据在 `.artifacts/improvements-20261111/` 的 `worktree-candidate-v1.patch` 和 `candidate-receipt-v1.json`。按执行目标保留本地补丁，远端验证需先提交并推送候选。
- 起点保护和远端失败摘录已保存于 `.artifacts/improvements-20261111/`。正在按日志修复可在当前工作树独立验证的问题，同提交全绿、正式发布和生产容量仍待验收。
- 续跑核对时，GitHub `main` 仍为 `68092168…`，最新 CI `41029126119` 已结束，当前没有新 PR 或新 CI。两项 CARE 制品根在本机仍未配置，Docker 版本查询超时后已停止本次查询。候选源码、锁和测试文件仍与 v1 收据一致。
- IMP23-07 请求分段诊断沿用原 9000 行软件档，前置对照、插桩、后置对照各 204/204 成功。每轮均保留真实授权、数据库审计、数据核对和清理。探针首轮漏记历史查询的 `AsyncSession.get`，保留原始记录后补采。最终 204 条 HTTP 记录与服务端记录按序号一一对应。按客户端耗时选出最慢的 10 个机组查询，8 次 ORM 调用耗时中位数约 1106 ms，读取审计约 149 ms，占单请求服务端耗时的比例中位数分别约 87% 和 11%。历史查询在相同统计口径下为 3 次 ORM，ORM 和审计耗时中位数约 631 和 471 ms。机组查询的三轮 P95 分别为 1342、1302、1428 ms。下一步在真实 PostgreSQL 中复核串行查询与连接等待，现有分段仅归因本机 SQLite 软件负载。收据 `software-stages-v1-receipt.json` 保存配对原始数据和探针摘要。
- 候选 v2 仅增加上述进度记录，源码、配置和测试与 v1 相同。审阅文件为 `worktree-candidate-v2.patch`，收据为 `candidate-receipt-v2.json`。
- IMP23-01 候选 v2 已在独立干净克隆完成冻结安装和后端全量复验。2077 项通过，40 项按配置跳过且逐项核对均为真实服务专项。全局行覆盖率 77.97%、改动可执行行覆盖率 90.24%，关键模块门槛通过。锁导出、CARE 依赖与参考源码、唯一迁移头与离线 PostgreSQL DDL、架构、进程归属、Ruff、mypy 和 Bandit 均通过。收据为 `clean-ci-v1-result.json`、`clean-ci-v1-audit.json`。候选树、原工作树、用户索引和根 `.env` 哈希核对一致。
- IMP23-03 候选 v3 将 4 项结构图 PostgreSQL 读一致性用例接入 `postgres-contract`，保留原隔离服务及禁止跳过的门禁。冻结环境加入 `structural` extra 后 161 个包依赖一致，CARE CLI 依赖闭包通过，专项共收集 35 项。应用补丁后工作树的运维配置及发布流水线 71 项通过，Ruff 格式及 lint 通过。v3 的生产代码、锁与 v2 一致。真实 PostgreSQL 执行和新 SHA 的远端 CI 仍为 `EXTERNAL_PENDING`。
- IMP23-07 机组列表 8 次 ORM 调用均按当前页批量查询。慢尾分散在多条查询，现有软件档无法区分 PostgreSQL 连接等待、SQL 执行和 Redis 审计等待。复核和同条件测量方法记录于 `p2-query-attribution-review.md`。服务档归因与容量资格仍待验收。
- IMP23-01/08 候选 v3 的独立干净克隆使用 Windows x64 Node 22.23.4 和 pnpm 11.21.0，按前端 CI 顺序通过冻结安装、制品与架构检查、lint、类型、格式、构建及标准启动冒烟。311 项 Node 测试通过，零失败和跳过。行、分支、函数覆盖率分别为 92.73%、54.87%、35.78%，应用包体 2,763,997 字节，原门禁通过。冒烟覆盖演示启动和错误生产配置拒绝，端口 3000 已释放。收据 `frontend-ci-v1/result.json`，Linux 托管检查仍待新提交运行。
- IMP23-07 候选 v4 将文档批量与两项积压场景的解析器路径、模型目录和 SHA 同步到当前冻结 OCR。新断言在旧清单复现 3 项 SHA 失配，更新后 4 个登记场景通过。实际预检核对三份输入的模型字节、PDF 和两个授权域，同一固定扫描件本地 OCR 得到 2 页、15 段、9 个表格单元并保留数值复核要求。工作树输入、编排、解析和业务 fixture 回归 55 项通过。证据 `performance-ocr-v1/registered-ocr-runtime.json`、`performance-ocr-v2/worktree-tests.xml`。生产代码、依赖锁及前端源码与 v3 一致，真实队列和多服务负载未验收。
- IMP23-02 候选 v5 将 OCR 输入暂存与校验移到镜像仓库登录及推送前。原顺序的回归先复现失败，修复后发布、归档、容器与部署策略共 145 项通过。冻结模型和固定合成扫描件已组成 13 个文件的本地归档，实际暂存脚本逐项通过字节校验。`kubectl kustomize` 渲染三镜像部署，策略接受正确模型 SHA 并拒绝错误 SHA。离线渲染使用合成镜像摘要。输入收据为 `ocr-release-preflight-v1/result.json`。真实 Linux 镜像、签名、SBOM、扫描和同版本联合验收仍待执行。
- IMP23-01/02 候选 v6 为发布任务设置 `UV_NO_SYNC=1`。隔离实验证实普通 `uv run` 会重写过期锁，该设置保留锁并允许显式 `uv sync --frozen --all-extras` 完成安装。独立环境 170 个包的依赖一致性通过，从仓库根与 `backend` 启动得到同一解释器和包路径，部署策略、CARE CLI 和 pytest 入口可用。发布相关 146 项通过，零失败和跳过。收据 `release-uv-v1/result.json`。GitHub 只读复核仍为旧 SHA `68092168…` 的 CI `41029126119` 失败，本地候选的托管检查待验收。
- IMP23-03 候选 v7 的五场景汇总门禁核对各场景的关键持久化计数、对象 SHA 与 MinIO 验证总数。旧汇总器的 12 项缺失或不一致回归先复现失败，修复后业务与发布相关 138 项通过。仅使用标准库的汇总 CLI 接受完整测试输入、拒绝缺失证据。五份历史真实报告的数据库和对象子项均符合新校验，历史报告未参与当前提交验收。证据 `business-matrix-cli-proof-v1.json`。当前五个真实场景和新 SHA 的远端汇总仍待运行。
- IMP23-04 已用当前 Docling 2.150.0、完整解析锁和发布暂存模型重跑 Windows worker 的真实隔离启动预检，11.34 秒通过。模型字节前后相同，旧清单 SHA 被拒绝，两次运行均清理临时目录。以本次真实运行身份为输入，broker 测试替身覆盖就绪、版本不符、预检过期和无心跳。worker、队列健康及验收回归 89 项通过，零失败和跳过。收据 `worker-health-current-v1/result.json`。本机 Docker 服务端只读查询超时，真实 Redis、Linux worker 停机和队列恢复仍待验收。
- IMP23-05 候选 v9 修复评测父进程在子进程返回 0 且缺少 `run.json` 时误报成功的问题，保留既有失败收据和子进程非零状态。旧实现复现两项失败，修复后执行、预算、SDK、评分及证据写入回归 134 项通过，零失败和跳过。实际 CLI 在未获付费授权时返回 2，未创建输出。两个确定性软件案例均到人工审核且未生成审批或工单，独立评分为 1/2，退出 1。记录 `workflow-eval-evidence-software-run-v1.json` 与 `workflow-eval-evidence-software-score-v1.json`。文档已同步冻结版 LiteLLM 1.100.4。真实供应商、专家案例及有限预算仍待验收。
- IMP23-06 候选 v10 在段落原件授权和数值复核查询、写入及重放前核对页码与定位。原生与 Docling 两种定位的 SQLite/API 回归先复现页码错位仍返回 200，修复后均返回 409，旧收据的重放计数未增加。文档级授权及有效段落保持通过。真实 Windows OCR 产出的 15 个段落定位全部通过，逐一错页后全部拒绝。相关回归 66 项通过，零失败和跳过，Ruff、三源严格 mypy 和 Bandit 通过。收据 `numeric-page-ocr-v1/result.json`。真实 PostgreSQL/MinIO/OCR 浏览器联合验收仍待运行。
- 候选 v10 独立干净克隆复验 2135 项。2089 项通过，40 项为核对过的预期外部跳过，6 项在同一复核证据夹具的准备阶段报错。覆盖率门禁通过，全局 78.02%、改动可执行行 90.62%。15 项前置检查通过，原始 JUnit 和退出码保留在 `clean-ci-v10-result.json` 与 `clean-ci-v10-audit.json`。
- IMP23-06 候选 v11 将缺少定位的复核证据夹具补齐为原生 PDF 定位，并在数据库验收脚本中复用同一页码核对，拒绝浏览器复核后的漂移。新增负向用例修复前失败。工作树复验 52 项全部通过，含原 6 项及新增用例。两轮按用例身份合并后的最新结果为 2096 项通过、40 项预期外部跳过，完整轮次仍保留原 6 个错误。生产源码和锁与 v10 相同。收据 `clean-ci-v10-and-v11-reconciliation.json`，真实服务、远端 CI 与正式发布仍待验收。
- IMP23-07 候选 v12 为文档批量和积压场景生成预算判定，复用读取负载的限额比较并保留文档样本不足、错误率、响应字节和资源缺证。旧实现复现三项缺少判定，修复后相关回归 172 项通过，零失败和跳过。原 9000 行软件档独立实测 204/204 HTTP 成功，机组查询 P95/P99 为 990.40/1043.08 ms，仍超过原 500/1000 ms 参考。退出 3，报告 `measurement_only`、`qualified=false`，数据保护、进程及端口清理通过。收据 `document-budget-software-v1-receipt.json`。真实多服务负载及容量资格待验收。
- IMP23-09 已按原矩阵逐项核对候选 v12，更新 [当前状态](CURRENT_STATUS.md) 的九项本地证据和待验收条件。复核 57 个工作树文件、96 条证据引用、前端及 CARE 受验证源码边界。v10 完整后端轮次与 v11、v12 定向报告按用例身份合并后为 2099 项最新通过、40 项外部跳过，保留原 6 项夹具错误。v12 两个生产模块的定向回归 108 项通过，新增可执行行覆盖率 19/22（86.36%）。4:26 的官方远端查询仍显示旧 SHA 的 CI 失败，本机 Docker 查询超时。证据 `v12-acceptance-audit.json`。整体目标保留外部待验收。

---

# 代码结构重构（2026-11-18）

起点为干净工作树 `11fa55293652955f129ffb9b0b3a11138ec46098`。本轮聚焦 Demo 运维数据和工作流节点的审计记录。

- Demo 运维数据按证据、告警、Mission、决策、工单和活动记录分到独立模块。原入口保留 15 个导出和查询逻辑。与起点逐项对照了 46 个声明、全部数据和 111 个查询用例。原有寿命推断边界检查覆盖拆分后的数据模块。构建、包体检查、311 项 Node 测试、覆盖率门槛、TypeScript、ESLint 和改动文件的 Prettier 检查通过。
- 工作流节点的成功和失败路径共用完成时间、延迟、工具调用和模型用量的记录逻辑。失败上下文、事务、回滚用量记录和成功事件仍由各路径处理。重构前后各 95 项定向回归通过。将公共逻辑内联后与起点 Python AST 一致。扩大到工作流、审计、事务和导入边界的 114 项后端回归通过，改动可执行行覆盖 14/14。后端 Ruff 和严格 mypy 通过。完整后端覆盖率轮次在启动后主动停止。
- Chromium 全套 101 项通过。320 像素工作台顶栏溢出用例 1 项失败。当前版本和隔离构建的起点提交均在同一断言复现，顶栏右侧都延伸至 336 像素。运行日志和对照结果保存在 `.artifacts/refactor-20261118/`，其中 `browser-final.log` 是全套结果，`browser-targeted.log` 和 `browser-baseline.log` 是定向对照。

---

# 后端全量回归复跑（2026-11-18）

- 提交 `8f336d8` 的首轮全量运行结束。2,077 项通过、22 项失败、40 项外部跳过。首轮虚拟环境安装的是 LiteLLM 1.96.2，仓库锁定的是 1.100.4。失败均出自工作流评测的 SDK 传输测试。全局覆盖率为 77.79%，覆盖率门槛通过。日志、JUnit 和覆盖率结果见 `.artifacts/backend-full-20261118-024214/`。
- 按 `backend/uv.lock` 创建隔离虚拟环境，核对 LiteLLM 1.100.4 与 OpenAI 2.54.0。首轮失败的 22 项在定向复测全部通过。随后在提交 `8f336d8` 完整重跑 53 分 04 秒，共收集 2,139 项，2,099 项通过、零失败、40 项外部跳过。核对全部用例身份和跳过原因，39 项需要隔离 PostgreSQL 服务，1 项需要生产发布测试环境。全局行覆盖率为 78.04%，改动的 14 行可执行代码均覆盖，覆盖率门槛全部通过。保留 1 条 Alembic 弃用警告。日志、JUnit 与核对报告见 `.artifacts/backend-locked-20261118-0334/`。
- 后续修复 `alembic.ini` 的 `path_separator` 弃用警告，并在原回归用例中验证完整源码路径。以弃用警告为错误运行迁移相关测试，21 项通过，10 项因缺少隔离 PostgreSQL 服务跳过。唯一迁移头校验通过，修复前后的 PostgreSQL 离线升级 SQL 哈希一致。证据见 `.artifacts/alembic-path-separator-20261118/`。
- 在使用 CI 锁定镜像的隔离 PostgreSQL 16.14 容器中，前一轮跳过的 10 项迁移测试全部通过，零失败、零跳过。对全部 41 次 Alembic 子进程启用目标警告即错误，并核对标准错误输出，警告出现 0 次。测试容器已删除，回环端口已释放。证据见 `.artifacts/alembic-postgres-20261118/pinned/`。

---

# 320 像素工作台顶栏修复（2026-11-18）

- 窄屏顶栏在控件总宽度超过可用空间时自动换行。账号入口保留 44 像素点击区，通知浮层在顶栏下方打开。
- Demo 和 Production 分别通过 320、375、414 和 768 像素的顶栏检查。两种模式在 320 像素下均换行，控件右缘为 312 像素，通知面板完整显示在顶栏下方。
- Chromium 全套 102 项通过，零失败、零跳过，包含原失败的窄屏回归。20 项定向回归、构建、包体检查、TypeScript、架构检查及改动范围内的 ESLint 和 Prettier 通过。全套日志为 `.artifacts/topbar-320-20261118/chromium-full.log`，顶栏测量结果为同目录的 `layout-check.json`。

---

# 应用内使用指南（2026-11-17）

- 工作台右上角新增 `/guide` 入口。指南共 10 章，以 WT-023 演示流程串联监测、告警、Mission、审批和工单，并覆盖混塔、知识库、图谱、报告、Agent 和平台设置。
- 本地构建、TypeScript、改动范围内的 ESLint 与 Prettier、架构检查及 311 项 Node 测试通过。复用演示样例中的重复字符串保持导出数据等价，应用 JavaScript 包体为 2,764,415 字节，通过现有 2,764,800 字节上限。
- 320、375、414、768 和 1440 像素的布局和 WCAG 自动检查通过。已核对全部章节、页内锚点、16 个工作区链接和深色主题。截图见 `.artifacts/user-guide-visual/`。
- Chromium 回归 14 项通过，覆盖指南入口与返回、移动导航、直接访问章节、生产登录回跳测试环境和既有工作台交互。日志见 `.artifacts/user-guide-e2e.log`。
- 新手版新增 WT-023 只读演练并扩写既有章节，现有 11 章。修复演练复现的表格行点击问题，保留行内控件的独立操作。本地构建、包体、311 项 Node 测试与 15 项 Chromium 回归通过。已核对全部章节的页内锚点、19 个站内链接和 320 像素的演练页面。回归日志见 `.artifacts/user-guide-beginner-regression.log`。
- 2026-11-18 为 WT-023 演练加入 13 张只读 Demo 实际截图和编号标注，覆盖导航、告警、趋势、证据、审批、工单和报告。全部图片可加载，320 像素视口可查看原图。桌面浅色、窄屏深色和严重级别 WCAG 自动检查通过。构建、包体、311 项 Node 测试及指南的 6 项 Chromium 测试通过，日志位于 `.artifacts/guide-wt023/`。

---

# 历史任务：代码结构重构（2026-10-29）

状态：**COMPLETE_LOCAL_SOFTWARE_VERIFIED**。本轮按职责拆分任务中心与推理模块；计划和报告为仅本地文档：`docs/refactor/REFACTOR_PLAN-2026-10-29.md`、`docs/refactor/REFACTOR_REPORT-2026-10-29.md`。下方既有项目改进保持原外部验收状态。

| 编号    | 工作                     | 状态 | 最终证据                                                                                                            |
| ------- | ------------------------ | ---- | ------------------------------------------------------------------------------------------------------------------- |
| RF29-01 | 起点调查、保护与基线     | DONE | 1084份原件；前端旧9/9；后端153通过/2个既有断言失败，原件保留                                                        |
| RF29-02 | 任务中心职责拆分         | DONE | 1000→522行；17定义/导入绑定等价、116条旧断言保持；相关Node12/12                                                     |
| RF29-03 | 推理模块职责拆分         | DONE | 835→105行；12定义/88全局绑定等价、旧35名称兼容；相关179/179                                                         |
| RF29-04 | 冻结源码整合验证         | DONE | Node311/311（310叶case+1父test）、后端388/388、Chromium96/96；均零失败/跳过；build/原包体/覆盖率/全仓类型与lint通过 |
| RF29-05 | 独立复核、保护核对与报告 | DONE | 双向独立复核无发现；原文件无删除、HEAD/index/.env及历史后缀保持；测试PID20156退出、4179端口释放                     |

- 结构：页面保留查询/状态/筛选/组合，视图/支持/创建抽屉各归owner；推理旧入口保留兼容导出与工厂，schema/校验/两种provider分开。没有新增依赖或改变业务行为。
- 静态与预算：255源严格mypy、全量Ruff、488文件格式；TypeScript/ESLint/Prettier通过。覆盖率89.43%/52.63%/33.35%达到原89/49/32，原应用2764141≤2764800字节。架构事实、当前index制品策略和diff检查通过。
- 失败处理：基线2个审核用例按已有知识上下文契约加强断言，保留其余evidence/完整快照/SHA/存储原件严格检查；前端首轮310通过/1文档链接失败，按仅本地文档约定修正后全套311通过。早期等价验证器、unused imports与新浏览器定位失败均已修正且原件保留，不改写成首轮通过。
- 证据：`.artifacts/refactor-20261029/verification-receipt-v1.json`绑定源码与原失败/重验材料。后端扩大回归为26文件388项，浏览器为最新构建单次96项；SQLite/确定性provider及HTTP传输fixture明确，不作为真实模型/CARE、真实依赖、远端CI、生产发布或现场验收。未提交、推送或部署。

---

# 当前活动任务：项目改进（2026-10-23）

状态：**BLOCKED_EXTERNAL_ACCEPTANCE**。本地工程与阶段验证已收口，整体目标未完成；剩余真实服务、CARE、远端CI、专家评测与正式发布取决于外部前提。[简短当前状态](CURRENT_STATUS.md)；任务原文：[项目改进建议](docs/project-improvement-recommendations-2026-10-23.md)；条件：[验收矩阵](docs/improvement-execution-2026-10-23.md)。下方旧任务及其结论均为历史快照，不被本轮状态覆盖。

| 编号 | 优先级 / 范围 | 当前状态 | 下一项验收 |
| --- | --- | --- | --- |
| IMP23-01 | P0 CI 冻结、CARE runner、同提交 required checks | LOCAL_VERIFIED / EXTERNAL_PENDING | 真实 runner、制品和新 SHA 远端成功 |
| IMP23-02 | P0 OCR 独立镜像与正式发布链 | LOCAL_VERIFIED / EXTERNAL_PENDING | Linux镜像与实际签名/CVE/SBOM/部署/同版本联合验收 |
| IMP23-03 | P1 混塔与 OCR 持续回归 | LOCAL_VERIFIED / EXTERNAL_PENDING | 五场景真实依赖联合运行及新 SHA CI |
| IMP23-04 | P1 异步任务健康 | LOCAL_VERIFIED / EXTERNAL_PENDING | 真实Redis/worker中断、自然过期与恢复 |
| IMP23-05 | P1 真实工作流评测 | LOCAL_VERIFIED / EXTERNAL_PENDING | 专家标注案例、有限调用预算及供应商/PG验收 |
| IMP23-06 | P1 原件与数值复核 | LOCAL_VERIFIED / EXTERNAL_PENDING | 真实PG/MinIO/OCR浏览器联合场景 |
| IMP23-07 | P2 规模和并发性能 | LOCAL_TOOL_VERIFIED / MEASUREMENT_ONLY | 四场景真实多服务负载；生产规模和延迟资格未获 |
| IMP23-08 | P2 模块拆分 | LOCAL_SOFTWARE_VERIFIED / EXTERNAL_PENDING | 真实CARE全规模和业务服务场景保持待验收 |
| IMP23-09 | 当前状态入口 | DONE_LOCAL_VERIFIED | 当前/历史入口、候选制品与文档链接已核对 |

当前工程阶段（更新至2026-10-24）：本轮本地工程已收口。最终性能工具/生命周期/边界整合510/510、25源静态检查通过；前端308项Node（307叶case与1父test）、原覆盖率和包体门槛、构建/类型/lint通过；浏览器92个唯一用例最新结果通过（全套90通过与2个新增定位失败，修正测试后2/2定向通过，未将重验相加成94）。CARE、外壳、知识页拆分已验证。修正Windows launcher漏采后的单次SQLite/HTTP实测204/204成功，5个自有进程每个162次资源观测，原机组查询P95/P99参考仍未达标；真实Docker多服务运行未执行。外部条件已连续多个目标轮次确认未就绪，当前无可独立继续的必要工程项；用户已明确保留CARE和专家/预算为外部待办，无需重复索取。下方按阶段积累的“当前/正在”描述保留当时快照，以本段及表格为准。

- 最终性能阶段：`p2-performance-services-phase-receipt-v1.json`绑定510项无失败/错误/跳过测试、25源mypy/Ruff/格式/Bandit零发现、当前源码和保护摘要。`software-tree-small-v1.receipt.json`记录唯一新实测，实际解释器RSS峰值236335104字节、CPU增量43.453125秒；查询P95/P99=1233.29/1278.03ms，历史=973.13/1188.28ms，CLI3、measurement_only、qualified=false。自有树正常退出、5份原进程身份消失、端口释放；未将新资源方法与旧三轮作同条件优化同比，未因超标放宽预算。
- 最终模块拆分：`p2-module-split-phase-receipt-v1.json`绑定21份源码/测试与41份实际证据，确认CARE/外壳/知识页拆分及静态数据去重等价、原包体与覆盖率门槛通过；记录最终构建/TypeScript/ESLint、307个Node叶case及92个浏览器唯一用例最新结果。浏览器完整轮次90通过/2失败与修正后2项定向通过分别保留，不声称一次92项全绿。4179端口与登记的两个测试服务PID均已释放，真实服务和CARE全规模验收继续待外部条件。
- 最终候选与状态入口：`improvement-candidate-v1-receipt.json`的独立index候选通过制品策略、链接和架构检查，1085个blob，37原件备份/HEAD/用户index/.env保持。候选tree是未提交快照；随后仅更新当前状态/执行进度/性能说明，不将后续文档伪称属于该tree。所有原失败和历史阶段收据保留。没有提交、推送、付费模型调用或生产部署。

- IMP23-08 CARE子项 LOCAL_SOFTWARE_VERIFIED：原评估模块2745→1194行，输入、计算、证据各归属独立模块。35个定义AST/签名/旧入口对象身份、261项全局绑定、精确合成数值及旧制品重放一致；69个不同测试最新结果通过、零跳过，5源Ruff/严格mypy通过。共享首轮50/51的失败是services实际入口尚未登记，修复入口登记后边界6/6，旧失败原件保留。收据 `care-split/verification-receipt-v1.json`；原37文件备份及HEAD/index/.env保持。真实Linux runner、真实制品、PostgreSQL全规模与发布仍UNVERIFIED。
- IMP23-08 应用外壳局部验证：1129→447行，导航、侧栏、搜索、通知分离。28项Node、20项AST等价、TypeScript/ESLint/格式/架构检查通过，收据 `app-shell-verification-v1.json`。新增2项浏览器交互测试已登记但尚未运行；待知识页冻结后统一build、包体门禁、完整Node和浏览器验证。
- IMP23-07 services整合首轮：`services-integrated-v1.xml` 476项中473通过、3失败，均在资源采样测试，保留原日志调查整套运行下的进程RSS和采样失败原因；不能用此前18/18专项覆盖此次失败。20源严格mypy复验通过（`services-integrated-mypy-v2.log`），修正ROOT从定义模块显式导入；未运行Docker或真实多服务负载。
- IMP23-07 软件基线证据更正（2026-10-24）：复核三次旧报告发现API登记的是Windows虚拟环境Python launcher PID，RSS恒约5.4MB且CPU增量为0，实际解释器子进程未纳入。旧HTTP延迟/成功数及原报告保留，但旧“资源覆盖完整”仅成立于登记PID，不能证明API总RSS/CPU覆盖或定位瓶颈。正在修复实际执行PID/进程树观测并补回归；不改写旧阶段收据。现有日志未记录SQL/审计阶段耗时，不能断言查询尾延迟主要由审计造成。
- IMP23-08 前端整合首轮：统一build、全仓TypeScript及ESLint通过；`split-bundle-v1.log`显示原应用JS为2766363字节，超过2764800预算1563字节。保持原预算与资源计量，正在寻找等价去重；完整Node与浏览器尚未执行。
- IMP23-07 资源测试定位完成：原测试采样pytest自身，施加有界320MiB诊断分配后实测602–613MB，复现原3项同样失败；改用显式自有stdlib子进程后，相同压力下3/3通过，资源专项19/19。生产资源门禁及512MiB/1GiB预算未改，新增64MiB门槛真实对照验证显式纳入高RSS父进程仍拒绝。收据 `resources-isolation-receipt-v1.json`，原整合/压力失败均保留，下一步完整整合重验。
- IMP23-08 知识页局部验证：970→580行，上传流程231行、问答展示232行。45项AST等价、10份受保护源码/旧测试原SHA保持；46项相关Node（含5项实际上传命令配置/未知结果同键恢复）通过，类型/lint/格式通过。`knowledge-split-receipt.json`区分hook调度/传输fixture与真实命令实现；统一前端和真实业务验收仍待执行。
- IMP23-09 文档入口子项已验证：两任务文档按精确路径开放，其他docs规则保持；八语言README新增历史快照说明和当前入口、性能手册链接；架构登记新模块职责，原生成facts和历史正文保持。4项文档/架构检查及格式通过，`imp23-09-docs-receipt.json`保存13份文件摘要；根 `CURRENT_STATUS.md` 和最终候选全体核对仍在收口。
- IMP23-08 包体修复已验证：仅将 `lib/operations-data.ts` 的10个重复静态字符串提为私有具名常量；129次常量展开AST、8数据导出、269对象共享关系及7函数的2352次输入/返回/引用关系等价。`operations-data-dedup/final-receipt.json`保留dirty原件与逐项证据；build v2原应用2764138≤2764800字节，节约2225字节、余662字节，原门槛/依赖/资源分类保持。最新完整Node 308/308（含父test）、零失败/跳过，覆盖率89.38%/52.60%/33.34%达到原89/49/32门槛（`split-frontend-v2.xml/log`）。
- IMP23-08 浏览器正在执行：首个CLI因PowerShell未引用reporter逗号参数而未启动，`split-browser-v1.log`保留；修正启动后92项完整套件运行中。新增2项测试在桌面用默认可见role查找隐藏移动导航按钮，已通过失败截图/既有CSS定位；改为显式包含hidden的同一enabled水合断言，生产UI未改，待定向复验，不能把本轮浏览器写为通过。
- IMP23-07 最终状态竞态已修复：真实事件循环回归复现末跳取消后已有failure_codes但status仍measurement_only；序列化前按失败账本最终降级，整文件22/22通过，red原件保留（`services-integration-review-receipt-v1.json`）。全backend现冻结，正在顺序整合load工具、新software树和旧公共边界。

- IMP23-07 services组件进展：批量文档HTTP与积压控制`load-documents-backlog-v3.xml` 72/72，六路数据/只读保护`services-dataset-v2.xml` 16/16，SQL只读claim/恢复及共享collector/result身份`services-evidence-v4.xml` 49/49。Windows真实角色与命令整树`load-services-process-command-v7.xml` 21/21；stack集成`load-services-stack-v4.xml` 54/54，其中Docker输出为明确fixture，命令timeout/cancel/orphan使用真实自有子孙socket进程。资源`load-services-resources-v6.xml` 18/18捕获实际Python launcher和解释器子PID内存增长；容器统计为loopback fixture。各组件收据保留旧失败版本，不相加为无重叠总数，也不代表自然300秒租约、Docker或OCR联合实测。
- IMP23-07 总入口局部验证：`root-services-v1.xml` 59/59覆盖签名/输入/私有TLS bootstrap、实际TLS观测HTTP与入口失败/取消/清理保存；`load-services-api-v2.xml` 12/12使用真实ASGI/SQLite与实际services身份映射，验证4主体×6GET、JWT篡改、拒绝域、审计和完整测试头绕过的正反对照。修正服务scope漏mission等权限，保留tenant+farm隔离；外部graph/storage/rate/audit适配器明确fixture。总入口后续改动仍需最终整合重验。
- IMP23-07 独立复核修复：固定Docker本机transport，取消期间完整执行资源清理，命令执行改为内核Job/进程组整树包含；此前真实探针证实单杀父进程会残留孙进程，失败证据`load-stack-review-v1.json`保留。新增资源窗口探针发现首采样等待会使尾部漏采，现等待计入测量总预算；backlog最小180/600秒注册与实际剩余截止分离；完整bypass控制头用于有鉴别力的拒绝检查。正在补超时被下层转换为部分结果后不得启动下一工作负载的回归，尚不宣布services完整通过。

- IMP23-07 services局部工程验证（尚未集成完成）：`load-bootstrap-v1.xml` 79/79覆盖有界GET/新逐请求JWT、四主体两域、隔离配置、TLS材料、固定角色bootstrap和Compose拥有控制；其中Compose使用明确CLI输出fixture，命令时限/取消使用真实本地子进程，不代表Docker运行。API直接以DEVELOPMENT选实际MinIO/Redis分支，worker以TEST选离线确定性embedding；没有验证后改成production或填造镜像digest，私有配置SHA绑定且不继承provider凭据。文档只读SQL模块另有`load-document-evidence-final.xml` 21/21，真实SQLite业务事务/结果hash/权限范围/尝试证据，存储与parser输出明确fixture，索引可重试失败计unfinished。此前软件冻结阶段收据为`p2-performance-software-phase-receipt.json`；局部新测试含旧用例，不与154简单相加。整体与真实多服务/生产规模资格保持未完成。

- IMP23-07 工具局部验证：严格 profile/统计/可比性契约63/63（`load-contracts-v2.xml`），有界进程资源采样21/21（`load-resources-final.xml`）；Windows实际自有进程RSS/CPU采样成功，Linux分支尚未实机验证。真实HTTP排程器与软件生命周期回归仍在收尾，不能据此宣布全项完成。
- IMP23-07 软件工具 LOCAL_VERIFIED：最新真实HTTP排程41/41（`load-runner-v4.xml`）、真实SQLite/API/子进程生命周期19/19（`performance-e2e-final-v4.xml`）及10项架构/公开表面/模型/schema边界通过，连同上述契约和资源共154个独立测试。修复Windows低精度时钟、资源异常丢失账本、cleanup阶段取消可能漏停服，以及有效连接池配置未进入可比身份；正常/资源故障/停服取消三次各204请求真实成功，故障报告明确failed，均exit0释放端口，报告严格回读一致。早期代码同时修改导致源身份门禁失败、tuple/list回读差异及旧报告保留。当前正运行冻结源码下三次software-small测量；真实services四场景（尤其批量OCR/积压）尚需实现及外部运行，不将Docker不可用当作省略工程的理由。
- IMP23-07 冻结软件基线完成（测量资格仍false）：`load-software-baseline-v1.json` 保存三次独立新库/同profile/依赖/有效配置/环境/数据/缓存身份对照。每轮100机组+100历史请求、4预热和另10次权限控制；测量600/600成功、错误率0，机组P95=1045.58/1124.23/1071.02ms，P99=1162.22/1252.14/1157.98ms，持续超过500/1000ms参考；历史P95=918.94/953.34/938.93ms，P99=1016.94/1063.06/1018.85ms。资源实际302/302、312/312、308/308覆盖，三个自有API均正常退出/释放端口，业务表与保护摘要保持。三次CLI均exit3 measurement_only，未声称优化/生产达标。候选独立index/制品/链接/架构通过（`load-candidate-v1-receipt.json`），37原件/HEAD/index/.env保持；未提交推送。后续services实施方案在 `load-services-implementation-plan.md`，尚未实现，真实Linux/PG/Redis/MinIO/OCR与生产规模仍未验收。
- IMP23-07 首次软件测量已留原件：新建SQLite含9000条合成历史，独立Uvicorn/四真实鉴权主体、两授权域与拒绝域；200测量+4预热均成功，业务表不变、读取审计新增、原HEAD/index/.env与源码前后保持，自有服务退出/端口释放。机组列表P95/P99约1063/1109ms，超过预登记500/1000ms参考；历史序列约953/1079ms。报告 `.artifacts/performance-e2e/eeec62b8cbc740de948f82ee8c019050/report.json` 保留 `measurement_only`、qualified=false，不改阈值，不作为生产容量。该早期报告顶层仍用measurement_complete；后续工具改为更明确measurement_only及exit3，并补强异常清理与部分账本保留；最终同源码基线尚未运行。

- 起点保护：已保存 37 个已有修改或新增文件原件，记录 HEAD/index/.env 摘要；`baseline.json` 及 `original/` 位于 `.artifacts/improvements-20261023/`。未修改或复制根 `.env` 内容。
- 当前外部观察：2026-10-23 GitHub API 复核旧运行 `37715679784` 为五项 failure、一项 success、CARE cancelled，非正在排队；`remote-initial.json` 保存状态。本次尚未证明新提交成功或 runner 已配置。Docker 启动实际失败：backend 在创建 `dockerInference` socket 时报告系统无法访问文件，日志确认所有引擎已停；证据 `docker-start-failure.log`。只终止了本任务挂起的 `docker info` 查询，未重置 Docker、改系统配置或处理其他项目资源。Linux 容器验收待恢复运行环境。
- IMP23-01 冻结环境子项 LOCAL_VERIFIED：真实跨层 CI 改为 `uv sync --project backend --frozen --extra test`，把同一环境放入 GITHUB_PATH，迁移/seed/server 使用相同解释器，取消启动时隐式 resync。新增契约并通过 47/47；项目内新建冻结 `ci-env` 实际安装142包、pip check、该环境47/47、唯一迁移头0032与离线迁移SQL通过。证据：`p0-01-frozen-install.log`、`p0-01-frozen-contracts.xml`、`p0-01-migrations.sql`。这不是 Linux 或远端通过，整项保持 IN_PROGRESS。
- 远端刷新：公开 Actions API 确认最新运行仍是 `37715679784` / HEAD `bc88d450...`，总体 failure，详见 `remote-recent-runs.json`。Git HTTPS 查询遇443连接失败，不能冒充同步成功；连接器可读仓库与旧运行。专用 runner/真实制品路径待用户输入，未更改远端。
- 用户已确认（2026-10-23）：Linux x64 CARE runner 及 `WINDOPS_CARE_REAL_ARTIFACT_ROOT`、`WINDOPS_CARE_FULL_SCALE_ROOT` 尚未准备，按要求保留为外部待办。上条“待用户输入”为此前记录；当前无需重复索取，真实 CARE 与同 SHA 全部检查保持 UNVERIFIED，继续独立工程工作。
- 用户另已确认（2026-10-23）：脱敏专家标注案例和有限真实模型调用预算尚未准备，保留为外部待办。无需重复索取，不进行付费模型调用；IMP23-05 的真实供应商、专家样本和现场资格仍为 UNVERIFIED。
- IMP23-06 已开始实施：沿用原件授权与不可变摘录，新增按需本地 PDF 渲染及独立数值复核头/追加历史、五项来源身份绑定、独立复核与同键重放。首批真实 SQLite/API 证据门禁测试6/6（`review-evidence-v1.xml`），验证错误修正被拒绝→确认原值→独立批准四修订、收据/历史回读与篡改拒绝；浏览器观测在该单测中为明确fixture，不能据此声称真实浏览器/PG/MinIO闭环。完整迁移/权限/并发/浏览器验证仍在进行。
- IMP23-06 后端子项 LOCAL_VERIFIED：新增0033迁移、复核API与权威头/追加事件，相关扩大回归177/177（`review-integrated-v1.xml`），包含来源身份漂移、当前范围重验、独立审核、重放/并发、原文恒等、事务回滚、审计哈希和迁移约束；Ruff/格式、6源严格mypy和新增源Bandit零发现通过。已同步迁移头声明与实际业务场景证据脚本，真实PG/MinIO/OCR浏览器联合场景尚未执行。
- IMP23-06 网关子项 LOCAL_VERIFIED：补齐数值复核GET/POST与decision仅POST的生产路径；实际构建worker验证委托主体、方法、含查询参数目标、UTF-8请求体SHA、幂等key/重放响应头，30/30（`review-gateway-v5.log`）。初始路径拒绝及测试在vinext首次请求安装fetch包装器前注入传输导致的失败保留；先初始化再安装fixture后重验，不把传输fixture当作远端后端。
- IMP23-06 前端子项 LOCAL_FIXTURE_VERIFIED：本地PDF.js worker实际渲染合成PDF字节，SHA/页码/真实像素/区域/旋转裁剪降级、取消/超时/到期与800%移动端内部滚动通过；数值复核验证Unicode选区、原文保留、独立审批、未知请求跨组件卸载同键重试及主体隔离。最终默认浏览器90/90、0失败/错误/跳过（`review-browser-v5-default-port.xml`，4.3分钟），全前端295/295且原覆盖门槛通过（lines91.91%、branches52.24%、functions33.10%）；全仓ESLint/TypeScript和本阶段格式检查通过。默认套件仍不含真实外部服务场景。
- IMP23-06 包体和失败追溯：新增PDF依赖使旧全量总预算真实失败，原件保留；按需复核UI/PDF核心/worker分别设50/450/1200KiB上限，manifest动态引用、同源worker与所有静态JS计量门禁32项通过，未知资源仍计原应用。知识统计/属性及通知重复DOM等价去重后，v5原应用2764776≤2764800字节，复核UI36730、核心431097、worker1172645；全部113个JS共4405248字节，不把新增资源隐藏为零成本。Vite worker file URL及卡住时超时不结束均已修复并真实浏览器负向验证；首轮完整套件使用4197遇旧测试硬编码4179，失败/中断原件保留，确认默认端口空闲后重验90/90，未修改视觉基线或弱化断言。
- IMP23-06 交付边界：使用说明 [KNOWLEDGE_REVIEW.md](backend/KNOWLEDGE_REVIEW.md)，本地阶段收据 `p1-numeric-review-phase-receipt-v2.json` 保存具体源码/报告、独立候选清单与原37份修改及HEAD/index/.env保护；v1原件保留，v2仅澄清Node的296项含一个父test，JUnit有295个叶case。SQLite/API、真实PDF渲染的传输fixture和构建网关验证分别成立；已扩展的真实document场景尚未运行，不宣称PG/Redis/MinIO/OCR联合通过。旋转/裁剪未证实的框不绘制，未知命令只保存在当前页面内存；原摘录/检索语料不变，复核不授予作业许可。未付费调用模型、提交、推送或发布。
- IMP23-06 候选验证补强：独立索引首轮遇Windows subprocess默认GBK解码失败；UTF-8重验发现三份新PDF仍被全局忽略。已仅开放三个精确fixture路径并标记binary，其他PDF保持忽略；新增Git选择/属性回归通过，最终全前端296/296且覆盖率仍达原门槛（`review-frontend-v2.xml`）。候选v3的1012个blob通过制品策略/Markdown链接与三PDF字节恒等核对，原index/HEAD/.env及37份备份完整（`review-candidate-v3-receipt.json`）；各旧索引/失败日志保留。4179/4197/4198本任务测试服务监听均已释放（`review-browser-v5-services.json`）。
- IMP23-05 当前推进：发现生产知识检索此前仅传通用摘要，已让有界原段落、来源/版本/内容摘要进入诊断、方案与审核并持久化相同快照。真实 SQLite/PDF API→生产图测试先失败后通过，相关56/56；旧结构环境缺 pyOMA_2/scipy 的5项失败保留，改用既有完整冻结环境复验51/51（`knowledge-context-structural-v2.xml`），未修改依赖或削弱断言。请求前预算预留模块与生产适配器注入回归95/95（`workflow-budget-final.xml`），不代表付费模型调用。正在接通隔离数据库、源数据/答案分离、生产outbox执行和事后评分，未取得专家样本或真实供应商工作流资格。
- IMP23-05 来源与隔离子项 LOCAL_VERIFIED：独立输入/标签文件、原字节与案例双SHA、完整案例集合、来源文件大小/hash、显式范围和无预制结果/向量已接通；真实SQLite验证发现SAVEPOINT提前提交并修复，24/24（`workflow-eval-inputs-v4.xml`）。新数据库helper复现并修复可变目标名、提前清理成功、未创建却声明fresh和URL路由覆盖问题；SQLite实库与PG连接/迁移边界注入合计68/68（`workflow-eval-database-final.xml`），真实PostgreSQL仍UNVERIFIED。
- IMP23-05 生产执行子项：专用子进程冻结输入后，调用实际任务创建/outbox/七节点并保留失败与费用；拒答仍由生产0.5置信度门槛拦截，候选仅用于事后评分。runner真实SQLite+生产LiteLLM适配器传输fixture 10/10（`workflow-runner-v5.xml`），验证三次模型调用使用同一检索正文、失败回滚后费用/节点保留、无审批工单及SQLite不含隐藏响应标记。首轮3例usage fixture形状错误、后续1例仅给2方案被生产精确3方案门禁拒绝均已保留，修正fixture而未弱化门禁。真实CLI软件两例到达人工审核不等于标签质量通过。
- IMP23-05 评分/预算子项：独立score复验来源映射、拒答门槛、方案/五维审核和费用，保留全部分母；联合141/141（`workflow-scoring-v4.xml`），未知费用保持null、embedding按批内逐条完整容量预留、工作截止与清理宽限分离。当前发现安装版LiteLLM会把embedding的max_retries=0回退到默认2，正在修复专用进程的SDK内部重试控制并补真实SDK边界测试，不能宣称供应商预算闭环已完整通过。使用说明为本地文件 `backend/WORKFLOW_EVALUATION.md`；专家样本与付费预算尚未获本轮证据。
- IMP23-05 SDK与最终整合 LOCAL_VERIFIED：专用子进程导入前使用本地SDK元数据并固定默认重试为0，校验实际OpenAI客户端零重试，关闭fallback/Router/Responses分流并在退出恢复覆盖配置。离线真实SDK A/B/A观察2→0→2，chat/embedding最终HTTP方法截断各一次，首次导入在禁用socket连接/DNS的子进程中零网络尝试；SDK/预算61/61（`workflow-eval-transport-final-v2.xml`）。当前18模块整合 **295/295**、0失败/错误/跳过（`workflow-integrated-v3.xml`，120.23秒）。v1的1个新模块未登记、v2的1个新CLI误用旧帮助参数断言均保留；现按两个真实CLI分别检查参数，保持原27个console入口与无孤立模块门禁。
- IMP23-05 最终软件CLI与质量边界：`workflow-software-v3/run.json` 两例真实SQLite/outbox/七节点均停在人工审核、零审批/工单；独立 `score.json` **1/2符合合成标签**，拒答例仍给出诊断，classification/expected_stop失败且CLI exit1。该结果证明评分能揭示问题，不能把50%合成样例符合度称作真实模型准确率；未改变确定性实现或标签来制造全绿。原始供应商错误在outbox前安全转换，实际DB字节中不保存测试私有trace，已计费用量仍保留。专家数据/有限真实调用预算已询问但本轮尚未提供，真实PG/供应商/专家/现场资格保持UNVERIFIED。
- IMP23-05 静态与保护：10源strict mypy、18文件Ruff/格式、架构与10项前端文档/导入检查通过。Bandit原报告保留2项Low（B404/B603），人工核对为当前Python可执行文件+固定模块+独立argv+无shell+超时的子进程通用告警，未关闭规则，不能称零发现。精确源码/报告/评分/37份原件与HEAD/index/.env保护见 `p1-workflow-phase-receipt.json`；前阶段收据和失败原件保持。整体目标仍IN_PROGRESS，下一独立项为IMP23-06，已保存只读源码准备 `imp23-06-source-plan.md`，尚未实现或验收原件复核工作台。
- IMP23-02 发现并复现旧安全锁升级未同步运行身份：`pypdf==6.19.0` 与代码预期6.17.0不一致，新增全12核心包与hash锁一致性测试先失败（`p0-02-lock-red.xml`），同步代码预期后解析契约/进程/结果身份25/25通过（`p0-02-identity-green.xml`）。新隔离解析环境按当前hash锁实际安装87包，原环境和模型保持。
- IMP23-02 真实 Windows OCR 局部验收：新解析环境、既有固定只读模型和两页中文扫描件实际运行6/6通过（`p0-02-actual-ocr.xml`，137.41秒）。验证加密/损坏/空白/超大页面/错误模型拒绝，以及实际OCR生成15段、9表格单元格、正确页码/数值文字、SQLite段落入库/索引与原件API；API对象存储为测试内存适配器，不能声称PostgreSQL/MinIO/容器/现场已验收。
- IMP23-02 镜像策略与离线探针子项：新增独立digest/API父层/UID/命令/隔离环境检查及模型/扫描件/代码/完整锁身份校验。首轮55通过1失败（测试预期异常类型与Pydantic拒绝层不符）保留；修正异常分类后56/56通过（`p0-02-artifact-contracts-v2.xml`），两新增模块strict mypy/Ruff通过。这是策略测试，真实Linux探针尚未执行，正式发布链仍在实现。
- IMP23-02 部署策略子项 LOCAL_VERIFIED：新增三镜像+模型内容身份（保持旧双镜像v1身份）、OCR overlay、独立SA/Secret、单进程队列、3Gi资源限制、版本化只读模型PVC与受限依赖网络；拒绝额外网络授权、错镜像/模型、写模型卷、提权及配置漂移。原策略与新增负向测试90/90、四模块strict mypy通过（首轮类型问题已修正），实际 `kubectl kustomize` → renderer → policy CLI通过28资源/10工作负载。证据 `p0-02-deployment-v1.xml`、`p0-02-rendered-policy-synthetic.json`；使用明确合成digest，仅证明渲染/策略行为，不是实际集群部署或签名发布。
- IMP23-02 发布链代码已接入：OCR exact API父镜像构建、来源证明、Cosign、HIGH/CRITICAL扫描、SPDX、批准模型/探针ZIP、实际离线探针、三镜像部署、独立document_runtime报告与最后document_release_gate。最终门禁重新执行原11个API及结构门禁，不信任已有qualified摘要；独立报告必须绑定三镜像/模型/时间窗，逐项引用未失败/跳过JUnit，并包含持久化解析结果。报告收集脚本增加真实JSONB重建结果导出。尚未推送/实际签名/运行正式发布，整项保持IN_PROGRESS。
- IMP23-02 配置及输入验证：补齐API/relay等所有工作负载必需的解析路径声明，以实际Settings加载验证；更新后的渲染CLI证据为 `p0-02-rendered-policy-synthetic-v2.json`。归档首轮19通过1失败保留，定位Windows ZIP原始文件名规范化差异，补查orig_filename并用真实恶意ZIP字节复测20/20（`p0-02-inputs-v2.xml`）；未放宽路径/哈希/大小门禁。
- IMP23-02 验收脚本硬化：Bandit发现原脚本27条assert在Python -O下会消失；已全部改为明确RuntimeError拒绝，转换时保存27条件AST等价证据（`document-evidence-guard-equivalence.json`），一处随后按lint将not-is等价改为is-not。真实SQLite错误状态在独立-O进程中3/3被拒绝（`p0-02-guards.xml`）；17文件Ruff/格式、11源strict mypy、最终Bandit零发现（`p0-final-bandit.json`）。单脚本mypy首轮缺源码搜索路径的错误已通过显式MYPYPATH=src重验解决，未忽略类型错误。
- IMP23-02 扩大回归首轮349通过1失败（`p0-final-v2.xml`），唯一失败为旧测试硬编码两份扫描；现按预期三镜像更新为精确三份路径集合，并增加文档最终门禁位于结构门禁之后的断言。当前完整相关重验350/350通过、0失败/错误/跳过、exit0（`p0-final-v3.xml`，86.06秒），覆盖文档解析/任务/身份/归档/部署/发布、旧API/结构门禁、模块边界与业务runner。旧失败原件保留；不是全仓库回归或真实容器/远端资格。阶段摘要与源码哈希在 `p0-local-phase-receipt.json`。
- 当前保护核验：37份原件备份哈希全部保持、无原文件缺失，HEAD/index/.env未变；原修改中仅CI/两个相关测试/目标与进度有本任务增量，见 `protection-p0.json`。架构检查与10项前端文档/导入契约通过；原P1/P2范围和外部验收仍待推进。
- 前一轮 10 项前端、51 项后端定向通过保持其检查快照，不算本轮改动通过。
- IMP23-03 五场景 CI 工程已接入：保留 required check `business-cross-layer-e2e`，新增 maintenance / structural / structural-modal / structural-scope / document 独立矩阵，结构额外依赖与隔离 OCR 哈希锁按需安装；固定合成扫描件与模型清单随源码纳入。Node 入口转发全部场景参数和真实退出码，所有场景输出非跳过浏览器 JUnit；聚合要求同一 SHA / workflow / attempt 的五份报告、数据库/对象回读及成功清理，只上传脱敏 verdict。当前配置、聚合负向、扫描件和 runner 相关 124/124 通过（`p1-ci-v3.xml`），尚未执行本轮五类真实服务或远端 CI，整项仍 IN_PROGRESS。
- IMP23-01/03 发布检查重跑缺陷：旧实现接受同名同 SHA 历史任一成功，复现 4 失败 / 1 通过（`p1-latest-red.xml`）。现获取所有分页尝试，拒绝未结束尝试，按有时区的实际开始时间选择最新完成结果，时间缺失或歧义拒绝，不推测 ID 大小或页序；失败、取消、跳过、等待和旧结果均有回归。第一轮合并测试 123 通过 / 1 测试常量拼写错误（`p1-ci-v2.xml`），修正后上述 124/124 全通过；原失败证据保留。
- IMP23-03 候选与入口核验：实际执行 `pnpm test:e2e:business --scenario document --help`，先完整构建再由真实 Python 入口接收参数（`p1-launcher-build-help.log`）；这是入口/构建验证，不是场景运行。7 文件 Ruff/格式、4 脚本 strict mypy、12 项前端契约、Prettier 与架构检查通过。使用独立临时 index 生成候选树/ZIP，950 个 blob 通过制品策略，PDF/模型清单归档字节一致、无 `.env`/scratch；37 份原件、HEAD、用户 index、`.env` 保持，见 `p1-candidate-receipt.json`。未提交或推送。
- IMP23-04 队列观测子项 LOCAL_VERIFIED：能力接口增量返回 SQL 权限过滤后的等待/运行/重试、过期租约、超出解析预算、近24小时终止失败、最老等待/运行年龄及最多10条脱敏失败。租户/文档实体/DataScope 在聚合前过滤，禁止共享缓存；读接口不重投任务。真实 SQLite/API、越权/匿名拒绝、异常脱敏、过期领取恢复及旧知识/模块/公开表面/Schema 回归62/62通过（`p1-health-v2.xml`）；补充跨租户隔离后当前健康模块12/12通过（`p1-health-final.xml`），两新增/改动源 strict mypy、Ruff/格式通过。恢复测试实际执行生产领取/发布逻辑，但解析输出为明确的协议 fixture，不是实际 OCR/PG/Redis 联合验收。
- 当前前端完整测试238/238、0失败/跳过，覆盖率 lines91.53%、branches51.61%、functions32.91%达到原门槛；已构建制品通过包体预算，证据 `p1-frontend-coverage.log`。增量发布/聚合/健康代码Bandit零发现（`p1-bandit.json`），架构与文档链接通过。阶段代码与证据摘要在 `p1-local-phase-receipt.json`，原失败报告保持。
- IMP23-04 恢复投递修复 LOCAL_VERIFIED：复现失败/过期任务每两秒重复投递、最早50条占用扫描窗口的问题（`p1-recovery-red.xml`）；新增事务性五分钟投递预留，仅更新 dispatched_at，不覆盖状态、尝试次数、claim token 或租约。连续 relay 50→1→0、SQLite并发预留无重叠、发送失败后间隔重投和新领取保护验证通过；相关39/39（`p1-recovery-final.xml`），中间时区测试断言失败原件保留。这不代表 PostgreSQL 行锁或真实 Redis 验收。
- IMP23-04 能力 API 与验收边界：API 已接入专用 worker 观测，只有配置齐全、身份匹配、有效心跳和真实运行预检同时成立才允许 worker_health_verified；健康/范围API、停启控制器、证据失败拒绝、旧业务runner相关57/57（`p1-health-root-v1.xml`）。旧空租约按实际领取规则满五分钟才视为到期。真实 document 场景新增自有worker强制停止→租约过期→离线排队→重启解析→终态失败与范围隔离断言；尚未运行依赖服务，不能据脚本实现标记真实场景通过。
- IMP23-04 前端局部验证：健康条已接入配置/就绪/积压/预警/离线/版本不符/过期，后台暂停、前台15秒刷新和读取失败撤下旧健康；失败/未知队列不填零，配置允许时仍可排队。当前构建、包体预算、全仓类型检查及相关ESLint通过，前端测试覆盖率 lines91.64%、branches51.78%、functions32.94%达到原门槛（`p1-health-frontend-coverage.log`）。浏览器 fixture 与最终 worker 回归仍在进行，整项保持 IN_PROGRESS。
- IMP23-04 心跳与就绪软件 LOCAL_VERIFIED：Redis服务器时间/45秒TTL、最多32条有界观测、完整提交/解析源码/模型/核心版本/完整锁比较、实际broker调用与消费者活性、独立预检已接通。复核发现的完整锁身份缺口、缓存迭代误算Redis成功、关闭异常跳过清理三处均修复并负向测试。最终worker相关63/63（`worker-health-v3.xml`）；扩大健康/恢复/任务/隔离/公开契约/发布回归224/224、0失败/错误/跳过（`p1-health-integrated-v1.xml`），Ruff/格式、严格mypy与生产源Bandit零发现（`p1-health-source-bandit.json`）。报告有重叠，不累加为唯一测试数。
- IMP23-04 真实 Windows 预检 LOCAL_VERIFIED：当前三文件源码、固定完整依赖锁与只读模型，实际初始化Docling/OCR/布局/表格pipeline，10.61秒成功；模型前后全量哈希、子进程退出/临时目录清理通过。证据 `worker-health-runtime-preflight-v1.json`。这不含真实Redis Lua或Linux镜像；SQLite租约及Dramatiq传输fixture不冒称真实消息服务。
- IMP23-04 UI 验证 LOCAL_FIXTURE_VERIFIED：最终浏览器13/13（`ocr-health-browser-v4.xml`）、Node专项20/20、全部前端248/248与原覆盖率门禁通过；320/375/414/768/1440布局及八状态预览已实际查看，类型/lint/格式通过，自有4196服务监听已释放。证据 `ocr-health-ui-receipt.json`；首轮命令引用错误和预览测试路径失败分别保留v1/v3日志。浏览器使用明确传输fixture，当前真实API/Redis/worker中断恢复仍待独立服务。
- IMP23-03 证据读取补强：新增真实UTF-16/LE/BE JUnit表明原字节DOCTYPE检查可被多字节编码绕过，3个失败保留于 `p1-health-xml-red.xml`；现仅接受Playwright UTF-8并在解析前检查空字节/声明，原字节摘要保持，当前矩阵/汇总52/52（`p1-health-matrix-final.xml`）。扩大脚本Bandit原件 `p1-health-bandit.json` 保留；通用subprocess和显式测试凭据字面量提示按边界复核，XML声明拒绝已用上述真实编码反例验证，不将全脚本扫描声称零发现。
- IMP23-03 结构范围证据硬化 LOCAL_VERIFIED：14个生产assert改为显式RuntimeError，全部条件与其他AST保持（`structural-scope-guard-equivalence.json`）。真实SQLite在独立普通/-O/-OO解释器中均拒绝错误实体计数，相关11/11（`structural-scope-guards-v2.xml`），严格mypy、Ruff/格式与Bandit B101检查通过；首轮因测试未声明test环境而被Settings拒绝的原报告保留，没有放宽生产配置校验。
- 当前子项：健康阶段源码及证据汇总至 `p1-health-phase-receipt.json` 后，推进真实工作流评测的生产内容连接、输入/标签隔离和预算门禁。CARE 外部待办无需再次索取；Docker/Linux、真实队列故障与正式发布仍未验证，专家案例/有限付费预算、数值复核、性能及模块拆分范围保留。

---

# 历史任务：GitHub Actions 修复（2026-10-08）

状态：**LOCAL_FIX_VERIFIED / CARE_RUNNER_NOT_CONFIGURED / REMOTE_RECHECK_PENDING**。本次起点 `bc88d45080ef0cb0cbe446695e862755cf8e4edb`，工作树干净。远端运行 `37715679784`：真实跨层 E2E 成功，frontend/backend/browser/business/postgres 五项失败，CARE 等待专用 runner；用户确认尚未配置 runner。分支保护读取被 GitHub App 的 administration 权限限制拒绝；仓库发布脚本明确要求七项成功，不把它误称为已读出的分支保护设置。

- 已定位并修复本地文件掩盖的 CI 输入缺口：Git ignore 与制品策略仅开放七份必要运维文档的精确路径，其他 docs 保持本地忽略/禁止提交，大文件与缓存限制不变；目标/进度中的本地制品改为明确的本地文件引用。Markdown 检查同时要求目标在仓库文件清单中，避免 ignored 文件掩盖干净克隆断链。最新前端构建、包体和覆盖率测试 236/236，0 fail/skip；覆盖率 lines 91.55%、branches 51.65%、functions 32.91%，原门槛保持。
- CARE 官方源码、许可证的已冻结 v6 哈希来自 CRLF 表示；官方固定 commit 的 Git blob 为 LF。校验仅统一这两种换行，保留既有协议/制品身份以及 commit/tree/gitlink 门禁；新增 LF/CRLF 与源码篡改回归。CARE/运维/发布契约首轮 57/57 通过。Windows 所有权校验支持路径大小写/分隔符差异，并保留 PID/创建时间/命令/可执行文件与目录边界核对；本机实际 sentinel、JSON 重放、错误身份拒绝、幂等停止、占用端口和兄弟目录拒绝通过，GitHub runner 仍需新运行验证。
- PostgreSQL 五组契约远端已经通过，后续 migration 声明验证因缺少 ignored 发布手册而失败；所需文档已纳入本次候选文件。
- 业务 E2E 远端在 Compose up 阶段失败。registry 探针证明 Docker Hub 的 frozen MinIO 镜像不可拉取，Quay 同版本不可访问。固定官方 minio/mc commit、源码归档 SHA-256、Go/Alpine 基础镜像 digest 的源码构建与真实重验已通过，见下述收据；旧缓存版成功仅保留为历史比较。
- 证据：`.artifacts/ci-repair-20261008/`，原远端业务报告、失败日志和本地回归保留。尚未 commit/push/发布；CARE 真制品、专用 runner、当前提交七项远端成功与正式发布保持 UNVERIFIED。

### 后续验证与安全修复

- COMPLETE_LOCAL_BROWSER_VERIFIED：完整浏览器首轮 66 pass / 1 fail，暴露移动导航在水合前接受点击却不开抽屉；修复初始化完成前的 disabled 状态，增加阻塞 JS 加载的实际回归。专项 4/4、最终完整浏览器 68/68（0 fail/skip），最新前端 236/236 和覆盖率门槛、ESLint/类型/格式均通过，未更改视觉基线或延长断言超时。
- COMPLETE_SOURCE_BUILT_MINIO_BUSINESS_VERIFIED：固定官方 MinIO/mc 源码及归档 SHA、基础镜像 digest 的两镜像已实际构建。首轮 Go 模块下载 EOF 留证，缓存构建重验成功。新 MinIO 的维护业务真实闭环通过；新的冻结 Python 环境下再次运行也通过，5 个 MinIO 对象回读、业务数据库/异步 worker、cleanup、原 .env/index 保护均通过。证据为 `20261008023744-dd5d06` 与 `20261008024606-190a5f` 的 report.json；不是旧 registry 缓存通过。
- COMPLETE_LOCAL_SECURITY_VERIFIED：Bandit 的生产 assert 改为明确的超时选择分支，保留普通/委员会推理的超时与审计行为。pip-audit 初次发现 5 包 14 项漏洞；仅升级 langgraph-sdk 0.4.6、multidict 6.9.1、PyJWT 2.15.1、pypdf 6.19.0、urllib3 2.8.0，并冻结最低安全约束及两个运行容器导出锁。OCR 独立锁仅同步 pypdf 6.19.0，CPU/其他包版本保持；本轮不复述旧 OCR 模型精度验收。独立 `.artifacts/ci-repair-20261008/backend-verified-env` 安装冻结全 extras/groups，原 backend/.venv 未同步或覆盖；该环境 pip-audit 无已知漏洞、Bandit exit0、204 源 strict mypy、382 文件 Ruff/格式和锁导出检查通过。
- COMPLETE_CLEAN_CHECKOUT_VERIFIED：在项目内部的独立 Git 索引与 clean-checkout 验证候选文件，原索引保持；LF checkout 的 Markdown 文件清单检查、唯一迁移头、CARE 等价门禁、57 项发布/运维契约通过，不依赖 ignored docs/制品。最新入口/路由/schema/工单契约 13/13 通过；候选文件纳入索引后暴露 docs 前缀禁令，已使用现有精确路径例外限定七份 CI 必需文档。最终 37 文件候选的制品策略（926 blobs）、架构与 Markdown 核对通过；`candidate-final.json` 与总收据记录最终 tree/源码 SHA，旧轮次保留各自快照。
- 原环境完整后端：996 项收集，951 passed / 5 failed / 0 errors / 40 既有外部门禁 skipped，4254.574 秒，原始 XML/log 保留。两项 CLI closure 失败经独立 `-x` 复现为 PATH 未加入 Scripts，CI 原工作流已有 GITHUB_PATH 设置；冻结新环境补齐 PATH 后三项 closure 通过。另三项是下述未同步的契约，修正复测通过，不将该原全量改写为零失败。额外 branch 覆盖率首轮主动中断后改用 CI 原参数，中断记录保留。CARE runner/真实制品与七项新 SHA 的远端成功仍待外部前提，审批请求仅针对修复分支/PR，尚未据此执行远端写入。
- COMPLETE_LOCKED_RELATED_REGRESSION：冻结新环境及正确 Scripts PATH 的 18 模块最终回归 179/179，0 fail/error/skip，包含 CARE 依赖/参考、运维/发布、broker/本地配置、推理超时与思考开关、JWT/权限、安全、知识解析/段落/异步解析/结果身份/子进程和 WT-023 完整审计工作流；不与旧轮次重叠相加。`locked-regression-final.xml`、`local-verification-receipt.json` 保存范围和源码 SHA。CI 固定 uv 0.12.1 的 `lock --check` 通过；标准 pnpm start 的 Demo 与无效生产配置失败关闭 smoke 通过。源码构建的 MinIO/mc 两服务真实 bucket/version/lifecycle 初始化退出0及新项目清理通过，收据 `minio-init-receipt.json`；没有操作原本地依赖栈。
- COMPLETE_FROZEN_CONTRACT_REGRESSION：全量回归收集到三处既有 Docling 增量未同步的契约，已按真实入口/路由/schema 补齐：登记解析计算与独立 actor 两个进程引用；严格冻结新增 GET parser-capabilities 路由，保留原 95 条路由摘要；严格冻结可选 parser 字段及 native 默认值，投影该单一扩展后保留原 58 个 legacy schema 摘要。冻结新环境 8/8 通过、相关 Ruff/格式通过；原全量中的旧断言失败保持，不能据此改写为一次零失败全量。
- COMPLETE_LOCAL_COVERAGE_BUDGET：原全量全局 76.10% 达到 68% 门槛，但原工单关键模块 86.73% 低于 88%，原失败保留。新增真实数据库/已批准工单测试，证明前序未完成及不合格测量被拒绝、五任务状态不变、零现场证据写入。冻结新环境最终修复模块 16/16（0 fail/error/skip）通过，包含原五个失败 case 和新工单门禁；原全量数据与该轮当前同源码数据累计的覆盖率全局 76.16%、工单模块 88.50%、修改行 100%，全部原预算通过。证据为 `backend-remediation-final.xml`、`backend-final-coverage.json` 与 `backend-coverage-budget-final.log`；累计覆盖率不能冒称一次完整零失败运行。

---

# 文档维护记录：八语言 README 同步（2026-10-08）

状态：**DONE_DOCUMENTATION_VERIFIED**。按当前 HEAD `11847e5`、代码/配置及最新软件验收核对英语、简体中文、德语、西班牙语、法语、日语、韩语、意大利语八份 README；本轮只更新 README 与此进度记录。

- 内容：统一陆上混塔阶段与本地软件/现场/正式发布边界；补齐六份译文缺失的混塔章节；新增独立 Docling PDF/中文 OCR、表格/页面来源、数值人工复核、异步状态/租约/三次尝试、原生 v1 重放兼容与权限重验说明；同步结构队列手动启动、托管启动的结构 worker、解析部署入口、工作区/API/架构/技术栈与新增文档镜像的发布资格要求。源码 AST 确认后端目录 18 工具，纠正旧译文的 11 工具；Demo 保持 16 工具。
- 验证：八语言 32 个二/三级章节、每份 17 个可执行命令/配置块、配置标识符及外部 URL 一致；208 处本地文件/图片/锚点与双向语言导航通过。八份 Prettier、架构事实、仓库制品策略、`git diff --check` 通过；发布流程文档契约测试 46/46、0失败/错误/跳过，唯一迁移头 `0032_structural_workflow` 通过。证据：`.artifacts/readme-update-20261008/documentation-validation.json`、`release-pipeline.xml`。
- 边界：本轮验证仅覆盖文档及相关契约，没有重跑应用构建、业务服务、OCR/模型或现场/正式发布验收；2026-10-07 解析和此前混塔验收保留各自源码快照，不把历史软件验证改写为生产资格。未提交、推送或发布；未修改业务代码、依赖、数据库、凭据、服务与历史收据。

---

# 当前活动任务：文档解析增量（2026-10-07）

**兼容性收尾 COMPLETE_LOCAL_SOFTWARE_VERIFIED（2026-10-07）**：保留原生v1请求哈希，省略/显式native都可用旧键重放；换parser拒绝旧键，原生/Docling均在读取收据或原件前复核当前权限，撤权不增加replay_count。专项13/13（包含在当前八模块80/80中，不重复相加）；208源码strict mypy、相关Ruff通过。最终实际服务20261007104442-70218e与Linuximage-20261007104429-756032重新验证当前源码，204安装源/结果SHA/对象/图/审计、cleanup与.env/index/HEAD/五个参考源SHA全部核对。最终收据：`.artifacts/document-parser-20261007/software-verification-receipt-v2.json`；下述v1收据保留为首轮快照。

状态：**COMPLETE_LOCAL_SOFTWARE_VERIFIED**。按原混塔技术方案在既有平台上补齐独立 PDF/OCR 软件链路。起点 HEAD `6c5721b`，工作树干净；未重做历史首版闭环或重构。任务：本次实施任务（本地文件：`docs/design/document-parser-implementation-2026-10-07.md`）；运行说明：[DOCUMENT_PARSER.md](backend/DOCUMENT_PARSER.md)；验收：本次软件验收（本地文件：`docs/reports/document-parser-software-acceptance-2026-10-07.md`）。

- D07-01：DONE_LOCAL_VERIFIED。已读取规则/目标/当前验收/技术方案/源码与本地 Docling 参考；当前知识段落/入库、结构子进程、结构工作流与真实 FDD 模态闭环五模块42项回归正常 exit0；收集数量与输出/进程退出对应，首轮未请求 JUnit，不冒充已有 XML。`d07-01-receipt.json` 保存范围/退出状态及 `.env`/index/HEAD 保护核对。
- D07-02：DONE_WINDOWS_LINUX_VERIFIED。通用CPU哈希锁/Windows87包、pip check、预取模型来源/许可证/commit与字节清单核对。七执行模块/12核心包在子进程实际观察；actual-runtime-v5.xml六项真实离线转换全通过：两页中文、正负数/单位、15段/9表格单元格、空白第一页及坏PDF/空白/加密/超尺寸/错模型拒绝。Linux当前镜像无网络/只读/UID10001探针通过，204已安装源码逐字节一致；主环境不安装OCR依赖。SQLite/内存对象接口夹具与实际服务分别说明；领域OCR精度UNVERIFIED。
- D07-03：DONE_LOCAL_SOFTWARE_VERIFIED。显式入口、独立actor/relay、租约恢复、三次尝试终态、原件前后重验、解析/段落/索引事件事务发布接通。十项声明协议状态挑战及真实服务终态通过；当前知识/权限/图/解析/哈希八模块77项、运行器/结果/隔离broker21项通过（不同轮次与重叠不累加）。待解析/失败正文不产生向量或#body引用；旧租约不能成功或失败写入。
- D07-04：DONE_LOCAL_SOFTWARE_VERIFIED。知识工作台接通真实状态/页码/区域、配置读取重试与数值复核提示；7项浏览器fixture全通过，236项前端单测、构建/包体/类型/ESLint/Prettier通过。未知响应冻结文件/文档ID/幂等键，503→403→202只一次PUT；真实服务最终保留三次上传授权超时，原键核验后取得真实200/202并完成索引。表格框明确table_region，不伪造精确单元格框。
- D07-05：DONE_CURRENT_SOURCE_LOCAL_VERIFIED。最终真实服务20261007102500-1a5b57的browser1/1、PG/Redis/MinIO/Neo4j/专用worker、两原件SHA、15段/9单元格/1536维向量、JSONB回读结果SHA、持久读审计、三次坏PDF失败及越权拒绝全部核对；最终Linuximage-20261007102459-8e6ac0通过。服务与镜像源码运行期间不变，自有服务/registry/volume/进程清理；208源码strict mypy、26文件Ruff lint/format与架构检查通过。总收据：`.artifacts/document-parser-20261007/software-verification-receipt.json`。
- 失败与修复：原始坐标/CPU索引/HOME/调用参数/浏览器定位与所有服务超时失败保留。Linux发现Windows锁未带平台条件、API site-packages污染独立NumPy、OpenCV缺实际动态库，分别由通用锁、-I显式包加载与专用镜像动态库修复，并重新验证。四旧文件仅统一混合换行，归一化字节与AST一致；最终服务/镜像在格式后的精确源码重跑。旧首版/重构/D07早轮收据保留为原快照，不冒充当前源码。
- 保护：原 `.env`、Git index/HEAD、历史收据与其他项目服务保持；独立临时依赖/模型/证据使用 `.artifacts/document-parser-20261007/`。不提交、推送、发布或上线。真实试点、领域精度和正式发布资格继续 UNVERIFIED。

---

# 历史活动任务：代码重构（2026-10-06）

状态：**COMPLETE_LOCAL_VERIFIED**。授权：用户要求重构当前项目，并选择按现状确定重点；基线 1183102af943fdb922d10eb1c07a344f9b940221，起点工作树干净。计划与完整记录：docs/refactor/REFACTOR_PLAN-2026-10-06.md、docs/refactor/REFACTOR_REPORT-2026-10-06.md；不可覆盖总收据：.artifacts/refactor-20261006/verification-receipt.json。

- R26-01 / R26-02：DONE_LOCAL_VERIFIED。Agent工具协议/目录/参数校验与五类处理器、共享辅助函数拆分，执行主文件1934→201行；旧导出同对象、序列/100条内存历史由一处维护。82/82原声明token等价，233前端单测、完整构建/包体、覆盖门槛（91.52%/51.56%/32.90%）、typecheck/ESLint/Prettier与63/63浏览器通过。
- R26-03：DONE_LOCAL_VERIFIED。图预算/SQL分页/构建/稳定序列化独立，主文件1361→866行；共享Outbox写入、推理schema、知识制品常量与窄配置Protocol解除三组旧SCC。52/52函数/类AST等价，无环/可达性/27 CLI、权限/图/审核/知识/事务/结构FDD及闭环回归完成；196源码strict mypy、Ruff、318 Python文件格式通过。
- R26-04：DONE_LOCAL_VERIFIED。结构页精确路径哈希和实际Docker/子进程/CI/验证入口补齐；架构/0032唯一迁移头一致。模拟browser上传origin配置修复，真实后端仍需显式配置；八语言README Demo工具数纠正为实际16。旧告警替身改用真实Alarm、WT-023后端18工具精确集合同步，原断言保留。
- 后端原始全量：913 passed / 2旧测试failed / 40外部门禁skipped；核心原始轮次787 passed / 相同2旧测试failed / 126 deselected。两轮在修正前已收集旧fixture。当前两个模块14/14复测通过，覆盖并解决这2项；去重915个非外部case有通过证据，不冒充一次零失败全量运行。所有原始XML/失败/trace保留，40外部条件保持UNVERIFIED。
- 失败修正证据：旧SimpleNamespace缺已有Alarm.code，create_mission函数AST与HEAD一致；HEAD已包含query_structural_context而旧断言仅17项，保留精确18项集合。CARE进程PATH复测3/3、模拟上传10/10与完整63/63通过。首轮构建/类型基线、漏页/SCC/可达性、重叠源码的失效模态轮次、PATH/旧fixture/旧目录及harness失败均保留。
- 保护与边界：513源/config最终快照一致；三处import格式、Dramatiq精确类型及两处旧缩进delta明确，后两者整文件AST一致，结构计算版本文件在最终回归期间保持。原.env/HEAD/index意图与历史进度后缀保留，无迁移、依赖升级、付费模型请求、提交、推送或上线。正式联合、镜像/安全发布和现场资格仍UNVERIFIED；以下首版验收属于其原源码快照。

---

# EXECUTION_PROGRESS.md

# Long-running Execution Progress

## 当前活动目标：混塔风电运维智能体平台（2026-10-05）

### 当前验收结论（2026-10-06）

状态：**FIRST_RELEASE_SOFTWARE_LOCAL_VERIFIED**。用户“先实现软件，试点资料后续提供”的首版软件范围已实现并验证；技术方案的现场影子运行、正式发布和条件性 P4 不在此软件结论中宣称通过。

- P0/P1：软件契约/11个参考身份、构件/索束/校准/原件/质量门禁、独立异步 pyOMA2 FDD、直接索力与环境基线完成。
- P2：原生段落与原文、工程证据/独立声明审核、结构 Mission、审批/复测/健康/案例、工作台实际 API 和受权图投影完成。
- P3 软件：当前同源码三场景（索力、30窗模态、范围/依赖故障/队列恢复）真实服务 browser 各1/1，分别2/2/32个队列结果、3/7/34个原件、9/17/18表与持久审计/Neo4j核对。207源码/构建SHA一致，每场声明fixture bundle独立，不冒充正式同镜像evidence_set。
- 最终回归：332/332、0失败/错误/跳过，正常exit0；架构/0032迁移头、12产品源和5harness源strict mypy、21文件Ruff/格式、新增结构Bandit通过，重叠测试不累加。
- 最终镜像：images-20261005192608-c43290 API/结构实际Linux构建/两探针通过；exact API父层、专用命令、线程限制核对。234构建源保持、两个已安装包各191源与当前代码逐字节一致；FDD0.5Hz/flat-line拒绝、非root/只读/无网络、完整131锁中130适用包及pip check通过。
- 真实缺陷修复：Neo4j投影交错读取有界版本/数量/逐行检查；新结构结果JSONB数值等价哈希，保持精度/类型与旧幂等规则；每次分析冻结声明部署及实际执行版本。所有旧失败/trace与不可变阶段收据保留。
- 总收据：p3-final-software-verification-receipt.json（本地文件：`.artifacts/hybrid-tower-20261005/p3-final-software-verification-receipt.json`）；可读记录：软件验收（本地文件：`docs/reports/hybrid-tower-software-acceptance-2026-10-06.md`）；当前语义：软件契约（本地文件：`docs/design/hybrid-tower-software-contract.md`）。
- 保护：原.env/HEAD/Git index、历史进度后缀保持；验证服务/registry/volume/进程已清理，保留本地镜像；无提交/推送/发布/上线或付费模型评测。
- **UNVERIFIED**：真实试点输入/校准/规程/阈值/独立测量/责任人、影子运行和领域精度；正式签名/CVE/独立双镜像联合资格及旧发布阻断保留。Docling/OCR/bbox、SSI/阻尼资格、标定绝对索力和OpenFAST/Kratos按实际前提另行推进。

### 阶段执行记录（以下为当时快照，当前状态以上述验收结论为准）



- P3 最终相关回归：CURRENT_SOURCE_REGRESSION_LOCAL_VERIFIED。provenance-final-regression-v1.xml 332/332、0fail/error/skip，测试进程正常exit0；结构/科学/结果哈希/基线/知识工程审核/图一致性/工作流/配置/API/旧发布/双镜像治理26模块。先前139/1失败与3/3专项保留，没有弱化断言。架构、0032唯一迁移头、12源码严格mypy、21文件Ruff/格式、Bandit/diff、README CN/EN格式通过。Linux最终源码双镜像v5构建中，整体Goal仍IN_PROGRESS；正式与field UNVERIFIED。
- P3 当前源码三场景：CURRENT_SOURCE_THREE_SERVICE_SCENARIOS_VERIFIED，整体IN_PROGRESS。scope 20261005185320-ba2fe6 / force 20261005185707-3f8d5d / modal 20261005190140-6d5db9均完整passed/cleanup/env/index=true，每场browser1/1，207源码/构建同一哈希快照。分别2/2/32个真实队列计算，全部算法/执行代码/声明部署与PG回读数值结果SHA核对；3/7/34个原件SHA，9/17/18表精确计数与实际持久读审计、Neo4j核对。modal真实256秒墙钟窗/30窗24train6holdout/健康/案例闭环通过，305审计、图126/196；force64审计图42/55、scope79审计图30/35。每场release/bundle是独立synthetic fixture，不冒充同一个正式evidence_set。收据p3-current-closures-verification-receipt.json不可覆盖。最终相关回归运行中，最后Linux当前镜像待执行；正式签名/CVE/独立联合与field UNVERIFIED。
- P3 当前版本索力闭环：CURRENT_PROVENANCE_FORCE_SERVICE_LOCAL_VERIFIED。20261005185707-3f8d5d完整passed/cleanup/env/index=true，browser1/1；实际FDD与flat-line共2结果的声明部署/执行代码/算法/PG回读新SHA核对，17表精确计数、7原件SHA、64读审计、Neo4j完整闭环/撤回排除验证。源码与scope v4同一快照，未更改算法/工单门禁。当前30窗modal验证进行中，广回归与Linux当前镜像待完成，Goal IN_PROGRESS，正式/field UNVERIFIED。
- P3 版本归属真实范围/恢复：RUN_ATTRIBUTION_SCOPE_REAL_SOFTWARE_VERIFIED，整体IN_PROGRESS。scope v4 20261005185320-ba2fe6完整passed/cleanup/env/index=true，浏览器1/1；2个真实队列FDD结果在PG回读后逐条部署声明/执行代码/库身份与新数值JSON结果SHA全部一致，3个MinIO原件SHA、9表精确计数、79持久读审计、Neo4j30/35以及越权/三依赖故障/停止重启恢复核对。207源码/构建SHA保持；收据p3-provenance-service-verification-receipt.json不可覆盖。前三次真实失败及cleanup保留，已修复投影交错读取和JSONB数字哈希差异；当前force/modal、更广回归与最后Linux镜像仍待验证。正式release/field保持UNVERIFIED。
- P3 每次分析版本归属：VERSION_BINDING_IN_PROGRESS。可信双digest/bundle与执行代码/哈希规则SHA冻结进分析身份，参与去重并核对；错版本零观察终态，legacy明确unbound/null。旧Python序列化结果SHA被真实PG JSONB规范化负零/数字写法改变，已实际复现并实现openvigil.structural-result-json.v1，仅新结构结果使用，保留精度/JSON类型并拒绝NaN/Inf；jsonb-20261005185158-b2ce6a真实PG/FDD回读PASS且自有服务清理。新30项、12源码strictmypy、21文件Ruff/格式/diff通过。首轮service v1/v2因真实Neo4j重建交错读悬空关系失败，通过before/after版本+数量+逐行版本与最多3次重读修复；7一致性/诊断测试与3并发专项通过。v3浏览器1/1故障/worker恢复PASS但SQL结果SHA校验失败，整体FAILED/cleanup/env/index=true，所有失败保留。旧广回归139pass/1barrier超时未忽略，待独立完整重跑；格式失败修复有AST一致证据。当前service v4重新验证全链路，最终Linux镜像/完整当前源码闭环仍待完成。整体IN_PROGRESS；正式联合/现场UNVERIFIED，无提交/推送/上线。

- P3 软件服务挑战首场景：FIRST_REAL_SERVICE_SCENARIO_LOCAL_VERIFIED，整体目标仍 IN_PROGRESS。第 10 次 `.artifacts/business-e2e/20261005154715-8e6f84` 浏览器 1/1、0 fail/error/skip，真实独立结构队列 FDD 与 flat-line 拒绝、TLS API/通用 worker/relay/读审计、实际上传/索力复测/独立审核/工单/案例/Neo4j 工作台/原件篡改拒绝和恢复/撤回清空已贯通。SQL 精确 17 表计数验证（1 completed Mission、1 completed order、2 tasks）；MinIO 7 原件 SHA 回读、2 analyses 的适配代码/数值版本及处理事件、66 条持久读审计、Neo4j 42 nodes / 55 relationships（1 复测测量与 1 闭环复核、撤回声明排除）核对。195 个源码/构建文件哈希运行期间不变，原 .env / index 未改、隔离服务已清理。第 1–9 次失败及各自 cleanup 证据保留；250 ms 审计接纳超时仍 503 无业务数据，严格有界恢复后要求真实终态，本次记录 1 次拒绝。实际图谱 GET 读取预算 15 s（后端证明 10 s）、水合前控件禁用及刷新期间旧结论清空修复，浏览器回归 2/2、前端 30 项、broker/隔离 4 项、构建/包体/类型/ESLint/mypy/Ruff 通过。收据 `p3-first-service-verification-receipt.json`。30-window 实际服务模态闭环、构件/测点/混合通道范围与服务故障恢复、结构镜像/多镜像发布仍待完成；合成信号/身份/release 和确定性推理不构成现场或正式发布资格，无提交/推送/上线。
- P3 实际服务模态场景：MODAL_REAL_SERVICE_SOFTWARE_LOCAL_VERIFIED（北京时间 2026-10-06），整体目标仍 IN_PROGRESS。第 2 次 .artifacts/business-e2e/20261005160439-030f0f 浏览器 1/1、0 fail/error/skip，真实 30-window 基线与 2 个独立分析窗（32 队列 FDD 全部 succeeded、attempts/event=1、适配/数值版本一致）通过。实际发布 24 train / 6 holdout 基线、漂移复核/独立审核/浏览器审批，先过早交接 422，再按未修改服务器墙钟等待完整 256 秒窗末；复测/独立健康审核/独立案例批准完成。精确 18 表 SQL（1 completed Mission/order、2 tasks、1 baseline）、34 MinIO 原件 SHA、实际审计和 Neo4j 基线验证/闭环投影核对。窗口 2026-10-05T16:09:55.688Z–16:14:11.688Z，维持损伤概率 null、未知不确定性、现场资格 unverified 与无作业授权。197 源码/构建哈希运行中不变；.env/index 未改、隔离服务已清理。第 1 次错误上传路由的失败/cleanup/trace 保留，网关门禁未扩大。类型/ESLint/Ruff/格式/严格 mypy 与 runner/broker 4/4 通过；收据 p3-modal-service-verification-receipt.json。首个索力场景收据保持历史快照；下一步授权粒度/服务故障及结构镜像/多镜像，旧正式发布与现场仍未验证。
- P3 结构镜像：LOCAL_IMAGES_AND_LINUX_FDD_VERIFIED（2026-10-06），整体 IN_PROGRESS。第三轮 images-20261005170745-ad9251 当前 API 与 exact API RepoDigest 派生结构镜像完成，实际 Linux/amd64 非 root UID/GID 10001、无网络/只读/tmpfs/全部 capability drop 数值探针 FDD 0.5 Hz、flat-line 拒绝、阻尼空值/不确定性未知/绝对索力 unavailable 通过。完整 131 个固定锁条目、Linux 适用的 130 包版本和 pip check 核对；pyOMA_2 1.4.3 / numpy 2.5.2 / scipy 1.18.1 与适配 SHA 一致，不包含 pytest，专用单进程单线程 structural-analysis 命令核对。全部构建源 SHA 运行中不变，.env/index 未改、自有 loopback registry/volume 清理通过。收据 p3-local-images-verification-receipt.json；两个失败构建/索引与哈希下载诊断保留。revision 明确 worktree-sha256 / local-only，未获取签名/CVE/独立多镜像或现场资格，没有提交/推送/上线。
- P3 实体范围与故障挑战：SCOPE_RECOVERY_REAL_SERVICE_SOFTWARE_LOCAL_VERIFIED，整体 IN_PROGRESS。第 6 次 20261005173840-ceafac 浏览器 1/1、0 fail/error/skip，实际构件/测点与混合原件 22 次越权拒绝、窄范围 SQL/API/UI/Neo4j 一致。暂停 MinIO 10.017 s / Neo4j 网关 15.033 s / Redis 审计 0.291 s 均 503 无业务数据，恢复后来源修订/声明身份不变；停止结构 worker 时 pending 与同键同 run 重放保持，重启后实际 FDD0.5Hz、attempts/event=1 与投影成功。9 表精确计数（2 components/3 sensors/3 records/2 runs/2 modal/1 Mission/1 claim+review/0 order）、3 原件 SHA 回读、81 持久读审计、Neo4j30/35核对。204 源码/构建哈希运行中不变，.env/index/cleanup=true，收据 p3-scope-recovery-service-verification-receipt.json。第1–5次失败/cleanup保留；v5 Windows Dramatiq CLI重启WinError6，v6本地测试用实际单进程单线程Worker API/生产actor，Linux镜像专用CLI不改。核心24/24、旧权限21/21、锁16/16、harness9/9、类型/ESLint/Ruff通过；新bootstrap上游无类型边界的严格类型检查待完成，多镜像治理待实现，不构成正式发布或现场验收。
- P3 双镜像发布软件：HYBRID_GOVERNANCE_LOCAL_VERIFIED，整体 IN_PROGRESS。exact API父层/UID/queue/完整锁/Linux FDD容器校验、双digest/bundle增量overlay、独立服务账号/配置/资源/网络和额外策略扩大访问拒绝已接通。CI保留完整11项API门禁，新增结构独立provenance/签名/CVE/SBOM/探针/双镜像清单和最后联合资格；受保护独立archive必须附同bundle结构报告，核对原件SHA/非跳过JUnit/时窗、fresh Cosign+SPDX内容身份。扩大102、完整治理165、新增43与安全delta35各自0fail/error/skip（重叠不累加）；8源码strictmypy、Ruff/格式、真实kubectl+策略CLI通过。CARE CI旧0030改读取当前0032常量，actual DB head比较保留，两轮失败留证。Bandit新assert改显式错误，受限pod /tmp精确说明，v2零finding；相关35项复测通过。第四轮images-20261005180427-230e80实际API/结构镜像与打包后Linux探针PASS，231源码构建期保持、两探针结果完全一致、.env/index/owned registry-volume cleanup=true；镜像是worktree未签名历史快照，之后仅deployment-policy安全helper修正有源差异，收据记录旧/新SHA，不伪称当前同镜像或正式资格。收据p3-hybrid-governance-verification-receipt.json。下一步每个AnalysisRun/result绑定声明部署与实际计算版本并复验，正式发布与现场仍UNVERIFIED，无提交/推送/上线。
- P2 结构图谱与声明保护：STRUCTURAL_GRAPH_LOCAL_VERIFIED，整体目标仍 IN_PROGRESS。增加构件/索束/测点、原始记录/分析/观察、基线、工程声明、初次及追加复测/独立健康复核的业务摘要与关系，不投影波形样本。声明独立标识为 reviewed_engineering_statement，保留修订/冻结 SHA/适用域/用途与 authorizesWork=false；待审/拒绝/撤回/过期/漂移均不可消费。图读取核对当前 SQL/来源权限、原件 SHA/MIME，并在对象 I/O 后以新身份映射重新读取当前声明与来源；共享原连接且不提交/回滚调用方事务。读取限时 10 秒，基础设施失败返回 503，不返回部分证明或沿用缓存；内部未验证读取不能消费声明。结构业务事件同事务生成图 Outbox，重放/回滚保护、现有顺序 fencing 与资源预算保留；重试耗尽也发布终态。
- P2 图谱验证：最新 graph-regression-v2.xml 49/49、legacy-policy-v2.xml 11/11、postgres-graph-v2.xml 4/4、graph-modal-closure-v1.xml 1/1、graph-browser-v1.xml 1/1、graph-frontend.xml 34/34，全部 0 fail/error/skip，重叠用例不累加。PostgreSQL 验证实际并发撤回/内容/测点变化与调用方事务保持；原件校验仍为内存实现，图存储仍为测试内存实现。模态用例实际 32 次 FDD，图中保留 30 窗基线/域/留出验证与复测关系。发现并修复旧 0007 迁移来源策略的分列/JSON 兼容问题，采用实际名称/类型/启用列补充缺项，保留并验证全部既有 JSON 约束；禁止以宽松默认策略绕过。初始失败日志/XML 保留且临时数据库凭据已脱敏。122 API/旧 95 签名、旧模型/外观契约、固定八节点与唯一迁移头 0032 保持；18 个源码严格 mypy、相关 Ruff/格式、前端类型/构建/包体/ESLint 与架构校验通过。收据为 p2-graph-verification-receipt.json；两个隔离 PostgreSQL 项目均已移除，浏览器进程已回收，无提交/推送/上线。实际 MinIO/Redis/Neo4j、同版本服务联合、结构镜像/多镜像发布安全和现场资格仍待验证。

- 用户授权：按照 `docs/design/hybrid-tower-operations-agent-technical-plan.md` 开发当前平台；用户确认先实现软件，试点资料后续提供。
- 状态：IN_PROGRESS。已读取全部 893 行技术方案、仓库规则、历史目标/审核与活动进度，核对主干代码及本地参考目录；本轮起点仅进度文件有未提交修改，原文件已封存至 `.artifacts/hybrid-tower-20261005/EXECUTION_PROGRESS.baseline.md`。
- P0 软件契约与参考身份：DONE_LOCAL_VERIFIED。`docs/design/hybrid-tower-software-contract.md` 明确已实现/待实现、质量/适用域/不确定性和现场边界；`backend/structural-reference-manifest.json` 冻结 11 个源码下载身份及所选文件 SHA-256。Git 元数据已删除，commit 仅引用此前收据；已安装 pyOMA_2 1.4.3 的 FDD 文件在统一换行后与本地参考一致。
- P1 首批后端：CORE_BACKEND_LOCAL_VERIFIED，整体目标仍 IN_PROGRESS。八个结构业务表、静态迁移 `0029_hybrid_tower_structural` 和 13 条增量 API 已接通权限/读审计/幂等/独立 Outbox 队列。实现原始波形与校准/同步/单位门禁、真实 pyOMA2 FDD、1P/3P 标识、直接 N/kN 测量及按测点/校准/来源分组的本页趋势、健康确认和环境 OLS 基线；保持未量化不确定性、无数据和失败状态，未实现或宣称 SSI/阻尼资格、频率法绝对索力或损伤概率。
- 计算与基线验证：`p1-final.xml` 55/55、0 fail/error/skip，包含真实 30 窗 FDD → 基线发布、UTC、谐波、过期/失配、恢复/fencing/重试耗尽、子进程超时/取消回收与数值回归。排队时保存适配代码 SHA-256 和固定数值库版本并参与去重；worker 版本失配保留 `StructuralAlgorithmVersionMismatch`，不提交观察。新增趋势及角色门禁另以 `prestress-final.xml`（5/5）和 `role-prestress.xml`（2/2）通过，重复用例不累加为唯一数量。
- 权限与兼容回归：`security-final.xml` 84/84、0 fail/error/skip，SAWarning 视为失败；修复实体权限在相关子查询内造成别名冗余笛卡尔积的问题，新增同资产不同构件的别名授权/拒绝验证。结构事件按独立 `structural` 域过滤，`structural-permissions-final.xml` 2/2；原有 95 条 API 签名保留。网关路径/HTTP 方法回归 24/24，TypeScript、修改前端文件 ESLint、12 个新增源码严格 mypy、对应 Ruff lint/格式、冻结依赖/唯一迁移头与架构校验通过。
- PostgreSQL 最新版本：`postgres-identity-final.xml` 4/4、0 fail/error/skip，覆盖空库/历史升级/ORM 对齐、组合外键跨资产拒绝、并发版本唯一性、降回 0028 后旧资产保留及重新升级。测试仅使用新建隔离项目，已停止并移除。最初版本失败 XML 和修正后的结果全部保留在 `.artifacts/hybrid-tower-20261005/`；2 次字段/错误类型失败属于本轮代码问题，未删测试或弱化断言。
- P2 原生段落证据后端：BACKEND_LOCAL_VERIFIED，整体 P2 仍 IN_PROGRESS。新增不可变 `KnowledgePassage`、静态迁移 `0030_knowledge_passages` 和三条权限/读审计保护的段落与源文件读取 API；TXT/Markdown 行号、PDF 实际页码、DOCX 段落/表格单元格、正文偏移和原文/段落哈希独立保存。逐段 embedding 接入现有受控批处理、pgvector 和业务图投影；历史正文保留且不虚构页码，旧 `#body` 链接兼容。修复知识实体授权大小写与全局实体过滤，并保护失去租约的 worker 成功和失败两条写入路径。Docling/OCR/bbox 未实现，扫描 PDF 明确拒绝无文本索引。
- P2 段落验证：最新 `passages-ui-contract.xml` 62/62、0 fail/error/skip，SAWarning 视为失败，覆盖新定位、SHA 漂移、跨租户/文档/实体读取、向量版本、坏文档、审计背压、fencing 和原有知识/图谱/外观契约；`postgres-passages-v2.xml` 5/5、0 fail/error/skip，包含原升级/ORM 对齐、真实 pgvector 段落权限检索、唯一约束、保留旧文档的降级/重新升级。隔离 PostgreSQL 测试项目已停止并移除；最初失败 XML/日志保留（旧链接兼容、测试 HTTP 状态和 nullable 索引时间契约已修正）。当前 111 条 API 中旧 95 条签名及 57 个旧业务模型源码哈希保持；TypeScript/ESLint、12 个相关源码严格 mypy、Ruff 与唯一迁移头通过。
- P2 原文界面：NATIVE_READER_FIXTURE_UI_LOCAL_VERIFIED。生产阅读抽屉通过真实段落 API 展示正文、原生位置、版本与哈希，获取校验后的短时源文件链接；未知页码保留空值。PDF 总页数由服务端解析覆盖客户端元数据；前端 37/37（含网关 26 项）和浏览器 `knowledge-browser.xml` 3/3、0 fail/error/skip，覆盖引用定位、打开原件、失败重试与 ordinal=0 分页。构建/包体/TypeScript/ESLint 通过，截图和 `p2-passages-verification-receipt.json` 已保存。浏览器使用明确的界面测试资料与传输 fixture，浏览器 → 实际 API/MinIO 联合链路仍 UNVERIFIED；没有将它计作现场或完整业务验收。
- P2 工程证据与结论后端：ENGINEERING_CLAIMS_CORE_BACKEND_LOCAL_VERIFIED。新增 `EngineeringClaim` / 独立审核历史、静态迁移 `0031_engineering_claims` 和三条增量 API；服务端从实际模态/分析、直接预应力、基线或知识原文生成 EvidenceCard，保存租户/风场/构件版本、窗口、原始哈希、方法/校准、单位、质量与不确定性。结论冻结支持/反证/缺失/适用域与期限，默认待审；作者不能自审，审核重新校验源字节，采用修订比较与数据库锁/原子条件，过期/内容或来源漂移不能用于推理。缺失或不可用数据只可供明确的复测建议审核，保留缺失项且不授权作业。
- P2 结论验证：最新 `claims-verified-v2.xml` 43/43、0 fail/error/skip（含知识/图谱/权限与旧外观契约回归），`postgres-claims-v2.xml` 6/6、0 fail/error/skip（实际 PostgreSQL 迁移/ORM/pgvector、两名并发审核人只落审一次、跨资产外键、审核修订唯一性、降级保留原文和 Mission）；后者源字节验证器为内存实现，不作为实际 MinIO 联合验收。当前 114 条 API 中旧 95 条签名和旧 57 模型哈希保留，模型外观导出的业务表共 68（不代表整个数据库表总数）；前端 38/38、构建/包体/类型/网关 ESLint、四个新增源码严格 mypy、对应 Ruff/格式/唯一迁移头通过。失败报告保留（测试任务未初始化、错误测试配置键、通道失败标签和直接制品字段契约已修正），未跳过或弱化断言。收据为 `p2-claims-verification-receipt.json`，两个隔离 PostgreSQL 项目均已停止并移除。
- P2 结构复测闭环后端：STRUCTURAL_WORKFLOW_CORE_BACKEND_LOCAL_VERIFIED，整体 P2 仍 IN_PROGRESS。静态迁移 `0032_structural_workflow` 新增四个侧表和八条 API；以实际模态/直接索力、可选已确认基线或责任人审核的规程范围冻结结构 Mission，继续复用固定八节点与受控模型/审批/资源门禁。结构来源不制造 SCADA 或默认健康分；未量化概率、费用/能量保持空值。确切工程结论必须独立审核并重新核验原始字节才可审批；失败审核不能被人工批准静默覆盖。陆上复测后保留待健康复核，独立责任人核对实际新增测量、作业后窗口、方法/校准/质量/适用域；异常结果保持未闭环，后续实测通过不可变侧表追加，原现场证据与复核历史保留。
- P2 健康复核与案例：实际复核关单同步更新工单、Mission 和告警，保留原风机健康分/状态及无恢复运行权限。新案例默认待审，独立案例审核前不进入 SQL 检索或图投影。目录 2026.10.1 共 18 工具（旧 17 保留），新增只读结构上下文；目录升级保留操作员停用和自定义治理发布。当前 122 API 的旧 95 签名、57 旧 ORM 模型源码与两个旧模板 SHA 保持；模型外观导出 72 个业务表，不代表全数据库；70 schema 导出项中 63 个模型，五个有依据的契约调整、其余 58 个 JSON schema 哈希冻结。
- P2 当前验证：`structural-workflow-regression-v12.xml` 39/ 39、`structural-legacy-regression-v5.xml` 30/30、`postgres-workflow-v3.xml` 7/7，全为 0 fail/error/skip；用例重叠不累加唯一数量。覆盖新来源/权限/冻结范围/撤权重放、实际复测及异常追加、审核责任人与案例门禁；隔离 PostgreSQL 覆盖迁移/ORM/pgvector、并发健康与案例审核只落审一次、跨资产外键、降级保留原工单/证据后重新升级。PostgreSQL 的源字节验证器为内存实现；所有该阶段隔离测试项目已停止并移除，原开发栈与候选保留。失败 XML/日志保留，已修复结论适用域类型、候选数量、不可变证据唯一约束处理和过时测试契约，没有 skip 或弱化断言。
- P2 结构审核界面：STRUCTURAL_REVIEW_FIXTURE_UI_LOCAL_VERIFIED。`/structural` 连接资产/拓扑/实际观测、冻结 Mission、逐条 EvidenceCards/原文定位、工程结论审核、独立健康复核和案例审核 API；生产 Mission 详情也接入。工单新增“待健康复核”，未知金额/置信度保留“未评估/未量化”。前端 `frontend-workflow-final.xml` 32/32，Chromium `structural-browser-v4.xml` 3/3，均 0 fail/error/skip；后者为明确的 UI 资料与传输 fixture，含错误重试、修订变化和窄屏布局。构建/包体/TypeScript/修改前端 ESLint/Prettier、八个相关源码严格 mypy、76 个修改 Python 的 Ruff lint/格式、唯一迁移头与架构校验通过；图片已检查。收据 `p2-workflow-verification-receipt.json` 保存哈希与验收边界。
- P2 追加复测操作：STRUCTURAL_FOLLOWUP_FIXTURE_UI_LOCAL_VERIFIED。专用表单读取实际已登记观测，按最新异常复核提交；短时 presign → 原文件 PUT → SHA-256 与 Mission 修订绑定的幂等提交，展示不可变追加历史。上传失败不执行交付，响应丢失/截断/成功响应字段不完整时保留原制品、观测、修订和幂等键，冻结切换机组/任务与健康复核直到核验；授权过期可更新尚未使用的上传授权。GET 工单响应增量返回 handoff 历史，跨资产读取仍拒绝；保留首次任务证据唯一约束。
- P2 模态完整软件闭环：MODAL_RETEST_SYNTHETIC_SOFTWARE_LOCAL_VERIFIED。实际数值进程计算 30 个独立健康窗与异常/复测两个窗口，共 32 个 FDD 记录；确认环境基线、原始异常复核、固定八节点、结论独立审核、受控审批、新窗口交付、独立健康复核、待审案例独立批准全部接通。显式测试时钟只推进采集窗口完成时间，未结束窗口仍被 422 拒绝；方法/校准/MAC/适用域门禁不修改。基线内容与风机原健康分/状态保持，损伤概率缺失且无恢复运行许可。合成信号及内存制品验证器不代表现场或实际 MinIO 验收。
- 本阶段证据：`retest-workflow-api-v2.xml` 9/9、`modal-closure-v1.xml` 1/1、`retest-compatibility.xml` 12/12、`retest-frontend-final.xml` 39/39、`structural-retest-browser-v4.xml` 4/4，全部 0 fail/error/skip，重叠不累加。最新构建/包体/TypeScript/修改前端 ESLint/Prettier、相关三个 Python Ruff lint/格式、增量 API 严格 mypy、唯一迁移头/架构校验通过。最初测试 SHA 期望错误改为独立 Node crypto 字节摘要校验；浏览器 CSP 失败通过既有显式上传来源白名单配置修正，测试未关闭 CSP；测试变量命名遮蔽 document 的类型错误已修正。失败 XML/trace 保留，窄屏图片检查通过。收据 `p2-retest-verification-receipt.json` 保存范围、报告与源码身份。
- P2 结构采集操作界面：STRUCTURAL_ACQUISITION_FIXTURE_UI_LOCAL_VERIFIED。生产工作台接通构件/索束/测点校准版本建档、原始波形及直接索力登记、独立后台分析和健康基线发布。原文件短时 presign → PUT → SHA-256 绑定登记，来源分类明确；微秒时间和原字节保留，可选环境值缺失不填零，已提供的真实零保留。分析展示真实排队/运行/失败、质量原因与模态 ID；基线要求 30–256 个独立引用、健康确认责任和所选环境特征，服务端既有 MAC/适用域/校准/留出验证门禁保持。
- P2 采集重放与分页：未知命令结果锁定原输入和资产范围，以同幂等键核验；不同输入不能生成新命令绕过未核验结果。机组/任务、三类拓扑、分析与索力各自提供首页/上页/下页；选择保留同机组已读取的实际 ID，换机组清空关联选择与采集草稿。角色按建档负责人/采集人员/工程复核人限制入口，后台权限继续作为权威。桌面两列表单及 390px 窄屏图片已检查。
- 采集阶段证据：`acquisition-frontend-final.xml` 48/48、`acquisition-browser-v3.xml` 10/10，0 fail/error/skip，重叠不累加。构建/包体/TypeScript/修改前端 ESLint/Prettier、架构/唯一迁移头及 diff 检查通过；没有新增 API/schema/migration 或修改算法门禁。初次 BigInt 字面量与编译目标冲突已改为标准构造；浏览器原生 option 的禁用断言改为直接检查 disabled 属性，首次格式失败已修正，失败报告保留。新收据 `p2-acquisition-verification-receipt.json` 保存当次源码身份；旧阶段收据为历史快照，不冒充当前哈希。
- P2 其余结构软件与 P3：IN_PROGRESS。结构图投影已本地验证；实际 Redis/MinIO/Neo4j 队列联合与同版本浏览器验收进行中。独立结构镜像冻结锁/构建文件及六进程管理已添加，实际镜像构建与多镜像发布治理待验证；后续交接为 `.artifacts/hybrid-tower-20261005/next-structural-software.md`。没有启动历史已停止栈，没有提交/推送/上线。
- 真实 SHM、混塔结构/索束参数、校准、健康基线、授权规程与现场负责人：后续提供，现场与工程资格 UNVERIFIED。研究仿真、自动损伤定位及跨风场泛化不计入第一版已实现能力。
- 旧七项改进目标全文封存至 `history/execution/EXECUTION_GOAL-improvements-20260927.md`；其 BLOCKED、正式/现场 UNVERIFIED、Final Audit 0/2 与暂不上线边界继续保留。

## 参考项目 Git 元数据删除：2026-10-05

- 用户范围：删除 `C:\coding\reference` 下的 `.git` 文件夹。
- 当前状态：DONE_GIT_METADATA_REMOVED。已删除 24 个 `.git` 目录，复查剩余 0 个；删除前核实目标绝对路径均位于授权目录内，未发现重解析点或该目录的活动 Git 进程。
- 保留验证：其余 59,858 个文件的路径、大小和修改时间均与删除前一致，源码目录无缺失；此前下载的参考项目现为普通源码目录。前后清单、删除目标及完成收据保存在 `.artifacts/reference-git-cleanup-20261005/`。

## 参考开源项目下载：2026-10-05

- 用户范围：列出混塔技术方案中提到的全部仓库和逐行 clone 命令，检查 `C:\coding\reference`，仅下载缺少项目的远端默认分支。
- 当前状态：DONE_REFERENCE_REPOSITORIES_VERIFIED。目标目录已存在，原有 7 个目录与 1 个 ZIP 保留；初次检查时方案中的 11 个仓库均缺少，现已全部补齐并验证。已逐一通过 `git ls-remote --symref <url> HEAD` 核实默认分支，9 个为 main，Kratos/OpenSees 为 master。
- 下载策略：`--depth 1 --single-branch --no-tags --branch <默认分支>`；只下载当前默认分支的浅历史，不初始化子模块、不执行项目安装或代码。
- 已完成并验证 11/11：EnergyFaultDetector、LangGraph、OpenFAST、LightRAG、GraphRAG、Ragas、OpenTelemetry Python、Docling、pyOMA2（main）和 Kratos、OpenSees（master）。本次新建 9 个浅克隆；检测到其他进程已开始下载 Docling/pyOMA2，待其结束后只读复用验证，保留两者默认分支完整历史，没有覆盖目录或历史。Docling 的重复 clone 被 Git 拒绝，随后通过既有目录验证解决，未删除或重建该目录。
- 验证：11 个 origin、默认分支、单分支 fetch 配置、无额外分支/标签、工作树零改动和 Git 对象连通性检查通过；9 个本次浅克隆均只含 1 个提交。来源仓库与 11 行命令一一对应；技术方案 SHA-256 未变，既有进度正文和原目录项目保留。逐项收据位于 `.artifacts/reference-clone-20261005/`，本项仅下载源代码。
- 命令、默认分支及目录初始清单保存在 `.artifacts/reference-clone-20261005/`；完成后核验 origin、当前分支、远端引用、shallow 状态与工作树完整性。

## 混塔运维智能体技术方案：2026-10-05

- 用户范围：了解当前平台现状，搜索 GitHub 项目和论文，借鉴写作智能体参考文档的方案结构，保存独立 Markdown 技术方案；不实施组件集成或恢复历史改进目标。
- 当前状态：DONE_DOCUMENT_VERIFIED（方案文档完成并验证，不表示建设实施或项目验收完成）。已核查当前源码、任务/审核/进度文件，并只读检查现有候选；9 容器运行，其中 TLS 代理因证书过期 unhealthy，底层 API health 200。开发栈 3180/8180 未监听；数据库为 1 篇已索引文档/201 字符、3 案例、6 Mission（3 completed）、3 工单（3 completed）。
- 输出：`docs/design/hybrid-tower-operations-agent-technical-plan.md`，包含 18 个主体章节、10 组核心 GitHub 项目选型及 12 篇论文依据；区分已有实现、新组件候选、研究对照、拟议数据/API、MVP、现场资源和验收门槛。现有 `/docs/` 本地保存策略保持。
- 文档验证：Prettier、33 处本地链接、UTF-8/20 组围栏及原有进度正文保留检查通过，27 个不同外部来源 URL 已列入文档；未进行全部链接的 HTTP 复测，未重跑历史软件或现场验收。收据为 `.artifacts/technical-plan-20261005/document-validation.json`。
- 核查快照与源码哈希保存在 `.artifacts/technical-plan-20261005/`；原有未提交进度内容已逐字节封存，不改写历史验收结果。本项不调用付费模型、不产生业务写入、不修复/启动服务、不提交或推送；七项改进 BLOCKED、正式验收 UNVERIFIED 和暂不上线边界保持。

## 停止本次本地开发栈：2026-10-04

- 用户授权：停止刚部署的本地服务。当前状态：`STOPPED`；`scripts/Stop-Local.ps1` 退出 0。
- 已按仓库路径、PID、创建时间和命令行核验并停止 frontend、API、Dramatiq、outbox relay、read-audit 及其子进程；五个原进程均已退出，管理状态清空。隔离项目 `openvigil-dev-e3beaa2d44` 的依赖容器均停止，3180、8180、25432、26379、29000、29001、27474、27687 八个端口已释放。
- 四个原开发数据卷及容器、凭据保留。既有候选九服务继续运行；本次停止范围为本轮启动的开发栈。验证报告和停止输出位于 `.artifacts/local-stack/stopped-20261004.json`、`stop-20261004.log`。

## 本地开发栈部署：2026-10-04

- 用户授权：部署当前项目到本地。部署完成时状态：`LOCAL_SERVICES_VALIDATED`；随后已按用户指令停止，当前状态见上方停止记录。
- 使用 `scripts/Start-Local.ps1` 重新构建当前工作树并启动保存的隔离项目 `openvigil-dev-e3beaa2d44`；启动及 `scripts/Status-Local.ps1` 均退出 0。工作台为 `http://127.0.0.1:3180/`，登录页为 `/login`，独立 Python API 文档为 `http://127.0.0.1:8180/docs`。
- 五个应用进程（frontend、API、Dramatiq、outbox relay、read-audit）归属核验通过，PostgreSQL、Redis、MinIO、Neo4j 四个依赖健康。当前迁移头、API 鉴权及未鉴权 401、五个 MinIO 桶、Neo4j 连接和新请求的读审计落库验证通过；登录页、API health 和 API 文档 HTTP 200。浏览器已从演示入口进入运营指挥中心，并保留工作台标签页。
- 本隔离栈前端为 `demo`，运行时明确返回 `productionReady=false`、`BACKEND_NOT_CONFIGURED`；独立 Python 为 `development / deterministic / static_tokens`。本次证明本地开发服务可用，不代表生产网关、真实模型或正式发布验收。
- 原四个开发数据卷、根 `.env` 和已有工作树改动保留，既有候选九服务继续运行。部署报告、状态输出和工作台截图位于忽略目录 `.artifacts/local-stack/` 的 `deployment-20261004.json`、`status-20261004.log`、`dashboard-20261004.jpg`；项目改进的 BLOCKED 和正式发布边界继续沿用下方记录。

## 仓库清理：2026-10-04

- 用户授权：按 `docs/reports/repository-clutter-audit-2026-10-04.md` 执行清理和归档。当前状态：DONE_LOCAL_VALIDATED（本地清理完成），操作明细及边界见本地 `docs/reports/repository-cleanup-result-2026-10-04.md`。
- 已完成缓存清理：26 个白名单路径、805,086,215 字节；PPT 工具目录的仓外 junction 仅移除链接，共享运行时保留。此前目录扫描计入了链接目标及重复遍历，实际按不遍历 reparse point 的清单计量。
- 已完成重复数据库处理：三份 Trivy 数据库 SHA-256 相同，保留三个原路径并共享一份 NTFS 硬链接数据，去除 2,915,106,816 字节重复占用；元数据、工具、镜像及扫描报告保持。
- 已完成素材归档：13 组路径、157 个文件已搬迁并逐文件核对大小及 SHA-256；旧登录图、架构图和 PPT 制作/参考资料在本地 `docs/history/repository-cleanup-2026-10-04/`，旧重构任务在 `history/refactor/REFACTOR_PROMPT.md`。
- 进度历史：[阅读版](history/execution/EXECUTION_PROGRESS-through-2026-10-03.md) 保留完整记录，仅将旧 Markdown 尾随双空格改为等价换行；[原始 ZIP](history/execution/EXECUTION_PROGRESS-through-2026-10-03.original.zip) 内的原文件保留 532,215 字节与原 SHA-256。根文件保留当前状态、近期独立完成记录和归档索引。
- 保留与验证：17,704 个受保护文件的大小及 SHA-256 均保持；当前候选九服务及六项 health、全部原容器身份/挂载/端口、Git 实际索引和 CARE 子模块未变。主依赖环境、环境配置、验收证据与 Docker 卷保留；旧构建 393 文件已封存，新构建产物保留供本地启动使用。
- 回归结果：前端定向测试 10/10、后端边界/CARE 供应链测试 8/8、Chromium 登录页测试 5/5，失败和跳过均为 0；生产构建、包体预算、TypeScript、架构及制品门禁通过。相关文档的本地链接及格式、归档 157 文件和原始 ZIP 复核通过。浏览器测试使用测试身份，不代表真实外部提供商或上线验收。
- 本项不改变七项改进 BLOCKED、整体未完成或暂不上线状态，不调用付费模型、不清理容器或卷、不提交或推送。

## README 韩语与意大利语版本：2026-10-03

- 用户授权：新增完整韩语、意大利语 README，沿用现有语言文件结构，并将全部八种语言的导航与相关校验同步更新。
- 当前状态：DONE（文档本地验证）。新增 `README-KO.md`、`README-IT.md` 完整译文，包含翻译后的图示与说明；保留原文的 29 个章节、16 个命令/配置代码块、技术标识符和外部来源 URL。原有六份 README 仅更新语言导航，全部八种语言均可互相切换。
- 防漂移：迁移声明校验及既有发布说明参数化测试已覆盖八份 README，保留测试数量来源、跳过不算发布通过、指定环境跳过即失败的说明。
- 已验证：八份 README 的 Prettier 检查、184 处本地链接/图片/章节锚点、技术内容一致性、唯一迁移头 `0028_read_audit_pipeline`、发布流程测试 46/46（失败/错误/跳过均为 0）、修改 Python 文件的 Ruff lint/格式及 `git diff --check` 均通过。测试报告位于忽略目录 `.artifacts/readme-add-ko-it-20261003.xml`。未运行应用构建、服务启动或现场/生产验收。
- 本项仅涉及文档及一致性校验，既有项目改进和生产/现场验收状态继续沿用原记录。

## README 多语言版本：2026-10-03

- 用户授权：为当前项目增加德语、西班牙语、法语、日语 README，沿用根目录独立语言文件并在六个版本之间提供导航。
- 当前状态：DONE（文档本地验证）。新增 `README-DE.md`、`README-ES.md`、`README-FR.md`、`README-JA.md` 完整译文；中英文原正文保持，六个版本顶部均可切换语言。四份译文保留原文的 29 个章节、16 个命令/配置代码块、技术标识符和外部来源 URL，图示及说明文字已翻译。
- 防漂移：`backend/scripts/verify_migration_head.py` 和既有 `backend/tests/test_release_pipeline.py` 参数化测试覆盖全部六份 README，保留测试数量、跳过不算发布通过、指定环境跳过即失败的说明。
- 已验证：六份 README 的 Prettier 检查、126 处本地链接/图片/章节锚点、技术内容一致性、当前唯一迁移头 `0028_read_audit_pipeline`、发布流程测试 44/44、修改 Python 文件的 Ruff lint/格式及 `git diff --check` 均通过。未运行应用构建、服务启动或现场/生产验收；本项仅修改文档与相关校验范围。
- 验收范围仅为文档及其一致性校验；既有项目改进、生产发布门禁及现场验收状态沿用下方原记录。

## 文档仅保留本地：2026-09-29

- 用户授权：从 GitHub 当前 `main` 版本撤下 `docs/`，保留本地目录与全部原文件；本项不重写历史提交。
- 已实施：取消 12 个文档文件的 Git 跟踪；整目录忽略且无放行规则。制品策略迁至 `scripts/repository-artifact-policy.json`，保留既有大小、缓存路径与来源门禁，增加禁止跟踪 `docs/`；格式命令不依赖本地文档目录。
- 引用处理：根目录中的 33 个本地文档链接改为明确标注的本地资料路径，保留原始报告内容、结论和未完成状态。
- 本地实现与验证：DONE。65 个本地文件的路径、字节数及 SHA-256 与操作前完全一致；不含 `docs/` 的干净导出通过 4 项链接/架构测试、架构检查、制品门禁及完整格式检查。隔离索引负向验证确认 CI 拒绝强制跟踪 `docs/`，未改变实际索引。
- Git 交付边界：本项使用独立提交正常推送 `main`，不重写历史；远端交付结果以推送后 Git 引用核对为准。

## 当前活动运行：2026-09-27 项目改进

- 2026-10-01 当前终态：目标已由工具正式更新为BLOCKED，整体未完成/Final Audit0/2，原七项不缩减。A1/A2及当前A3连续三回合no progress，同一阻塞条件未变：可支持的补丁镜像组件及当前同身份正式联合/真实现场证据缺失；本次blocked审核已验证三次分类/计数/条件和全部七项。实际rc16最终CLI再次退出1、清单/摘要/qualification缺失；rc14正式配置/活动部署0保持，本机九服务与CA验证API health/登录页200。285后端/229前端/393冻结产物、原制品与四卷/角色/八表/main/index/.env保持；官方稳定acl仍vulnerable，原候选0Critical/47High/8CVE及backports20候选零保留，本轮未重扫/查询索引或改代码/装包。前轮相关进程清单为空，本轮25499终态退出0，无待完成核查；没有新增测试、模型、业务写入、激活或上线，累计119/保守0.9274252元保持。缺口需要可用修复版本或正式/现场资源发生变化，重复确认不能代替证据；既有自动确认授权保留。主证据remaining-acceptance-audit-20261001-a3/{remaining-gate-audit-3,blocked-audit-ready,goal-status-update}.json；报告docs/reports/remaining-acceptance-audit-2026-10-01-a3.md。较早阶段见历史归档，不代表当前状态。

详细实施、失败和复核记录见上方完整历史归档；当前清理结果见本地 `docs/reports/repository-cleanup-result-2026-10-04.md`。


## 开源调研与源码收集（2026-11-24）

- 文档本地已验证。调研清单和实施方案保存在 docs/open-source-research-and-implementation-2026-11-24.md，含 29 项参考、告警聚合、弱网工单与 AI 诊断评测的代码落点和验收标准，已检查本地引用和 Markdown 格式。
- 源码收集从 GitHub 默认分支解析提交，按 Git 检出或官方源码归档核验，保留参考目录中已有的同名文件夹。交付范围为文档与参考源码，业务实现和真实验收沿用各自状态。
- 源码与文档交付已核验。29/29 个正式源码目录中有 7 个 Git 检出、17 个 GitHub 归档快照、5 个 Git 树复验快照。独立核对 127,220 个 Git 跟踪条目或源码文件，调研索引和本地链接分别通过 29/29 与 46/46 检查，Markdown 格式通过。四个原有同名目录保留。自动执行策略拒绝清理部分下载暂存，和正式目录区分记录。


## 开源方案实施（2026-11-24）

状态为 **LOCAL_VERIFIED / EXTERNAL_PENDING**。当前目标来自本地方案 `docs/open-source-research-and-implementation-2026-11-24.md`，起点 `fed779f`。告警聚合、现场弱网取证、AI 诊断评测已取得本地合同及真实依赖证据。现场试点、真实模型和专家对照、同身份远端发布仍待独立验收。原有项目改进记录保留。

- 工单回执权限完成第一轮本地验证。同主体撤销机组授权时，在旧代码上同键预签和完成回执均实测返回 200。加入工单/任务授权前置后，两端点均为 404。授权恢复后可同键读取原成功回执，异键已完成响应无本次证据，审计计数仅随授权回放增加。锁定环境中工单、授权、数据库事务与制品定向 24 项全过，结果在 `.artifacts/open-source-implementation-20261124/backend-field.xml`。
- 弱网浏览器夹具定向 2/2，通过离线保存原件、失去响应后的同键同正文恢复、账号切换隔离及同设备跨标签协调。生产网关主体绑定及缺登录拒绝的定向 Node 测试 1/1。真实 PostgreSQL、MinIO 和浏览器联合场景仍需运行。
- 告警聚合已通过初轮 SQLite 定向 4 项及既有摄取和告警命令 8 项。范围包括影子模式、成员去重、升级、迟到、规则冻结及收尾。仍需完成聚合界面、跨场站/事件流和真实 PostgreSQL 验收。
- AI 五例软件矩阵已走实际 SQLite/Outbox/LangGraph，模型传输为本地夹具，2 个拒答、3 个人工审核，审批和工单写入均为零。历史判定仍为 1/2。专家、供应商、有限预算和现场资格各自留证。
- 当前编译的客户端包体超出现有门禁 10,128 字节，保留原始失败。集成构建需在原预算下通过。历史仓内隔离虚拟环境重新核对 `uv.lock` 共 170 个包一致，本轮未改其中的依赖。
- 真实 PostgreSQL 定向变更证据在 `.artifacts/alarm-migration-pg-20261124/`。4 项迁移合同通过，实际从空库升级到 0034、检查部分唯一索引和 ORM 对齐通过。并发版告警摄取首轮复现主告警外键写入顺序错误，采用同事务显式 flush 顺序后 2/2，已接入 PostgreSQL 合同 CI，原失败保留。
- 第二次联合运行浏览器 1/1、持久化一组告警三条原始记录、5 条有效任务回执和 5 个真实 MinIO 哈希均已核对，2 条有效回执有同键回放，另有一条异键已完成响应。运行中两个受控文件发生实际变化，身份门禁拒绝整轮通过。收据为 `.artifacts/business-e2e/20261124143111-0142d6/report.json`，以冻结源码进行新一轮。
- 用现有 TanStack v9 的按需功能代替共享表格的全功能兼容实现。集成包体 2,723,871 字节，通过原上限及 PDF 独立限额。局部样式改用组件 CSS 模块，保持全局样式与 HEAD 一致。经 Git 对照确认旧黄金摘要来自 11fa552，fed779f 的窄屏顶栏更改已进入 HEAD，校验更新为实际已存在规则流，严格摘要断言保留。定向 Chromium 在 CSS 模块调整前 3/3，冻结版本继续复验。
- 聚合边界复验 7/7，包括数据库中 UTC 与等价 +08:00 时间窗口；真实 PostgreSQL 并发 2/2 包含升级与人工建单、关闭与新摄取。第三轮联合试验实际返回 `503 READ_AUDIT_UNAVAILABLE`，迹线记录 Redis 审计入队超时。聚合读取等待一秒后仅针对审计暂态重试一次。Chromium 独立用例 3/3，验证真实界面恢复、二次拒绝和一次 404，后端审计拒绝策略保持。原联合失败在 `.artifacts/business-e2e/20261124143640-0558af/`。
- 补齐弱网提交 HTTP 合同回归。成功 PUT 后，完成 422 保留原对象及冻结命令，原键核验时不重复上传；预签阶段确定失败仍允许编辑。节点命令专项 14/14。稳定构建上的全量 Node 再核对原覆盖率门禁，行 90.45%、分支 52.43%、函数 33.47%。完整浏览器夹具初轮使用非默认端口，既有硬编码路径失败；改用配置的 4179 端口重新运行并保留两轮记录。
- 主联合运行器、制品及迁移相关合同 73/73。最新稳定客户端构建体积 2,724,591 字节，三个 PDF 相关独立门禁通过。代码仍在联合验收，专家标签与供应商费用、OEM 规则、受管实机和同版本远端发布证据仍需独立提供。
- 同一份 WT-023 冻结输入完成关闭、影子、启用三模式对照。原始记录均为 3，Mission 与分析派发分别为 3、3、1，重放时账本变化均为零。影子记录和启用组各保留独立口径，合成样本无现场统计资格。对照在 `.artifacts/alarm-wt023-paired-baseline/paired-evidence.json`。
- 实际 PostgreSQL 探针首轮在 5 个新库精确复现 Alembic `0007` 自带来源使严格导入拒绝。修复限定在评测拥有的新建库，只有完全匹配且无摄取数据依赖的预置来源可移除。重跑 5/5，实际迁移和 pgvector，2 个拒答、3 个待人工审核、审批和工单均为零；仍使用确定性的本地模型传输，五个案例库均清理。报告在 `.artifacts/provider-free-workflow-pg-20261124/run-fixed/score.json`。
- 默认端口的 Chromium 全量夹具 109/109，零失败和跳过。最后构建复验聚合、表格及弱网 8/8，包含不完整草稿、容量拒绝和结论字数上限。最终 Node 326/326，原门槛下行 89.37%、分支 52.47%、函数 33.47%。最后构建应用 2,724,682 字节，通过应用及 PDF 各项包体门槛。
- 冻结版真实依赖联合验收 1/1 通过，绑定 260 个后端源文件及 450 个构建文件。真实 Chromium、Worker、FastAPI、PostgreSQL、Redis、MinIO、Neo4j 和异步工作器贯通。核对一组告警三条原始记录、一个主 Mission、5 条有效完成回执和 5 个业务完成事件，包含 2 次有效同键回放和 1 条异键竞争响应，5 个 MinIO 原件摘要一致。测试容器和卷清理后均为零。运行证据为 `.artifacts/business-e2e/20261124145747-59d285/report.json`。独立后端回归 165/165，全量覆盖率长运行保留在单独收据，线上发布与现场门槛继续单独取证。
- 最终客户端构建完整 Chromium 110/110，零失败和跳过。独立 AI 相关后端回归 135/135，评测数据库贴近最终源码的聚焦测试 36/36（含真实 PostgreSQL），覆盖改动可执行行 11/12。告警查询 10/10，默认跟踪器记录 59%，启用 SQLAlchemy greenlet 并发跟踪时为 57/64。覆盖率运行参数和数据各自保留，未更改项目门槛。
- 首轮全量后端使用了锁定解释器的绝对路径，但启动环境的 `PATH` 缺少对应命令目录。CARE 的三个命令闭包用例在同一解释器上复现原环境 1/3，在进程内加入锁定环境 `Scripts` 目录后 3/3。两个失败及复验分别保存于 `.artifacts/open-source-implementation-20261124/care-cli-unactivated.xml` 和 `care-cli-activated.xml`。全量运行的原始结果独立保留。
- 最终后端定向覆盖率 187/187，覆盖改动的 450/522 条可执行行。全量运行同时发现一个 Mission 旧桩按查询序号绑定响应，在先解析目标告警的授权流程中走错分支。保留失败复现，修改测试按实际查询实体返回结果，原有未找到和重复 Mission 错误断言保留。邻近 API 与告警回归 15/15，生产源和联合验收指纹不受此测试改动影响。
- ORM 导出清单纳入聚合及成员两个实际模型，现有模型摘要校验仍通过，模型边界、告警与发布门禁复验 76/76。负载后置检查中一项全量失败在覆盖率开启的独立文件复跑 30/30，等待原全量收据核对具体失败机制。
- 现场证据路由的两个可选版本请求模型移至独立 schema 所属模块，原共享导出、原 JSON Schema 摘要及兼容校验保持。最终源码实际依赖联合验收通过，绑定 261 个后端文件和 450 个构建文件，五个 MinIO 原件、业务计数和清理再次核对。最终收据 `.artifacts/business-e2e/20261124160557-7a20ed/report.json`。共享 schema、字段 API、事务、制品和诊断上下文联合复验 61/61。
- 后端全量原始轮次 2,149 项，2,101 通过、6 失败、42 个外部用例跳过。六项原始失败按用例身份分别通过定向复验。负载后置检查原超时，独立开启覆盖率复验 30/30。全量原始行覆盖率 78.11%。根据源码摘要将五个后续变动模块的同源码定向观测与全量报告其余模块合并校验，行覆盖率 78.28%、改动可执行行 87.60%，关键模块门槛通过。保留原始以及分开复验的证据。本机未取得单轮全量通过收据。证据在 `.artifacts/open-source-implementation-20261124/` 的 `backend-full.xml`、`backend-full-case-reconciliation.json` 和 `backend-coverage-reconciled.json`。
