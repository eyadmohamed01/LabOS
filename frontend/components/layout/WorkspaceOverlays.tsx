"use client";

import { attentionDetail } from "../../lib/dashboard";
import type { ItemDetail } from "../../types/dashboard";
import { useLocale } from "../providers/LocaleProvider";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { SearchDialog } from "../search/SearchDialog";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { ProjectLabel } from "../ui/Primitives";

export function WorkspaceOverlays({
  panel,
  onClosePanel,
}: {
  panel: "search" | "notifications" | null;
  onClosePanel: () => void;
}) {
  const { locale, t, text } = useLocale();
  const {
    items,
    completedIds,
    activeProjects,
    schedule,
    tasks,
    unresolvedCount,
    detail,
    openDetail,
    closeDetail,
    toggleItem,
    isDone,
    notice,
    undoNotice,
    dismissNotice,
  } = useWorkspace();

  function selectDetail(next: ItemDetail) {
    onClosePanel();
    openDetail(next);
  }

  return (
    <>
      {panel === "search" && (
        <SearchDialog
          items={items}
          completedIds={completedIds}
          projects={activeProjects}
          timelineItems={schedule}
          tasks={tasks}
          onClose={onClosePanel}
          onSelect={selectDetail}
        />
      )}
      {panel === "notifications" && (
        <Dialog title={t("Attention")} onClose={onClosePanel}>
          <div className="notification-list">
            {items
              .filter((item) => !completedIds.has(item.id))
              .map((item) => (
                <button
                  className="search-result"
                  key={item.id}
                  onClick={() => selectDetail(attentionDetail(item, locale))}
                >
                  <span>
                    <small className={`status-${item.kind}`}>
                      {text(item.label)}
                    </small>
                    <strong>{item.title}</strong>
                  </span>
                  <Icon name="chevron" size={16} />
                </button>
              ))}
            {unresolvedCount === 0 && (
              <p className="detail-description">
                {t("No open attention items.")}
              </p>
            )}
          </div>
        </Dialog>
      )}
      {detail && (
        <Dialog
          title={detail.title}
          eyebrow={text(detail.eyebrow)}
          onClose={closeDetail}
        >
          {detail.projectId && (
            <div className="detail-project">
              <ProjectLabel projectId={detail.projectId} />
            </div>
          )}
          <p className="detail-description">{text(detail.description)}</p>
          <dl className="detail-facts">
            {detail.facts.map((fact) => (
              <div key={fact.label}>
                <dt>{text(fact.label)}</dt>
                <dd>{text(fact.value)}</dd>
              </div>
            ))}
          </dl>
          {detail.attentionId && (
            <div className="dialog-actions">
              <span>
                {t(isDone(detail.attentionId) ? "Resolved" : "Open")}
              </span>
              <button
                className="button button-primary"
                onClick={() => {
                  if (detail.attentionId) void toggleItem(detail.attentionId);
                  closeDetail();
                }}
              >
                <Icon name="check" size={16} />
                {t(
                  isDone(detail.attentionId)
                    ? "Reopen item"
                    : "Mark resolved",
                )}
              </button>
            </div>
          )}
        </Dialog>
      )}
      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {notice && (
          <div className="toast">
            <span className="toast-check">
              <Icon name="check" size={17} />
            </span>
            <span>{text(notice.message)}</span>
            {(notice.undoId || notice.restore) && (
              <button
                onClick={undoNotice}
              >
                {t("Undo")}
              </button>
            )}
            <button
              className="icon-button"
              aria-label={t("Dismiss notification")}
              onClick={dismissNotice}
            >
              <Icon name="close" size={15} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
