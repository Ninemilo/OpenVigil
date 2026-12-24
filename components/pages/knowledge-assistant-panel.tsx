"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { BookOpen, ChevronRight, LoaderCircle, Send, ShieldAlert, Sparkles } from "lucide-react";
import { StatusBadge } from "@/components/data-display/status-badge";
import { Button } from "@/components/ui/primitives";
import { apiPost } from "@/lib/api-client";
import {
  DEFAULT_KNOWLEDGE_QUESTION,
  type KnowledgeAssistantAnswer,
  type SourceCitation,
} from "@/lib/knowledge-assistant";
import { knowledgeSourceLocation } from "@/lib/knowledge-source";
import { featuredMission } from "@/lib/operations-data";
import styles from "./knowledge-base-page.module.css";

interface AssistantSuccessEnvelope {
  readonly ok: true;
  readonly data: { readonly answer: KnowledgeAssistantAnswer };
  readonly error: null;
  readonly meta: {
    readonly deterministic: boolean;
    readonly retrievalMode:
      | "deterministic-d1-passage-retrieval"
      | "fixture-passage-fallback"
      | "production-pgvector-neo4j-hybrid";
    readonly realEmbedding: boolean;
  };
}

function isAssistantSuccess(value: unknown): value is AssistantSuccessEnvelope {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const envelope = value as Partial<AssistantSuccessEnvelope>;
  return (
    envelope.ok === true &&
    envelope.error === null &&
    typeof envelope.data?.answer?.answer?.summary === "string" &&
    Array.isArray(envelope.data.answer.answer.findings) &&
    Array.isArray(envelope.data.answer.citations) &&
    typeof envelope.meta?.deterministic === "boolean" &&
    typeof envelope.meta.realEmbedding === "boolean"
  );
}

function CitationButton({
  citation,
  onOpen,
}: {
  readonly citation: SourceCitation;
  readonly onOpen: (citation: SourceCitation) => void;
}) {
  return (
    <article className={styles.citation}>
      <button type="button" onClick={() => onOpen(citation)}>
        <span>
          {citation.docId} ·{" "}
          {knowledgeSourceLocation({
            page_number: citation.page,
            native_locator: citation.nativeLocator ?? {},
          })}
        </span>
        <span>{citation.title}</span>
        <span className={styles.srOnly}>打开来源</span>
      </button>
      {citation.summary ? (
        <details>
          <summary>
            摘录 <ChevronRight size={12} />
          </summary>
          <p>{citation.summary}</p>
        </details>
      ) : null}
    </article>
  );
}

function Finding({ finding }: { finding: KnowledgeAssistantAnswer["answer"]["findings"][number] }) {
  const references = [...finding.evidenceIds, ...finding.passageIds];
  return (
    <article className={styles.finding}>
      <strong>
        {finding.label} · {finding.value}
      </strong>
      <p>{finding.interpretation}</p>
      <small>
        {references.length
          ? references.map((reference, index) => (
              <span key={reference}>
                {index > 0 ? "\u00a0· " : ""}
                {reference}
              </span>
            ))
          : "无可追溯段落"}
      </small>
    </article>
  );
}

export function KnowledgeAssistantPanel({
  runtimeMode,
  openCitation,
}: {
  readonly runtimeMode: "demo" | "production";
  readonly openCitation: (citation: SourceCitation) => void;
}) {
  const [question, setQuestion] = useState(
    runtimeMode === "production"
      ? "当前知识库有哪些已验证的维护证据？"
      : DEFAULT_KNOWLEDGE_QUESTION,
  );
  const [answer, setAnswer] = useState<KnowledgeAssistantAnswer | null>(null);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const didAskDefault = useRef(false);
  const askQuestion = useCallback(
    async (value: string) => {
      const normalized = value.trim();
      if (!normalized) {
        setAssistantError("请输入问题后再检索。");
        return;
      }
      setAssistantLoading(true);
      setAssistantError(null);
      try {
        const payload: unknown = await apiPost("/api/knowledge-assistant", {
          question: normalized,
          turbineId: runtimeMode === "demo" ? featuredMission.turbineId : "",
          missionId: runtimeMode === "demo" ? featuredMission.id : "",
        });
        if (!isAssistantSuccess(payload)) throw new Error("知识助手返回了无效响应。");
        setAnswer(payload.data.answer);
      } catch (error) {
        setAssistantError(error instanceof Error ? error.message : "知识检索失败，请稍后重试。");
      } finally {
        setAssistantLoading(false);
      }
    },
    [runtimeMode],
  );

  useEffect(() => {
    if (didAskDefault.current) return;
    didAskDefault.current = true;
    void askQuestion(question);
  }, [askQuestion, question]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!assistantLoading) void askQuestion(question);
  };
  const production = runtimeMode === "production";
  const findings = answer?.answer.findings ?? [];
  // Show trend and fault evidence together when both were retrieved for the demo diagnosis.
  const diagnosticPair = production
    ? []
    : findings.filter(({ label }) => label === "振动趋势" || label === "故障特征");
  const highlights = diagnosticPair.length === 2 ? diagnosticPair : findings.slice(0, 2);
  const otherFindings = findings.filter((finding) => !highlights.includes(finding));

  return (
    <aside className={`card ${styles.assistantPanel}`} aria-label="知识助手">
      <header className={styles.assistantHeader}>
        <BookOpen size={16} aria-hidden="true" />
        <div>
          <h2>知识助手 · 带来源的回答</h2>
          <p>Passage 级可追溯引用问答</p>
        </div>
        <StatusBadge
          value={production ? "hybrid" : "demo"}
          label={production ? "混合检索" : "确定性检索"}
          tone="info"
        />
      </header>

      <form className={styles.questionForm} onSubmit={onSubmit}>
        <label className={styles.srOnly} htmlFor="knowledge-question">
          {production ? "向知识库提问" : "向 WT-023 知识域提问"}
        </label>
        <textarea
          id="knowledge-question"
          maxLength={500}
          rows={1}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <Button
          aria-label="发送问题"
          loading={assistantLoading}
          size="icon"
          type="submit"
          variant="primary"
        >
          <Send size={14} />
        </Button>
      </form>

      {assistantError ? (
        <div className={styles.assistantError} role="alert">
          <ShieldAlert size={16} />
          <span>
            <strong>检索失败</strong>
            <small>{assistantError}</small>
          </span>
        </div>
      ) : null}

      {assistantLoading && !answer ? (
        <div className={styles.loadingAnswer} aria-live="polite">
          <LoaderCircle className="spin" size={18} />
          {production ? "正在检索授权范围内的知识文档…" : "正在检索演示知识目录…"}
        </div>
      ) : null}

      {answer ? (
        <div className={styles.answer} aria-live="polite">
          <section className={styles.answerSummary}>
            <strong>
              <Sparkles size={14} /> 结构化回答 · 针对“{answer.question}”
            </strong>
            <h3>{answer.answer.headline}</h3>
            <p>{answer.answer.summary}</p>
          </section>

          {highlights.map((finding, index) => (
            <Finding key={index} finding={finding} />
          ))}
          {otherFindings.length > 0 && (
            <details className={styles.moreFindings} key={answer.responseId}>
              <summary>
                更多分析 · {otherFindings.length} 项 <ChevronRight size={13} />
              </summary>
              {otherFindings.map((finding, index) => (
                <Finding key={index} finding={finding} />
              ))}
            </details>
          )}

          <section className={styles.sources}>
            <div>
              <strong>来源引用定位</strong>
              <small>{answer.citations.length} 个可追溯来源</small>
            </div>
            {answer.citations.map((citation) => (
              <CitationButton key={citation.passageId} citation={citation} onOpen={openCitation} />
            ))}
          </section>

          <section className={styles.conclusion}>
            <header>
              <strong>结论与边界</strong>
              <span>
                {production ? "首条引用得分" : "置信度"} {answer.answer.confidencePercent}%
              </span>
            </header>
            <p>{answer.answer.conclusion}</p>
          </section>
          <div className={styles.disclaimer}>
            <ShieldAlert size={14} />
            <p>{answer.disclaimer}</p>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
