# OpenVigil 发布验收清单

> 适用范围：生产候选版本。仓库内单元测试通过不能替代本清单中的外部验收。

## 主分支 CI 的执行前提

`backend/scripts/verify_release_checks.py` 要求同一提交的 `frontend`、`backend`、
`postgres-contract`、`care-postgres-contract`、`browser-e2e`、`real-cross-layer-e2e`
和 `business-cross-layer-e2e` 全部为 completed/success。管理员还需在 GitHub 的
Settings → Rules / Branch protection 核对实际必需检查；发布脚本清单不等同于远端保护设置。

需要重新生成发布候选的业务证据时，使用 GitHub Actions 的 **Re-run all jobs**。部分重跑会保留此前成功任务的输出，业务场景和汇总只读取本次尝试编号下的构建及报告，会因缺件失败。全部重跑会在同一尝试中生成共享构建、五个场景报告和业务汇总收据。 [GitHub Actions 重跑说明](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

CARE 检查使用 `[self-hosted, linux, x64, windops-care-v6]`，不执行 PR 代码。在仓库
Settings → Actions → Runners 注册受控 Linux x64 主机，添加 `windops-care-v6` 标签，
安装 Docker 与 PostgreSQL 客户端工具并启动 runner 服务。未注册、离线或标签不匹配会使
任务排队，重试代码不能代替配置 runner。

在 Settings → Secrets and variables → Actions → Variables 配置
`WINDOPS_CARE_REAL_ARTIFACT_ROOT` 和 `WINDOPS_CARE_FULL_SCALE_ROOT`，使用该 Linux
主机上真实、已校验的只读制品绝对路径。前者须包含 `contract/manifest.json`、
`quality/quality-contract.json`、`minimal-import/care/v6/reports/a-minimal-import/manifest.json`
和 `offline-evaluation/care/v6/reports/offline-evaluation/manifest.json`；后者须包含
`care/v6/reports/full-import/manifest.json` 与 `care/v6/reports/full-evaluation/manifest.json`。
仅有目录、占位文件或合成夹具不能满足此门禁，缺少真实制品仍是发布阻断。

干净的 CI runner 从 `backend/deploy/Dockerfile.minio` 构建开发/业务 E2E 使用的
MinIO 与 mc，固定官方源码 commit、归档 SHA-256、Go/Alpine 基础镜像 digest 和上游
go.mod/go.sum，替代已无法公开拉取的旧 registry 镜像；不依赖开发机缓存，不改用 latest
或第三方未校验镜像。该构建只服务于开发测试依赖，生产对象存储仍按真实环境联合验收。

提交修复后，必须检查主分支新 SHA 的七项结果；旧提交成功、本地成功、queued、cancelled
或 skipped 均不能作为该提交全部通过的证据。

`business-candidate` 在每次工作流尝试中只构建一次生产前端。五个场景下载同一份 `dist`，
并在启动依赖前核对制品文件和后端源码文件的联合摘要。`business-cross-layer-e2e` 汇总
同一次尝试的五份报告时，逐项核对摘要清单与构建任务的输出。重跑失败任务时如缺少当前
尝试的候选制品，请重跑所有任务以生成完整证据。

维护场景另外上传
`field-competition-browser.json`，只记录测试任务标识与两份原件摘要。汇总核对归档告警
分组、弱网回放与有效完成回执计数，用浏览器收据的精确文件摘要绑定报告，并核对胜出
摘要指向已验证的存储对象。缺收据、换任务、同字节或内容变更均使汇总失败。

## 1. 变更与构建门禁

- 记录 Git 提交、构建制品摘要和审批单号。
- 执行前端 `format:check`、`typecheck`、`lint`、完整构建与测试。
- 执行后端 Ruff、MyPy、完整 Pytest、Bandit、pip-audit 和 `pnpm audit --prod`。
- 确认 Alembic 从 `0015_alarm_command_state` 升级到唯一 head
  `0035_alarm_unassigned_rule`。从同一提交的 `backend-coverage-<sha>` 下载并核对
  `postgresql-supported-upgrade.sql` 及其 `.sha256`，以该 SQL 留存审阅结果。`0024_care_benchmark_metadata`
  的历史成功试验数据预检由在线迁移执行，需另核对 `postgres-contract` 证据。
- 核心集合的 10 万行查询计划、延迟与响应预算遵循
  [collection-performance.md](collection-performance.md)，并保留 JUnit 指标证据。
- 检查 `/api/v1/platform/configuration-status` 的
  `pending_credential_rotations = 0`；若不为零，严格执行
  `platform-configuration-secret-remediation.md`，不得绕过 readiness 门禁。
- 对完成 namespace、镜像摘要、网络和存储覆盖后的最终 Kubernetes 渲染清单执行：

```powershell
windops-deployment-policy `
  --manifests <rendered-manifest.yaml> `
  --expected-image-digest sha256:<approved-release-digest> `
  --expected-release-id <approved-release-id> `
  --expected-commit-sha <full-git-commit-sha> `
  --approved-backup-storage-class <approved-encrypted-class> `
  --report <release-evidence-directory>/deployment-policy.json
```

该报告必须与 Kubernetes API schema、准入策略及签名验证结果一起审阅。校验器会拒绝
内嵌 Secret、错误/占位镜像、root/特权容器、缺失资源限制或探针、无目标约束的 egress、
可用性策略缺失以及未批准的备份存储类。

受保护的 `release-candidate` workflow 以 `main` 的同一提交执行 `prepare` 和 `qualify`，并要求
`frontend`、`backend`、`postgres-contract`、`care-postgres-contract`、`browser-e2e` 与
`real-cross-layer-e2e`、`business-cross-layer-e2e` 七个 prior check 已成功。基础镜像来自
`backend/deploy/release-policy.json` 中固定的 Python 3.12.11/Trixie digest；所有 GitHub
Action 也固定到完整 commit。流水线必须保留 GitHub provenance、Cosign 签名、Trivy
CRITICAL/HIGH 零发现报告、SPDX SBOM 及其 attestation、制品结构检查、镜像迁移与
production health/ready smoke、精确 digest 清单、真实外部验收 JUnit、备份摘要、十一类
标准报告、manifest 和最终 verifier qualification。
任何缺失、skip 或保护环境配置缺失都会失败，不得以手工 tag 或仓库占位摘要继续。

五个业务场景的汇总任务成功后发布 `business-validation-<run_id>-<run_attempt>`，
其中包含同一次构建的联合指纹及五份场景报告的原始字节摘要。发布流程从选中的 GitHub
Actions 检查定位 `main` 上同一提交的 CI 运行、尝试和汇总任务，下载并核对该收据。
运行、尝试、任务或收据身份不符，或者制品已过期时，发布流程在使用镜像前停止。
`external_release` 同时引用 `business-matrix-receipt.json` 和 `business-ci-provenance.json`，
将 CI 构建指纹关联到发布 ID 和同一提交的生产镜像 digest。它还引用两阶段共用的
`prepared-release.json`。

### 先准备镜像，再执行验收

1. 在受保护环境运行 `prepare`，传入 `release_id`。该阶段构建、签名、扫描三类生产镜像，验证制品来源和专用镜像运行探针，发布 `release-prepared-<run_id>-<attempt>`。交接收据包含同提交的业务 CI、镜像仓库、API、结构和文档 digest、OCR 模型清单及发布包身份。
2. 使用收据中 `仓库@sha256:摘要` 的三类引用执行独立验收。Sites 端从同一收据配置 `WINDOPS_BACKEND_EXPECTED_RELEASE_ID`、`WINDOPS_BACKEND_EXPECTED_COMMIT_SHA` 和 `WINDOPS_BACKEND_EXPECTED_IMAGE_DIGEST`。上传受保护的独立证据 ZIP，登记字节摘要和读取凭据。
3. 在同一 `main` 提交运行 `qualify`，传入原 `release_id`、`prepare_run_id` 和 `prepare_attempt`。工作流核对制品来自成功完成的准备任务，验证三类镜像的 GitHub 构建证明，并使用原摘要执行签名、扫描、生产依赖及最终门禁。镜像、OCR 包、政策或业务 CI 收据变更时，检查对应准备与验收输入后重新交接。

同一候选镜像还必须执行 `windops-care-workload-smoke`，真实覆盖 Parquet 断点、恢复和
幂等重放。独立证据 ZIP 必须包含
`artifacts/care/care-full-scale-release-evidence.json` 及其引用的十个精确角色原始制品；
`windops-care-fullscale-acceptance` 会核对当前 release/commit/image、95 个事件、36 个
fold、资源限制、只读源、事务重放、专用 CARE bucket 和四个运维 bucket 的拒绝访问证明。
小型镜像 smoke 或受保护全量验收任一缺失，`external_release` 报告的精确检查集合即不完整。

流水线本身直接生成镜像扫描、SBOM、签名、部署策略和生产镜像联合依赖五类标准报告。
迁移回滚、DR、DAST、WCAG/视觉、SLO 与 Sites 发布后六类 API 报告来自隔离的独立验收运行。
同一 ZIP 的 `reports/` 还需提供 `structural_runtime.json` 和 `document_runtime.json`，
分别绑定准备阶段的结构和文档镜像，连同上述 CARE 报告及原件一并交付。制品
通过受保护的 HTTPS 制品地址和预先登记的 ZIP SHA-256 进入候选流水线；安全解包器只允许
`reports/` 与 `artifacts/`，拒绝路径逃逸、符号链接、覆盖、缺项和超限制品。ZIP 内每级路径
须采用可见名称。GitHub 制品上传会拒绝双引号、冒号、尖括号、竖线、星号、问号、回车和换行。
打包时可用 `well-known` 代替 `.well-known`，时间戳可用 `T023000Z` 代替 `T02:30:00Z`。
在报告或制品元数据保留原始路径，并让报告引用 ZIP 内实际路径及文件摘要。独立报告同样
必须使用当前 schema，且必须在 72 小时证据窗口内绑定本候选的 release ID、commit、镜像
digest 和 `evidence_set_id`，因此不能复用上一轮候选的报告。

任一检查失败、跳过或使用旧制品时，候选版本不得发布。

所有阶段报告必须汇总到一个内容寻址的发布证据目录。最终 go/no-go 前执行：

```powershell
windops-release-gate --evidence-dir <release-evidence-directory>
```

该命令要求镜像扫描、SBOM、签名验证、渲染部署策略、迁移、真实依赖、灾练、DAST、
WCAG/视觉、SLO 演练和 Sites 发布后验证十一类报告全部存在且摘要匹配；任何占位
镜像摘要、缺项、重复项、空报告、路径逃逸、符号链接或篡改都会失败。

每个 `report_path` 必须是符合 `GATE_REPORT_SCHEMA` 的 UTF-8 JSON 验收摘要，而不是
任意工具日志或手写的 `passed` 标记。摘要必须绑定同一个 release ID、commit SHA 和
镜像摘要，记录有时区的开始/完成时间、目标、工具及版本，并覆盖
`REQUIRED_GATE_CHECKS` 为该门禁声明的全部检查。每个检查至少引用一个 `artifacts`
条目；原始扫描结果、命令日志、截图差异、审批记录或运行证明必须作为非空文件存放在
同一证据目录内并记录 SHA-256。摘要时间必须与 manifest 一致，任何制品缺失、摘要
不符、未声明引用、重复检查或旧版本证据复用都会被拒绝。

`evidence_set_id` 是 release ID、完整 commit SHA 和镜像 digest 的规范化 SHA-256；报告
格式与 manifest 格式当前均为 v2。使用 `windops-release-evidence record` 只会从已经存在、
非空的原始制品生成单门禁标准报告，且要求该门禁的检查集合精确完整；`assemble` 只接受
十一类同身份证据并生成 manifest 及摘要，不会产生发布结论。唯一允许生成
`release-qualification.json` 的命令是：

```powershell
windops-release-gate `
  --evidence-dir <release-evidence-directory> `
  --qualification-output <release-evidence-directory>/release-qualification.json
```

verifier 在完整校验通过前不会创建该文件；已有 qualification 文件也不会被覆盖。流水线
上传的是 verifier 生成且再次核对 release/commit/image/evidence-set/11-gate 身份的结果，
不再自行写入 `qualified`。

## 2. 隔离环境迁移与真实依赖联合验收

候选环境必须使用真实的 PostgreSQL/TimescaleDB/pgvector、Redis、四个 MinIO
权威桶、Neo4j、LiteLLM、embedding 服务和至少一个活动在线模型部署。所有 TLS、
可信 Host、Sites 委托身份、指标令牌、限流与 OTLP 设置必须通过生产配置校验。

先在备份完成的隔离候选环境执行迁移，再运行：

```powershell
alembic current
alembic upgrade head
alembic current
$env:WINDOPS_RUN_EXTERNAL_RELEASE_TESTS = "1"
python -m pytest tests/external/test_release_environment.py -m external_release -q
```

PR 的 `postgres-contract` 必须在固定 digest 的 PostgreSQL 16 + TimescaleDB + pgvector 镜像中
以 `WINDOPS_FAIL_ON_SKIPPED=1` 执行空库、上一受支持 revision、故障回滚/重试、advisory lock、
关键事务、Outbox claim 与唯一约束测试。失败处置严格遵循
`postgresql-migration-recovery.md`，不得用 SQLite 或 `alembic stamp` 替代。

`main` 的 `care-postgres-contract` 只在标记为 `windops-care-v6` 的受控 Linux self-hosted
runner 上执行，绝不运行 fork PR 代码。runner 的仓库变量
`WINDOPS_CARE_REAL_ARTIFACT_ROOT` 与 `WINDOPS_CARE_FULL_SCALE_ROOT` 必须指向只读、已由
CARE 签名根和逐文件 SHA-256 验证的 official minimal/offline/full-scale 制品；缺失即失败，
不得 skip。job 在三个隔离新库中显式运行 offline、full-scale、vertical/stage-upgrade 三个
文件，并由 `windops-care-postgres-evidence` 要求精确 4 tests、0 skip/failure/error，交叉绑定
commit、TimescaleDB image digest、Alembic head、双依赖锁、所有 CARE 根身份及性能属性；
性能证据还必须包含 7 个固定 replay 批次的 SQL 次数/数据库时间，以及 5 条目录路径各 20 次
测量的 SQL p95/最大语句数。replay 每批最多 40 条 SQL、目录请求最多 12 条 SQL，缺失、聚合
不一致或超限均由 verifier 失败关闭，不能只凭端到端时间偶然通过。

backend required job 必须以 `submodules: true` 从 `.gitmodules` 取得官方
EnergyFaultDetector v0.6.2 gitlink，并运行 `scripts/verify_care_reference.py`。该门禁核对 upstream
URL、tag、commit、Git tree、MIT license/source hashes、官方 CARE earliness/criticality 输出、
OpenVigil golden vectors，以及产品/架构/技术和 UI 审计 source-of-truth 文档的 UTF-8/LF 规范化
摘要。缺少 submodule、
本机残留目录、未提交的 source-of-truth 或任一身份/算法漂移都不能产生 passed evidence。

验收证据必须包含：依赖就绪探针、受保护指标、MinIO 写入/摘要回读、真实 embedding、
有证据引用的 LiteLLM 诊断，以及活动模型的在线推理结果。测试跳过即视为失败。

## 3. 备份恢复与灾难恢复演练

为源环境配置四个权威桶，为演练目标配置完全不同的数据库和桶，然后执行：

```powershell
windops-dr-drill --output-dir <approved-evidence-directory> `
  --confirm-target <exact-isolated-target-database-name>
```

保留 `dr-drill-evidence-*.json`、签名清单摘要、恢复后 schema 版本、行数不变量、
对象回读摘要、实际 RTO 与恢复点。源和目标任何重叠都会阻止演练；不得以生产库作为
恢复目标。

## 4. 安全验收

- 对 Sites 入口和 FastAPI 入口执行经过批准的 DAST；覆盖匿名、普通用户、审批人、
  运维经理和现场人员边界，并保留扫描配置、目标、时间、工具版本和完整报告。
- 验证生产 OpenAPI 路由关闭、可信 Host、防大请求、双层 Redis 限流、限流故障关闭、
  安全响应头、委托令牌请求绑定、角色越权、IDOR、上传类型/大小/摘要和 SSRF 边界。
- 按
  [delegated-replay-and-command-idempotency.md](delegated-replay-and-command-idempotency.md)
  在真实 PostgreSQL 多实例环境验证委托 nonce 原子消费、store 故障关闭、稳定命令重放与
  `Idempotency-Replayed` 透传；串行、并发和响应丢失均只能产生一次副作用。
- 对发现项完成分级、修复和复测。未关闭的高危或严重项阻止发布。
- 由独立评审人员完成威胁模型和必要的人工渗透复核；Bandit、依赖审计和 DAST
  不能单独替代人工渗透测试。

## 5. WCAG 与视觉验收

在受支持的桌面和移动浏览器中覆盖全部生产工作区，至少保留以下证据：

- 自动化可访问性扫描报告及零严重/高影响违规结论；
- 仅键盘导航、可见焦点、对话框焦点圈定/恢复、Escape 关闭和跳转顺序；
- 屏幕阅读器的标题、地标、表格、表单错误和动态状态播报；
- 200% 缩放、窄屏重排、颜色对比、非颜色状态表达和减少动画偏好；
- 基准截图与差异报告，包含所有关键页面、空态、错误态、加载态和高风险审批流程。

静态 JSX 可访问性 Lint 通过不等于本节通过。没有浏览器证据时必须记录为待验收。

## 6. Sites 与发布后验证

- 确认 Sites 环境显式设置 `WINDOPS_RUNTIME_MODE=production`：该变量未设置时缺省为
  `demo`（fail-open），漏配不会校验失败，而是静默以演示模式对外服务。
- Sites 必须配置生产模式、外部 HTTPS 后端、`sites_delegation` 和由密钥管理系统提供的
  48 字符以上委托密钥；后端必须配置相同活动密钥和角色映射。Sites 还必须配置
  `WINDOPS_BACKEND_EXPECTED_RELEASE_ID`、`WINDOPS_BACKEND_EXPECTED_COMMIT_SHA` 与
  `WINDOPS_BACKEND_EXPECTED_IMAGE_DIGEST`，且与候选后端的不可变发布身份三元组完全一致；
  任一字段缺失、格式无效或错配时 `/readyz` 探针与业务代理都必须失败关闭。
- 后端必须为每个 Sites 人员主体配置
  `WINDOPS_IDENTITY_SCOPE_MAPPINGS`，至少包含租户或风场范围，并按职责声明
  `data_scopes`；没有映射的生产主体只能得到 `GRAPH_SCOPE_REQUIRED`，不能读取知识图谱。
- 保存 Sites 的 `GET /api/runtime` 原始响应体到 `artifacts/`，以 `application/json`
  由 `runtime_release_identity` 检查引用。生成门禁报告和最终验收时都核对实际响应中的
  release ID、完整 commit SHA、镜像摘要、生产就绪状态及 fixture 回退设置。
- 验证 22 个生产工作区、SSE 断点重放、审批与工单写入、证据
  上传、报告导出、知识检索、知识图谱租户/风场边界、模型推理、指标抓取和追踪关联。
- 使用两个不同的 Sites 主体分别读取同一图谱实体：允许主体只能看到已授权租户/风场/数据域，
  未映射主体必须得到 `GRAPH_SCOPE_REQUIRED`，跨租户实体必须以 `404` 隐藏，不得通过
  `entityId`、搜索或子图深度扩大可见范围；将该结果作为 `knowledge_graph_scope_boundary`
  检查写入 Sites post-deploy 报告。
- 确认生产响应不包含 fixture、D1、确定性 WebSocket 或固定 WT-023 演示状态。
- 记录发布 URL、版本、验证人、验证时间、回滚版本和最终 go/no-go 决策。

任何外部依赖联合验收、灾练、安全、WCAG/视觉或 Sites 发布后验证缺少证据时，状态只能
是“待发布验收”，不能标记为“生产已上线”。
