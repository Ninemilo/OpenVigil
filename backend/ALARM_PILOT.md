# 告警聚合试点对照报告

离线命令从同一批主轴承振动的两份隔离数据库归档读取回执和处置记录。基线使用 `off` 或 `shadow`，候选使用 `grouped`。在每份归档独立摄取相同源事件，保留相同源事件 ID 和内容。命令核对持久化回执中的身份、内容校验值和观测时刻。每条配对回执的接收或隔离结果、是否产生原始告警均须一致，否则停止生成对照。两份归档可分别生成各自的 Alarm ID。可同时纳入已接收和已隔离的输入。

## 冻结输入

归档并签核 `cohort.json`，列出单台机组的完整源事件 ID、有时区的班次起止边界和统一观察截止时间。切班按源观测时间计算，各班使用左闭右开窗口。组归到主告警所处班次。班次之外的回执仍参与两份归档的身份校验，报告单列其数量。凡清单涉及某组，归档导出都会核对该组截止前已接收的所有成员和可信恢复回执，即使它们跨班或未触发原始告警。截止之后收到的记录和清单未涉及的独立组可留在归档内。早期导出的 JSON 可继续比较，重新导出可核验组的输入完整性。

```json
{
  "schema_version": 1,
  "turbine_id": "WT-023",
  "source_event_ids": ["source-01", "source-02"],
  "as_of": "2026-11-25T16:00:00Z",
  "shifts": [
    {
      "name": "morning",
      "start": "2026-11-25T00:00:00Z",
      "end": "2026-11-25T08:00:00Z"
    }
  ],
  "expert_episodes": { "source-01": "episode-1", "source-02": "episode-1" }
}
```

`expert_episodes` 可省略。使用脱敏的故障事件标识，由专家独立冻结标签。相同标识表示专家认为原始告警属于同一事件。缺标签的告警仍纳入运行统计。归并准确性只使用有标签且产生原始告警的样本，报告标注覆盖样本数，并单列有标签但没有原始告警的回执。

## 生成对照

在已安装项目后端的环境中运行。`WINDOPS_ALARM_PILOT_ARCHIVE_URL` 指向已批准的独立归档库，支持 `sqlite+aiosqlite` 和 `postgresql+asyncpg`。PostgreSQL 使用只读角色和可重复读只读事务。SQLite 只读打开现有文件。使用新的输出路径保存各阶段结果。

```powershell
$env:WINDOPS_ALARM_PILOT_ARCHIVE_URL = 'sqlite+aiosqlite:///C:/pilot/baseline.db'
python -m windops_backend.operations.alarm_pilot snapshot --cohort cohort.json --mode shadow --out baseline.json

$env:WINDOPS_ALARM_PILOT_ARCHIVE_URL = 'sqlite+aiosqlite:///C:/pilot/candidate.db'
python -m windops_backend.operations.alarm_pilot snapshot --cohort cohort.json --mode grouped --out candidate.json

python -m windops_backend.operations.alarm_pilot compare --baseline baseline.json --candidate candidate.json `
  --require-same-rule --require-same-receipt-order --out paired-report.json
```

同规则试点需要在两份归档识别出相同的一条冻结规则，并覆盖所有告警。导出记录从分组读取真实规则版本和单位。未归组的迟到告警与单位不匹配告警从摄取时持久化的规则判定读取同样的标识。导出仅含版本、单位和规则摘要。早期数据库没有未归组判定的规则快照时，这些告警按缺少规则证据处理。规则摘要使用持久化配置中的所有字段，唯一省略 `mode`，因此两侧可以分别使用 `shadow` 和 `grouped`，可信恢复来源及阈值仍参与摘要。报告会拒绝身份不同的完整规则。若告警无持久化的分组规则、两侧包含多条规则、基线关闭归组或只有旧版归档，仍可省略 `--require-same-rule` 生成参考报告，此时 `frozen_rule_binding.status` 为 `unverified`。`verified_same_rule` 只证明归档中的规则匹配。场站负责人负责签核真实适用的 OEM 规则、收益目标和启用范围。

同一场站、机组和模式下，分组与未归组的已存规则快照都约束该版本的后续新判定。当前规则和任一同版快照冲突时，摄取事务回滚。通过范围和时窗核验后，既有组的新成员仍使用该组冻结的规则。

正式复放应冻结实际接收顺序，两侧逐条按该顺序提交，保留迟到和恢复事件原本的相对位置。`--require-same-receipt-order` 以各侧持久化的接收时刻对事件排序并比较摘要，要求 `receipt_order.status` 为 `matched`。顺序相反或不同会拒绝，缺少时刻或批量写入导致时刻并列也无法证明顺序。可以省略此参数生成描述性报告，`different` 表示接收顺序有差异，`unverified` 表示证据不足。报告中的顺序校验只证明事件相对顺序，实际接收间隔、并发提交和生产时序由场站保留的复放记录核对。

报告分别计数原始告警、实际新增组与处置项、影子预测新增组与处置项，以及实际与影子预测的新增 Mission。影子预测只描述规则按当前记录本会创建的对象。候选规则定义重复 Mission 的代理口径，同一候选组按 Mission 创建时间识别首条，第二条及以后计为重复。每条 Mission 归入源告警发生时的班次，分母为该班次的全部实际 Mission。如果某份快照中符合条件的实际 Mission 缺少创建时间，该份快照统一按源告警发生时间排序。报告用 `candidate_rule_first_mission_order` 记录所用顺序。

专家口径按每条 Mission 原始告警的标签匹配实际故障事件。同一专家事件产生的第二条及以后实际 Mission 计为重复，分母为有标签的实际 Mission。全批次按实际创建时刻确定先后，班次仍按源观测时刻归属，所以跨班重复会落在对应的 Mission 班次。报告同时给出无标签数和覆盖分母。早期归档缺少创建时刻时，会注明改用源观测时刻排序。专家归并指标另外按有标签的原始告警对统计错归并和漏归并。

`baseline_observed_expert_pair_agreement` 按基线实际处置计算，每条原始告警是独立处置项。`baseline_shadow_projected_expert_pair_agreement` 按影子规则预测的组计算，基线为 `off` 时取 `null`。兼容字段 `baseline_expert_pair_agreement` 在 `shadow` 模式保留预测统计，在 `off` 模式记录实际统计。`candidate_expert_pair_agreement` 使用候选实际组。无专家标签时，这些字段均为 `null`。

确认时延使用首次 `alarm.acknowledged` 事件中的确认时间减去对应处置项的源观测时间，采用最近秩 P50/P95。确认时间须晚于或等于观测及接收时间，且不晚于同一条审计事件的记录时间。统计只纳入截止时已经记录的确认。影子组没有实际确认时间，报告只计算其基线原始告警的实际确认。确认、截止后才确认、无确认、时钟或证据无效分别计数。没有有效确认样本时分位值为 `null`。早期归档如缺少接收和审计记录时刻，可重新导出以执行完整的时钟校验。

各班确认样本追踪到统一的 `as_of`，两种模式使用相同截止时间。归档若保留了之后的事件，可识别逾期确认。班末未确认的处置项仍按交班存量快照核对。

## 交班存量快照

班内新增处置项和交班待处置存量是不同指标。在班次实际结束时，用获批权限采集权威范围内的待处置快照，记录抓取 UTC 时刻、班次、场站与机组、规则版本、应用版本、处置状态口径及每项稳定标识。影子期同时保留基线实际告警存量和候选预测组存量。跨班结转应保留稳定标识，避免与本班新增量相加重复计数。

使用签核的 v2 `shift-end.json` 及其 SHA-256 为对照报告填入交班存量。先用本次的两份归档生成对照报告。审核人员从这份报告复制 `source_cohort_sha256` 和按模式列出的 `snapshot_sha256`，核对班末抓取记录与归档来源，再签核文件。`snapshot_sha256` 对每份验过契约的完整归档使用排序键、紧凑分隔符和 UTF-8 规范化 JSON 计算。已冻结的规则、告警身份或归档内容变化都会生成新的摘要。基线为 `off` 时使用 `off` 键。

各班复用 `cohort.json` 的班名与结束时间，并按同样顺序列出。各班的 `archive_sha256` 记录对应模式的班末签核归档字节摘要。`standalone_alarm_ids` 只列独立待处置告警，已经计入组的成员不再单列。`group_ids` 记录实际待处置组，影子阶段另用 `shadow_group_ids` 记录预测存量。

```json
{
  "schema_version": 2,
  "turbine_id": "WT-023",
  "source_cohort_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "snapshot_sha256": {
    "shadow": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    "grouped": "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
  },
  "shifts": [
    {
      "name": "morning",
      "archive_as_of": "2026-11-25T08:00:00Z",
      "baseline": {
        "mode": "shadow",
        "archive_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "standalone_alarm_ids": ["alarm-001", "alarm-002"],
        "group_ids": [],
        "shadow_group_ids": ["shadow-001"]
      },
      "candidate": {
        "mode": "grouped",
        "archive_sha256": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "standalone_alarm_ids": [],
        "group_ids": ["group-001"]
      }
    }
  ]
}
```

```powershell
python -m windops_backend.operations.alarm_pilot compare --baseline baseline.json --candidate candidate.json `
  --require-same-rule --require-same-receipt-order `
  --workload shift-end.json --workload-sha256 $approvedCaptureSha256 --out paired-with-shift-end.json
```

对照命令核对签核文件的摘要、两份对照归档、机组、批次、各班结束时刻及模式。显式提交未绑定归档的 v1 文件会失败。历史记录可供溯源，交班存量验收须根据原始抓取证据重新核对并签核 v2。归档取得时间和实际存量由现场签核记录证明。缺少签核快照时，报告的交班存量为 `null`。报告文件含业务标识与时间，按现场数据授权存储和交付。合成测试用于验证计算规则，现场试点收益需用真实班次、实际确认和专家标签评估。
