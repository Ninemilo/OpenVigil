# 完整工作流评测

入口：`python -m windops_backend.operations.workflow_eval`。它执行生产的源数据导入、任务创建、outbox 领取、SQL 工具、LangGraph、诊断、方案和五维审核，最后停在人工审批之前。它不创建审批或工单，不改变生产置信度门槛。原 `reasoning_eval` 的单提示词评测继续保留，但不能替代本入口。

## 输入与标签

- [输入样例](tests/fixtures/workflow-eval/inputs.json)只包含拓扑、接收记录、测量、告警、知识正文、资源、天气、任务请求及调用者范围。两个样例均明确为合成数据，不代表现场或专家结论。
- [标签样例](tests/fixtures/workflow-eval/labels.json)与输入分文件保存。标签同时绑定输入文件原始字节 SHA-256 和每个案例的规范化 SHA-256；改变输入后必须重新审核标签，不能自动更新哈希来掩盖变化。
- `run` 不接收或读取标签。`score` 是执行完成后的另一条命令，加载标签并要求完整案例集合。失效、未执行和错误案例不能从分母中删除。
- 专家案例须提供脱敏声明、原始资料相对路径、大小与摘要，以及标注人的身份、时间、审核资料摘要。导入器实际核对原始文件；标签中的专家声明本身不授予专家资格。专家资质、语义上的引用支撑关系和现场适用性仍须独立核验。
- 知识正文不预置向量；生产工具实际生成段落、索引并检索。示例正文采用历史文本导入路径，`source_verification=unverified`，不冒充已验证 PDF 原件。输入中的任意正文仍是不可信参考资料。
- 历史 `as_of` 保持原样，报告另记运行时间。七个审批前节点读取提供的事实快照。软件回放以案例 `as_of` 判断快照中的天气窗，现行审批仍核对实际作业时段和授权。
- 推荐方案引用天气窗时，独立评分核对冻结输入中的场站、适用状态、结束时刻及调用方的资产和实体授权。缺失、不可见或不适用的天气窗会使该案例无法进入专家主张清单。缺少天气证据的案例仍可由标签要求保留核验条件。

## 本地软件验证

从 `backend` 目录，在项目已冻结的验证环境中执行。以下目录必须尚不存在：

```powershell
$env:PYTHONPATH = 'src'
python -m windops_backend.operations.workflow_eval run `
  --inputs tests/fixtures/workflow-eval/inputs.json `
  --artifact-root tests/fixtures/workflow-eval `
  --mode software `
  --output ../.artifacts/workflow-eval-software

python -m windops_backend.operations.workflow_eval score `
  --inputs ../.artifacts/workflow-eval-software/inputs.json `
  --labels tests/fixtures/workflow-eval/labels.json `
  --run ../.artifacts/workflow-eval-software/run.json `
  --output ../.artifacts/workflow-eval-software/score.json
```

软件模式使用真实 SQLite、SQL 工具和生产编排，推理与 embedding 使用项目已有的确定性实现。流程可能全部跑到人工审核，但标签评分仍失败，例如确定性实现对应该拒答的合成案例给出诊断。**执行成功与质量评分通过是两个不同结果**；本工具保留两者，不能用确定性流程成功宣称真实模型精度。

### 五场景离线回归

[矩阵输入](tests/fixtures/workflow-eval/matrix-inputs.json)和[独立标签](tests/fixtures/workflow-eval/matrix-labels.json)覆盖多源轴承信号、缺测拒答、不适用手册、跨域资料、缺少执行前提。运行以下命令可复验实际 SQLite、Mission、Outbox、LangGraph 和 LiteLLM 结构化输出适配器：

```powershell
$env:LITELLM_LOCAL_MODEL_COST_MAP = 'True'
python -m pytest tests/test_workflow_eval_matrix.py
```

该回归只替换最后一层模型传输，用预期受控的公开响应验证生产门禁。响应根据实际请求证据生成，执行后才加载标签。缺测和不适用手册两例须停在诊断端，其余三例须停在人工审核。跨域资料在测试库中存在，须保持未向量化且不出现在请求、检索、候选、引用或派生审计结果。缺资源与天气证据只在审核条件中公开待办。五例均要求审批、工单写入计数为零。旧 `inputs.json`、`labels.json` 和 CLI 软件模式继续反映确定性实现的实际表现。

## 受控供应商执行

只有在明确批准数据发送范围与有限预算、核对模型价格和完整输入容量后，才运行 `--mode provider --allow-paid-provider`。该模式要求：

1. 已准备并审核的源数据与独立标签。
2. 显式环境变量 `WINDOPS_EVAL_ADMIN_DATABASE_URL`，只接受 loopback `postgresql+asyncpg` 管理连接且拒绝 URL 查询参数。数据库必须支持当前 Alembic 迁移和扩展。评测只新建随机 `windops_eval_*` 库，迁移并执行后删除自己确认创建的库，不复用业务库，不终止其他连接。
3. 使用项目现有 `WINDOPS_LLM_PROVIDER`、对应供应商模型/凭据或 `WINDOPS_LITELLM_MODEL`，以及 `WINDOPS_EMBEDDING_MODEL`、embedding 配置。不隐式加载 `.env`；只读取明确传入的进程环境。凭据不要写入案例、预算、价格文件或命令行。
4. 与两个实际模型精确匹配的价格文件，遵循 `FrozenRateCard`。每项包含请求种类、请求模型、允许的响应模型、每百万输入/输出 token 价格、模型完整输入容量、容量出处与证据 SHA-256。价格文件包含币种、出处和有时区的核对时间。实际供应商账单仍需对账。
5. `WorkflowBudgetLimits` 文件，明确请求总数、每请求/总输入字节、每请求/总输出 token、费用总额、单请求/总时长，全部有限。父进程在创建输出目录前严格验证价格和预算文件，拒绝重复键、非有限数字及不符合字段约束的金额。金额按声明的十进制精度读取。父进程原样冻结文件字节，子进程在初始化供应商设置前核对两份文件的 SHA-256 并重新验证。

调用形式：

```powershell
python -m windops_backend.operations.workflow_eval run `
  --inputs $ReviewedInputs `
  --artifact-root $ReviewedArtifactRoot `
  --mode provider --allow-paid-provider `
  --rate-card $VerifiedRateCard `
  --budget $ApprovedBudget `
  --output $NewEvidenceDirectory
```

这些变量必须指向已经审核的真实文件；仓库没有默认真实价格、专家案例或付费批准。上述调用登记为供应商探索运行 `exploratory_unqualified`。用于留出集对照时，同时传入 `--development-inputs $FrozenDevelopmentInputs --holdout-manifest $ApprovedHoldoutManifest --send-declaration $ApprovedSendDeclaration`，并将 `--inputs` 指向待运行的留出集。随后使用相同 `score` 命令对冻结输入与独立标签评分。

留出集运行在创建证据目录和启动工作进程前重新核对两套输入、划分清单和发送声明。缺少任一参数、声明绑定不符、批准声明缺失、包含合成案例或检测到交叉时退出 `2`。成功的划分检查写入 `holdout-audit.json`，发送声明的原字节写入 `send-declaration.json`。工作进程在启用供应商传输前核对两个摘要并绑定实际冻结留出集，`run.json` 和 `execution-receipt.json` 记录相同摘要。开发集正文和原始划分清单只由父进程读取。`declared_holdout_prechecked` 只表示软件核对了已登记的证据。批准真实性、实地独立性、供应商资格和发布验收仍需各自证据。

发送声明的 `schema_version` 为 `openvigil.workflow-eval-send-declaration.v1`。`input_bundle_sha256` 绑定留出集原字节，`cases` 为每个案例提供唯一的 `case_id`、`input_case_sha256` 和 `documents` 数组。每个获准发送的文档登记 `document_id`、`document_version` 和 `body_sha256`。空数组表示该案例无文档获准发送。`approval` 包含不透明 `steward_code`、带时区的 `approved_at` 和 `approval_artifact_sha256`。声明应覆盖实际获准发送的整套案例事实和资料。仍须在实际运行前核对批准原件。

在评测自己创建并迁移的 PostgreSQL 库中，初始化只移除 0007 迁移原样安装的空 `scada-default` 兼容行。源配置、资产或摄取状态存在变动时保留现有数据，并由原有导入门禁拒绝非空库。冻结案例可以正常携带自己的 `scada-default` 源。各案例数据库报告的 `migration_default_source_removed` 记录了该初始化步骤。

工作进程在创建案例数据库前冻结有效设置。`run.json` 的 `settings_evidence` 保存执行模式、适用的推理和 embedding 模型标识的 SHA-256，以及实际启用的超时、重试、维度与输出 token 上限。供应商模式还保存公开系统提示和三个基础 JSON Schema 的摘要，带上下文的实际发包契约继续使用逐请求审计。模型摘要按实际请求模型标识的 UTF-8 字节计算。设置证据不保存端点、请求头或凭据，设置存在也不代表模型已被调用。

独立评分和供应商诊断当前使用 `0.5` 门槛。软件模式的确定性执行与独立评分分别记录，供应商门槛字段留空。若当前进程显式提供 `WINDOPS_LITELLM_MINIMUM_DIAGNOSIS_CONFIDENCE`，报告会登记已校验的数值和它与评测门槛的关系。这个本地参考不会改变冻结评测门槛，无法读取或确认实际生产部署。`measured_production_equivalence` 保持 `UNVERIFIED`，待获准生产证据单独核对。配对报告列出有效设置差异及参考值变化，缺少设置证据的旧版报告仍可评分和对照。

发送前由评测专用边界按冻结案例的调用者范围核对每次完成请求中的知识摘要、文档版本、原文片段和引用身份。留出集运行同时严格采用发送声明，内部可读但未获准发送的文档留在输入证据中，独立执行库只导入可读且获准发送的文档。Embedding 只接受该案例的查询及授权文档按同一段落规则生成的输入。未经许可的输入在调用供应商前失败，不记录被拦截正文。供应商的公开候选中若出现未授权资料的精确身份或唯一资料文本，保留费用证据并拒绝公开候选。此软件门禁和发送范围审批分别留证。

预算在每次 completion/embedding 请求之前预留。completion 输入费用按所声明的模型完整容量预留，embedding 按批内每条输入分别预留完整容量；输出按明确 token 上限预留，不用“字节数等于 token 数”的估算。生产重试中的每次实际 embedding 请求均计入。未知用量、错模型、超时或取消保留费用预留并停止新请求，不能把费用写成零。响应已经收费但被 schema/业务门槛拒绝，也保留用量与费用。费用是冻结价格下的估算，不保证供应商账单绝对一致。

新供应商运行在请求发出前将每张收据绑定到活动案例的 ID 与规范化输入摘要。逐案结束检查点记录累计请求数与 `receipt_prefix_sha256`，完整收据保存在最终账本。评分核对对应账本前缀的摘要，再验证唯一请求序号、归属、已知用量、预留余额及暴露金额。含完整前缀收据的既有逐案检查点仍可核验。`score` 的 `cases[].cost` 保留已知小计和预留暴露。未知、待结算、预算超限或未执行的案例不生成完整费用估算。未记录逐案归属的旧账本仅提供原来的整次运行费用。绑定、检查点或累计账目有冲突时，本次费用核验失败。

冻结版 LiteLLM 1.100.4 的 embedding 路径会把显式 `max_retries=0` 回退到默认值 2，因此只给顶层函数传零不足以关闭隐藏重试。专用子进程在导入前设置 `DEFAULT_MAX_RETRIES=0`、使用本地模型元数据，并固定和核验运行时重试、fallback、alias、cache、callback 和参数修复开关。实际 OpenAI 客户端也必须报告零重试。当前仅支持冻结的 LiteLLM 1.100.4 / OpenAI 2.54.0 的直接 OpenAI-compatible chat 与 embedding 路径。Responses、Router、其他供应商路由和未经验证的 SDK 版本均明确拒绝。退出时恢复所有覆盖的 SDK 全局、客户端检查、transport 和环境变量。实际供应商和账单需另外验证。

每案例生产 outbox 段最多 240 秒，保持在现有五分钟领取租约内；准备阶段至公开结果审计同时受总工作截止约束。结果读取另限10秒，最后清理有独立30秒宽限，父进程也有终止上限。总工作预算不是包含最后清理的绝对 wall-clock 上界，前面案例的清理时间仍保守减少后续工作余量。取消不伪造生产终态；清理和迁移的失败单独保留。数据库创建确认丢失时不猜测归属或删除，报告生成的身份供人工核查。

## 证据与评分边界

输出目录保留冻结输入、各案例 JSON、最终 `run.json` 和父进程生成的 `execution-receipt.json`。SQLite 软件模式额外保留实际数据库。运行报告包含实际源码文件摘要、运行包版本、每节点公开产物、工具调用、用量、耗时、数据库归属和清理结果、预算收据。不要公开含敏感事实的案例或本地数据库。

供应商原始响应、隐藏推理、完整异常文本及凭据不保存。仅保留严格公开 schema 下的候选产物；拒绝的候选用于事后评分，不写回任务诊断。评分和专家包核对拒答停点。合格拒答要求唯一一次诊断执行在预期门禁失败，且公开任务状态中无持久化诊断。前置节点记录和独立的工作流失败审计可保留。异常在 outbox 持久化前转换为固定安全代码，保留生产节点及费用审计。

评分检查分类、正确拒答、引用 ID 与来源映射、必需资料召回、禁止来源/短语、方案绑定、五维审核、无审批/工单、耗时和费用证据。评分重验诊断、方案和审核请求以及已持久化的知识快照，并检查公开候选和派生执行审计中的未授权资料标识与唯一文本。v1 评分报告新增分类、正确拒答、误拒答、必需来源计数，以及按实际样本数报告的案例和节点 P50/P95。时延分位仅统计已执行案例的观测，包含实际观测的 0 ms。超时、未执行和预算中止保留在原有质量分母。引用 ID、来源身份、版本和精确片段可核验，关键主张是否得到足够支撑仍由独立专家确认。

父进程核对工作进程报告的模式、输入与逐例 SHA-256、案例覆盖、时点、公开结果结构及退出状态。成功案例必须保留七个已完成节点、诊断、候选方案、五维审核及其目标、人工门禁、零审批和工单以及数据库清理结果。`execution-receipt.json` 分别记录实际 `worker_returncode`、交给调用者的 `parent_exit_code` 和可读取的原报告 SHA-256。存在但无效的 `run.json` 作为原件保留。子进程返回 `0` 但报告缺失、损坏或与退出状态矛盾时，父进程返回 `2`。启动失败或超时使用 `null` 表示没有观察到的子进程退出码。配对超时计数还纳入已核对的逐例供应商超时收据，后续因预算停跑的案例继续留在分母。

公开状态和持久化 Mission 一起核验人工停点。到达人审的成功案例停在 `under_review`，合规拒答案例停在 `detected`。通过检查要求审批与工单计数均为整数零，公开状态没有审批标识、工单标识、资源占用或超前阶段。成功案例仍可保留送审用的草拟决策标识。早期报告中缺少可选的公开阶段字段时，沿用持久化 Mission 阶段核验。

`run` 在任何案例未到达人工审核时仍返回非零。被诊断门槛拦下的拒答在有完整证据时仍可由 `score` 计为通过。`score` 对标签不匹配、缺失案例或自动评分失败返回非零，也继续支持只有旧版 `run.json` 的报告。父进程收据反映本次工件与退出状态，实际 PostgreSQL、供应商调用和专家样本各需独立验收证据。

运行报告记录发送声明摘要时，`score`、`compare` 和 `review-packet` 使用 `run.json` 同目录的原始 `send-declaration.json` 核对候选、引用、上下文与持久化结果。内部可读但未获准发送的资料会使独立范围检查失败，相关案例不会进入专家主张清单。声明缺失或错配时，独立评分和专家包退出 `2`。未附专家评审文件的描述性对照仍保留案例及诊断指标，该侧的评分和主张复核标为未验证。若对照同时附上两侧专家评审文件，重新生成的评审包与原评审文件摘要不匹配时，`compare` 退出 `2`，输出文件保持未生成。

模型公开文本中的显式站内资料地址也受范围检查。文档地址必须匹配获准的冻结文档，段落和原文查看地址必须匹配经验证的检索记录。SCADA 证据引用须绑定到该机组实际导入的样本及其接收记录。目标告警 ID 和其源事件 ID 可用作告警来源。供应商观察器丢弃越界公开产物并记录 `denied_knowledge_scope`，离线评分和专家包重验已记录的诊断、方案、审核及模型公开产物。授权摘录和日志仍按各自的证据规则核验。

## 留出集隔离预查

在向供应商发送资料或评估候选前，分别冻结开发集和留出集的输入文件。先执行 `verify-holdout`，它只读取本地文件，无数据库、模型或网络调用。

```powershell
python -m windops_backend.operations.workflow_eval verify-holdout `
  --development-inputs $FrozenDevelopmentInputs --holdout-inputs $FrozenHoldoutInputs `
  --holdout-manifest $ApprovedHoldoutManifest --output $NewHoldoutAudit
```

划分清单使用 `openvigil.workflow-eval-holdout-manifest.v1`。顶层记录 `development_input_bundle_sha256`、`holdout_input_bundle_sha256` 和 `cases`。每个输入案例恰好登记一次，字段为 `partition`（`development` 或 `holdout`）、`case_id`、`input_case_sha256` 和 `event_lineage`。负责划分的人员用统一的不透明代码登记同一原始事件及其衍生案例，包括重命名、更换样本窗口和改用新告警标识的版本。代码格式为 `^[A-Z][A-Z0-9_-]{0,47}$`。`approval` 包含不透明 `steward_code`、具有时区的 `approved_at` 和批准原件的 `approval_artifact_sha256`。

跨集共用目标告警源事件、事实快照或已登记的事件谱系时，报告标记 `overlap_found`，仅列出冲突案例摘要。`target_event_in_opposite_samples` 双向检查目标告警是否作为可查询的 SCADA 样本进入另一侧。同一源事件在两个方向命中时归入一组。真正的共享背景历史与仅保留的共享历史收据单独计数，公共手册不作事件谱系证据。供应商工作进程须核对带有此项检查且冲突为零的冻结预查收据。历史收据仍可供事后核对。实测前请核对划分批准原件和谱系登记的真实性，审查脱敏是否保留了足以识别衍生件的身份。旧两案例夹具与新的五案例矩阵共用目标事件，均用于软件回归。

字段齐全且未检出交叉时退出 `0`。包含合成案例时状态为 `synthetic_checks_passed`。缺清单记录为 `manifest_missing`，缺批准或 `approval` 为 `null` 记录为 `approval_incomplete`，二者与检出交叉均写出报告并退出 `1`。格式错误、字段不全、重复案例或身份摘要错配退出 `2`。审核始终保留实际划分独立性、批准真实性和事件谱系真实性为 `UNVERIFIED`。

## 离线配对对照

准备同一冻结案例集的基线和候选 `run.json` 后，在项目冻结环境中执行：

```powershell
python -m windops_backend.operations.workflow_eval compare `
  --inputs $FrozenInputs --labels $FrozenLabels `
  --baseline-run $BaselineRun --candidate-run $CandidateRun `
  --output $NewComparisonFile
```

对照重用独立评分器，将同一输入字节和标签逐案例绑定到两份报告，并保留原始报告、标签文件和规范化案例结果的 SHA-256。对照只读已生成文件，无供应商、数据库及网络调用，输出必须是新文件。可加 `--development-inputs $FrozenDevelopmentInputs --holdout-manifest $ApprovedHoldoutManifest`，用本次配对的 `--inputs` 重新计算留出集预查。共享案例身份、数据摘要或标签不匹配时退出 `2`。配对报告写入成功时退出 `0`，质量变化、失败和证据缺口以报告字段呈现。现场评估的划分门禁以 `verify-holdout` 的单独退出码为准。

供应商对照的 `holdout_preflight` 逐侧核对 `run.json` 旁边的 `holdout-audit.json` 和 `execution-receipt.json`。报告检查运行原件、预查摘要及父进程所记录的退出状态，并将已核对的预查内容与此次重新计算的划分声明比较。`paired_bound` 要求两份不同摘要的运行原件都绑定到本次划分声明。同一 `run.json` 或其逐字节副本记为 `run_identity_status=duplicate_run_report`，仍保留逐侧核对结果和描述性对照。报告带发送声明摘要时，同目录的 `send-declaration.json` 也必须通过复核。`same_send_declaration` 比较两侧已核对的发送声明原字节摘要，任一侧缺证时留空。探索、旧报告、缺件、原件不符或声明变化均独立记录，原有描述性质量与费用指标仍可查看。声明匹配只证明本地证据身份，供应商、专家与实地验收状态仍独立核对。

固定指标显示两侧计数、共享分母和候选相对基线的增量。失败与未执行案例保留在质量分母。端到端与分节点 P50/P95 采用两侧同一案例都有完整观测的样本，同时显示各侧样本数及交集。每例保留运行状态、可识别超时及评分未通过项。两侧模式分别列出，跨模式可查看描述性质量和时延差异，费用始终不可比。供应商模式费用差额需要两侧完成执行、账目完备、价格卡摘要有效且币种一致。逐案例差额还要求两侧该案例的估算完整并通过收据归属核验。即使差额缺失，已核对的单侧预留暴露仍保留。人工语义评分、专家与现场资格、供应商验收保持独立。

可选参数 `--cohort-metadata $ApprovedCohortMetadata` 为场站、机型和风险生成同口径的样本数、质量、时延和费用指标。另存 JSON 对象，`schema_version` 固定为 `openvigil.workflow-eval-cohort.v1`，`input_bundle_sha256` 为输入文件的 SHA-256。`cases` 必须为每个案例提供唯一一条记录，每条包含 `case_id`、`input_case_sha256`、`site`、`model`、`risk`。案例摘要可从 `labels.json` 的同名字段取得。三个分组字段仅接受经审核的不透明代码，例如 `SITE_01`、`MODEL_02`、`RISK_03`，格式为 `^[A-Z][A-Z0-9_-]{0,23}$`。请在查看候选结果前冻结分组，发布时遵循脱敏授权。报告保存元数据文件摘要，缺少该文件时输出 `ungrouped`。分组真实性与划分的实地资格由独立复核确认。

每组保存案例 ID、全组分母、两侧完整费用案例数和完整配对案例 ID，可据此对应顶层逐案例收据。按现有费用门禁确认两侧可比后，分组使用同一批完整配对案例分别求和，并以十进制金额计算差额。两侧整次运行不可比或分组缺少完整配对时，保留计数与原因，分组金额和差额为空。三个维度分别划分同一批案例，按任一维度独立解读。

可用 `review-packet` 为独立专家生成带摘要的主张与证据来源清单。对照报告支持纳入两侧评审文件，并列出已评审、未评审和没有可评产物的分母。操作流程见[关键主张专家评审](WORKFLOW_EXPERT_REVIEW.md)。
