"use client";

import { useRef, useState, type FormEvent, type RefObject } from "react";
import type { DashboardPreview } from "../../lib/dashboardPreview";
import { captureTitleLimit, quickCaptureTitle } from "../../lib/quickCapture";
import type { Project } from "../../types/dashboard";
import { useLocale } from "../providers/LocaleProvider";
import { Icon } from "../ui/Icon";
import styles from "./QuickCapturePanel.module.css";

const emptyDraft = { title: "", projectId: "" };
type Submission = {
  preview: DashboardPreview;
  status: "pending" | "success" | "error";
};

export function QuickCapturePanel({
  preview,
  live = false,
  projects,
  inputRef,
  onCapture,
  onClose,
}: {
  preview: DashboardPreview;
  live?: boolean;
  projects: Project[];
  inputRef: RefObject<HTMLInputElement | null>;
  onCapture: (title: string, projectId?: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const [drafts, setDrafts] = useState({ populated: emptyDraft, empty: emptyDraft });
  const [submission, setSubmission] = useState<Submission | null>(null);
  const composing = useRef(false);
  const inFlight = useRef(false);
  const draft = drafts[preview];
  const title = quickCaptureTitle(draft.title);
  const pending = submission?.status === "pending";
  const result = submission?.preview === preview ? submission.status : null;

  function updateDraft(patch: Partial<typeof emptyDraft>) {
    setDrafts((previous) => ({
      ...previous,
      [preview]: { ...previous[preview], ...patch },
    }));
    setSubmission(null);
  }

  function discardDraft() {
    updateDraft(emptyDraft);
    inputRef.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title || composing.current || inFlight.current) return;

    const form = event.currentTarget;
    inFlight.current = true;
    setSubmission({ preview, status: "pending" });
    try {
      await onCapture(title, draft.projectId || undefined);
      setDrafts((previous) => ({ ...previous, [preview]: emptyDraft }));
      setSubmission({ preview, status: "success" });
    } catch {
      setSubmission({ preview, status: "error" });
    } finally {
      inFlight.current = false;
      if (!form.closest("[inert]") &&
          (form.contains(document.activeElement) || document.activeElement === document.body)) {
        inputRef.current?.focus();
      }
    }
  }

  return (
    <aside id="quick-capture-panel" className={styles.panel} aria-labelledby="capture-heading">
      <header className={styles.heading}>
        <h2 id="capture-heading">{t("Quick capture")}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label={t("Close quick capture")}
          onClick={onClose}
        >
          <Icon name="close" size={18} />
        </button>
      </header>
      <form className={styles.form} aria-busy={pending} onSubmit={submit}>
        <div className={styles.field}>
          <label htmlFor="quick-capture">{t("Task title")}</label>
          <input
            ref={inputRef}
            id="quick-capture"
            value={draft.title}
            onChange={(event) => updateDraft({ title: event.target.value })}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; }}
            placeholder={t("Capture a task or follow-up…")}
            maxLength={captureTitleLimit}
            autoComplete="off"
            readOnly={pending}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="capture-project">{t("Project")}</label>
          <select
            id="capture-project"
            value={draft.projectId}
            onChange={(event) => updateDraft({ projectId: event.target.value })}
            disabled={pending || projects.length === 0}
          >
            <option value="">{t("No project")}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.actions}>
          <button type="submit" className="button button-primary" disabled={pending || !title}>
            {pending ? t("Capturing…") : t("Capture")}
            {!pending && <Icon name="arrow" size={15} />}
          </button>
          <button
            type="button"
            className={styles.discard}
            disabled={pending || (!draft.title && !draft.projectId)}
            onClick={discardDraft}
          >
            {t("Discard draft")}
          </button>
        </div>
        {result === "success" && (
          <p className={styles.success} aria-hidden="true">
            <Icon name="check" size={15} />
            {t(live ? "Task added." : "Captured for this session.")}
          </p>
        )}
        {result === "error" && (
          <p className={styles.error} role="alert">
            {t("Could not capture the task. Try again.")}
          </p>
        )}
      </form>
    </aside>
  );
}
