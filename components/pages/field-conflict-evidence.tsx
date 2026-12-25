import { Fragment, useEffect, useState } from "react";
import { Button } from "@/components/ui/primitives";
import {
  hasFieldOriginal,
  readFieldOriginal,
  type FieldEvidenceInput,
  type FieldEvidenceKey,
} from "@/lib/field-evidence-store";
import type { WorkOrderTask } from "@/lib/types";
import { asText } from "@/lib/utils";
import { releaseDownloadUrl } from "./field-evidence-support";
import { recordValue } from "./work-order-support";
import styles from "./field-task-evidence.module.css";

export function FieldConflictEvidence({
  fieldKey,
  input,
  task,
  schemaVersion,
  onCompact,
}: {
  fieldKey: FieldEvidenceKey;
  input: FieldEvidenceInput;
  task: WorkOrderTask;
  schemaVersion: string;
  onCompact: () => Promise<void>;
}) {
  const [compacting, setCompacting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [download, setDownload] = useState<{ input: FieldEvidenceInput; url: string | null }>();
  const properties =
    schemaVersion === task.schemaVersion
      ? recordValue(recordValue(task.measurementSchema).properties)
      : {};
  useEffect(() => {
    if (!reviewOpen || !hasFieldOriginal(input)) return;
    let closed = false;
    let url: string | undefined;
    void readFieldOriginal(fieldKey, input)
      .then((file) => {
        if (closed) return;
        if (file) url = URL.createObjectURL(file);
        setDownload({ input, url: url ?? null });
      })
      .catch(() => {
        if (!closed) setDownload({ input, url: null });
      });
    return () => {
      closed = true;
      if (url) releaseDownloadUrl(url);
    };
  }, [fieldKey, input, reviewOpen]);
  const compact = async () => {
    if (!window.confirm("清理本机原件、测量值和现场结论？工单仍会保留冲突状态。")) return;
    setCompacting(true);
    try {
      await onCompact();
    } finally {
      setCompacting(false);
    }
  };
  return (
    <details
      className={styles.conflictReview}
      onToggle={(event) => {
        const open = event.currentTarget.open;
        setReviewOpen(open);
        if (!open) setDownload(undefined);
      }}
    >
      <summary>核对本机记录</summary>
      <p>本机原件和测量值已保留，此记录不会再次发送。</p>
      <dl>
        <dt>测量版本</dt>
        <dd>{schemaVersion}</dd>
        {Object.entries(input.measurement).map(([name, value]) => (
          <Fragment key={name}>
            <dt>{asText(recordValue(properties[name]).title, name)}</dt>
            <dd>{asText(value, JSON.stringify(value))}</dd>
          </Fragment>
        ))}
        <dt>现场结论</dt>
        <dd>{input.result}</dd>
        <dt>本机原件</dt>
        <dd>{input.fileName}</dd>
      </dl>
      <div className={styles.actions}>
        {download?.input === input && download.url && !compacting ? (
          <a
            href={download.url}
            className="button button--secondary button--md"
            download={input.fileName}
          >
            <span className="button__content">下载本机原件</span>
          </a>
        ) : null}
        <Button type="button" variant="danger" loading={compacting} onClick={() => void compact()}>
          清理本机副本
        </Button>
      </div>
      {download?.input === input && download.url === null ? (
        <p role="alert">无法读取与本次提交匹配的本机原件。</p>
      ) : null}
    </details>
  );
}
