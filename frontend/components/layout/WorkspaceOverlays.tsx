"use client";

import { attentionDetail } from "../../lib/dashboard";

import type { ItemDetail } from "../../types/dashboard";
import { useLocale } from "../providers/LocaleProvider";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { EventDialog } from "../calendar/EventDialog";
import { SearchDialog } from "../search/SearchDialog";
import { TaskDialog } from "../tasks/TaskDialog";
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
    attention,
    completedIds,
    activeProjects,
    workspacePeople,
    events,
    tasks,
    sessionUserId,
    calendarWarnings,
    alerts,
    alertCount,
    alertLabel,
    detail,
    openDetail,
    closeDetail,
    openTask,
    form,
    openTaskForm,
    openEventForm,
    closeForm,
    saveTask,
    saveEvent, referenceDate: workspaceDate, formError, saving,
    deleteEvent,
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
          items={attention}
          completedIds={completedIds}
          projects={activeProjects}
          timelineItems={events}
          tasks={tasks}
          onClose={onClosePanel}
          onSelect={selectDetail}
        />
      )}
      {panel === "notifications" && (
        <Dialog title={t("Attention")} onClose={onClosePanel}>
          <div className="notification-list">
            {calendarWarnings.map((item) => (
              <button
                className="search-result"
                key={item.id}
                onClick={() => selectDetail(attentionDetail(item, locale))}
              >
                <span>
                  <small className="status-calendar">{text(item.label)}</small>
                  <strong>{item.title}</strong>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
            {alerts.map((alert) => (
              <button
                className="search-result"
                key={alert.task.id}
                onClick={() => {
                  onClosePanel();
                  openTask(alert.task);
                }}
              >
                <span>
                  <small
                    className={
                      alert.reason === "overdue"
                        ? "status-overdue"
                        : alert.reason === "follow-up"
                          ? "status-follow-up"
                          : "status-capture"
                    }
                  >
                    {alertLabel(alert)}
                  </small>
                  <strong>{alert.task.title}</strong>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
            {alertCount === 0 && (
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
          {detail.eventId && (
            <div className="dialog-actions">
              <span />
              <button
                className="button"
                onClick={() => {
                  const event = events.find((item) => item.id === detail.eventId);
                  closeDetail();
                  if (event) openEventForm(event);
                }}
              >
                {t("Edit")}
              </button>
            </div>
          )}
          {detail.attentionId && (
            <div className="dialog-actions">
              <span>
                {t(isDone(detail.attentionId) ? "Resolved" : "Open")}
              </span>
              {tasks.some((task) => task.id === detail.attentionId) && (
                <button
                  className="button"
                  onClick={() => {
                    const task = tasks.find(
                      (item) => item.id === detail.attentionId,
                    );
                    closeDetail();
                    if (task) openTaskForm(task);
                  }}
                >
                  {t("Edit")}
                </button>
              )}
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
      {form?.kind === "task" && (
        <TaskDialog
          task={form.task}
          people={workspacePeople}
          projects={activeProjects}
          events={events}
          milestones={tasks.filter(
            (task) => task.milestone && task.id !== form.task?.id,
          )}
          me={sessionUserId}
          today={workspaceDate}
          defaultDueDate={form.dueDate}
          onSave={saveTask}
          saving={saving}
          error={formError}
          onClose={closeForm}
        />
      )}
      {form?.kind === "event" && (
        <EventDialog
          event={form.event}
          defaultDate={form.date}
          me={sessionUserId}
          people={workspacePeople}
          projects={activeProjects}
          onSave={saveEvent}
          saving={saving}
          error={formError}
          onDelete={deleteEvent}
          onClose={closeForm}
        />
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
