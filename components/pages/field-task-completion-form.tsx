import { useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import {
  hasFieldOriginal,
  sha256Hex,
  type FieldEvidenceEntry,
  type FieldEvidenceInput,
} from "@/lib/field-evidence-store";
import type { WorkOrderTask } from "@/lib/types";
import { asText } from "@/lib/utils";
import { storageMessage } from "./field-evidence-support";
import {
  FIELD_ARTIFACT_ACCEPT,
  MAX_FIELD_ARTIFACT_BYTES,
  fieldContentType,
  recordValue,
  type SchemaProperty,
} from "./work-order-support";
import styles from "./field-task-evidence.module.css";

export function FieldTaskCompletionForm({
  task,
  draft,
  online,
  onSave,
  onDiscard,
}: {
  task: WorkOrderTask;
  draft: FieldEvidenceEntry | undefined;
  online: boolean;
  onSave: (input: FieldEvidenceInput, submit: boolean, original?: ArrayBuffer) => Promise<void>;
  onDiscard?: () => void;
}) {
  const schema = recordValue(task.measurementSchema);
  const properties = recordValue(schema.properties);
  const required = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter((value): value is string => typeof value === "string")
      : [],
  );
  const initialMeasurement = Object.fromEntries(
    Object.entries(properties)
      .map(([name, value]) => [name, recordValue(value).const] as const)
      .filter((entry) => entry[1] !== undefined),
  );
  const [measurement, setMeasurement] = useState<Record<string, unknown>>(
    draft?.input?.measurement ?? initialMeasurement,
  );
  const [result, setResult] = useState(draft?.input?.result ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const draftInput = draft?.input;
  const hasSavedOriginal = hasFieldOriginal(draftInput);

  const updateMeasurement = (name: string, raw: string, property: SchemaProperty) => {
    setMeasurement((current) => {
      const next = { ...current };
      if (raw === "") {
        delete next[name];
        return next;
      }
      next[name] =
        property.type === "number" || property.type === "integer"
          ? Number(raw)
          : property.type === "boolean"
            ? raw === "true"
            : raw;
      return next;
    });
  };

  const submit = async (complete: boolean) => {
    if (inFlight.current) return;
    setError(null);
    const hasArtifact = Boolean(file) || hasSavedOriginal;
    if (complete && !hasArtifact) {
      setError("请选择现场证据文件。");
      return;
    }
    const artifactSize =
      file?.size ?? draftInput?.originalByteLength ?? draftInput?.file?.size ?? 0;
    if (hasArtifact && (artifactSize <= 0 || artifactSize > MAX_FIELD_ARTIFACT_BYTES)) {
      setError("现场证据文件必须在 1 Byte 到 50 MiB 之间。");
      return;
    }
    const contentType = (file ? fieldContentType(file) : draftInput?.contentType) ?? "";
    if (hasArtifact && !contentType) {
      setError("仅支持 JSON、PDF、JPEG、PNG、TXT 或 MP4 证据文件。");
      return;
    }
    const missing = [...required].filter(
      (name) => measurement[name] === undefined || measurement[name] === "",
    );
    if (complete && missing.length) {
      setError(`请填写必填测量字段：${missing.join("、")}。`);
      return;
    }
    const completionResult = result.trim();
    if (complete) {
      if (!Object.keys(measurement).length) {
        setError("请至少填写一项测量值。");
        return;
      }
      const resultLength = [...completionResult].length;
      if (resultLength < 3 || resultLength > 4000) {
        setError("现场结论须包含 3 至 4,000 个字符。");
        return;
      }
    }

    inFlight.current = true;
    setSubmitting(true);
    try {
      const original = file ? await file.arrayBuffer() : undefined;
      const digest = original ? await sha256Hex(original) : (draftInput?.digest ?? "");
      await onSave(
        {
          result: complete ? completionResult : result,
          measurement,
          digest,
          contentType,
          fileName: file?.name ?? draftInput?.fileName ?? "",
          file: original ? null : (draftInput?.file ?? null),
          originalByteLength: original?.byteLength ?? draftInput?.originalByteLength,
        },
        complete,
        original,
      );
    } catch (reason) {
      setError(
        reason instanceof DOMException
          ? storageMessage(reason)
          : reason instanceof Error
            ? reason.message
            : storageMessage(reason),
      );
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form
      className="field-evidence-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(true);
      }}
    >
      <div className="field-evidence-form__heading">
        <span>
          <ShieldCheck size={14} /> 当前可执行任务
        </span>
        <small className="mono">{task.schemaVersion ?? "schema-unversioned"}</small>
      </div>
      <strong>
        {task.sequence}. {task.title}
      </strong>
      <fieldset className={`field-evidence-form__fields ${styles.fields}`} disabled={submitting}>
        {Object.entries(properties).map(([name, rawProperty]) => {
          const property = recordValue(rawProperty);
          const label = typeof property.title === "string" ? property.title : name;
          const enumValues = Array.isArray(property.enum) ? property.enum : null;
          const constant = property.const;
          return (
            <label key={name}>
              <span>
                {label} {required.has(name) ? "*" : ""}
              </span>
              {constant !== undefined ? (
                <input value={asText(constant)} readOnly aria-readonly="true" />
              ) : enumValues ? (
                <select
                  value={asText(measurement[name])}
                  onChange={(event) => updateMeasurement(name, event.target.value, property)}
                  required={required.has(name)}
                >
                  <option value="">请选择</option>
                  {enumValues.map((value) => (
                    <option key={String(value)} value={String(value)}>
                      {String(value)}
                    </option>
                  ))}
                </select>
              ) : property.type === "boolean" ? (
                <select
                  value={asText(measurement[name])}
                  onChange={(event) => updateMeasurement(name, event.target.value, property)}
                  required={required.has(name)}
                >
                  <option value="">请选择</option>
                  <option value="true">是</option>
                  <option value="false">否</option>
                </select>
              ) : (
                <input
                  type={
                    property.type === "number" || property.type === "integer" ? "number" : "text"
                  }
                  step={
                    property.type === "integer" ? 1 : property.type === "number" ? "any" : undefined
                  }
                  min={typeof property.minimum === "number" ? property.minimum : undefined}
                  max={typeof property.maximum === "number" ? property.maximum : undefined}
                  value={asText(measurement[name])}
                  onChange={(event) => updateMeasurement(name, event.target.value, property)}
                  required={required.has(name)}
                />
              )}
              {typeof property.description === "string" ? (
                <small>{property.description}</small>
              ) : null}
            </label>
          );
        })}
        <label>
          <span>现场结论 *</span>
          <textarea
            rows={3}
            value={result}
            onChange={(event) => setResult(event.target.value)}
            placeholder="记录检查、测量和处置结论"
            required
          />
        </label>
        <label>
          <span>不可变现场证据 *</span>
          <input
            type="file"
            accept={FIELD_ARTIFACT_ACCEPT}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            required={!hasSavedOriginal}
          />
          <small>上传后由后端重新计算 SHA-256；最大 50 MiB。</small>
          {hasSavedOriginal && !file ? <small>本机原件 · {draftInput?.fileName}</small> : null}
        </label>
      </fieldset>
      {error || draft?.issue ? (
        <p className="field-evidence-form__error" role="alert">
          {error ?? draft?.issue?.message}
        </p>
      ) : null}
      {draft ? <p role="status">草稿已保存在此设备，同一账号可在重新打开工单后继续。</p> : null}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={submitting}>
          <ShieldCheck size={14} />
          {submitting ? "正在保存…" : online ? "上传证据并完成任务" : "保存并等待联网"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={submitting}
          onClick={() => void submit(false)}
        >
          保存草稿
        </Button>
        {onDiscard ? (
          <Button type="button" variant="secondary" disabled={submitting} onClick={onDiscard}>
            删除本机草稿
          </Button>
        ) : null}
      </div>
    </form>
  );
}
