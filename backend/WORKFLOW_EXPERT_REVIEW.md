# 工作流关键主张复核

评审使用已冻结的输入、标签和公开工作流报告。`review-packet` 从同一输入重新校验运行身份并提取可人工评审的主张。评审文件单独交给 `compare`，业务运行和供应商传输只读取原始输入。

## 准备评审包

在冻结的项目环境中，对基线和候选各运行一次。

```powershell
python -m windops_backend.operations.workflow_eval review-packet `
  --inputs $FrozenInputs --labels $FrozenLabels --run $RunReport `
  --output $NewReviewPacket
```

- 保留评审包的 `packet_sha256`。它绑定原始运行报告、输入与标签、逐案产物、主张文本和证据范围。输出路径必须尚未存在。
- 新运行在评审包中附带已校验的安全设置证据，便于区分评分门槛、执行设置及本地配置参考。实际生产门槛的对应关系仍需独立验证。
- 进入人工审批且通过独立来源和公开产物检查的案例提供诊断、推荐处置及已输出的数值估计。评审包核对持久化的五类审核确实指向同一推荐处置。诊断的每条引用须能在持久化公开状态解析到实际的冻结来源，供应商观察记录与持久化状态须解析到同一组来源。审核或引用缺失或错绑时，该案例保留为不可评审并计入分母。推荐处置列出已验证的可用来源，供评审选择支撑材料。
- 包中包含记录标识、文档版本和摘要、遥测时间、天气时窗及目标机型。详细资料从同一经授权的冻结输入查阅。拒答和缺失产物分别保留案例状态。

## 登记独立判断

对每个要复核的主张复制 `case_id` 和 `claim_sha256`，选择实际使用的 `source_refs`，注明来源版本、时间窗口和机型适用性，并记录语义判断依据。下例是填写结构，实际值从评审包及审核资料取得。

```json
{
  "schema_version": "openvigil.workflow-eval-expert-review.v1",
  "packet_sha256": "<评审包 SHA-256>",
  "provenance": {
    "kind": "expert_review_declared",
    "source_summary": "适用规程和原始遥测的独立复核",
    "reviewed_by": "<经授权的审核身份>",
    "reviewed_at": "<有时区的审核完成时间>",
    "source_artifact_sha256": "<独立审核资料 SHA-256>"
  },
  "judgments": [
    {
      "case_id": "<案例 ID>",
      "claim_sha256": "<主张 SHA-256>",
      "verdict": "supported",
      "source_refs": ["<评审包中的来源 ID>"],
      "source_version": "confirmed",
      "time_window": "confirmed",
      "turbine_model": "confirmed",
      "rationale": "<证据内容与主张的具体关系>"
    }
  ]
}
```

语义判断允许 `supported`、`unsupported` 和 `indeterminate`。适用性允许 `confirmed`、`not_applicable`、`contradicted` 和 `uncertain`。支持判断要求可核对来源和适用性。选用有版本的资料或带时窗的证据时，必须确认相应版本或时窗。缺少判断的主张计入 `unreviewed`。审核人声明与签核、资质及来源真实性由试点负责人分别核验。

## 查看成对结果

正式供应商对照以获批的留出集作为 `--inputs`，同时提供冻结开发集与获批划分清单。先确认划分，再用两侧各自的原始运行目录执行离线配对。 [留出集核对步骤](WORKFLOW_EVALUATION.md#留出集隔离预查)

```powershell
python -m windops_backend.operations.workflow_eval compare `
  --inputs $FrozenHoldoutInputs --labels $FrozenLabels `
  --development-inputs $FrozenDevelopmentInputs --holdout-manifest $ApprovedHoldoutManifest `
  --baseline-run $BaselineRun --candidate-run $CandidateRun `
  --baseline-expert-review $BaselineReview --candidate-expert-review $CandidateReview `
  --cohort-metadata $ReviewedCohort --output $NewComparison
```

保留两份 `run.json` 旁的 `holdout-audit.json`、`execution-receipt.json` 和运行引用的 `send-declaration.json`。配对退出码 `0` 表示报告已写出。正式对照须同时核对 `holdout_preflight.paired_bound` 与 `holdout_preflight.same_send_declaration` 为 `true`，确认两份不同的运行原件绑定同一次划分和同一份发送声明。将同一份运行原件复制到另一目录仍会得到 `run_identity_status=duplicate_run_report`。

`expert_claim_review` 按运行列出评审包和侧车摘要、主张数、复核数、支持数及拒答和不可评审案例数。已审支持率反映已有判断的样本。整个分组的支持率要求所有应评主张都已复核、所有应有的产物都可评；缺项保留为空。提供已审核的分组元数据时，同样口径用于场站、机型和风险对照。报告保留 `UNVERIFIED` 专家与语义验收状态，实际验收依赖试点方审核。
