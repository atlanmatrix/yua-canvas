import type { LucideIcon } from "lucide-react";
import {
  Bell,
  CalendarOff,
  CalendarSync,
  ClockPlus,
  ListTodo,
  NotebookPen,
  Plane,
  ReceiptText,
  Users,
} from "../../shared/icons";
import { t as tr } from "../../shared/i18n";
import { SCHEDULE_KIND_LABELS, type ScheduleItemKind } from "./scheduleData";

export const SCHEDULE_KIND_ICONS: Record<ScheduleItemKind, LucideIcon> = {
  reminder: Bell,
  record: NotebookPen,
  todo: ListTodo,
  overtime: ClockPlus,
  leave: CalendarOff,
  "comp-leave": CalendarSync,
  meeting: Users,
  reimbursement: ReceiptText,
  trip: Plane,
};

export const SCHEDULE_KIND_ICON_NAMES: Record<ScheduleItemKind, string> = {
  reminder: "bell",
  record: "notebook-pen",
  todo: "list-todo",
  overtime: "clock-plus",
  leave: "calendar-off",
  "comp-leave": "calendar-sync",
  meeting: "users",
  reimbursement: "receipt-text",
  trip: "plane",
};

export function ScheduleKindBadge({
  kind,
  showTitle = false,
}: {
  kind: ScheduleItemKind;
  showTitle?: boolean;
}) {
  const Icon = SCHEDULE_KIND_ICONS[kind];
  return (
    <span
      className="schedule-kind-badge"
      data-kind={kind}
      data-icon={SCHEDULE_KIND_ICON_NAMES[kind]}
      title={showTitle ? tr(SCHEDULE_KIND_LABELS[kind]) : undefined}
      aria-hidden="true"
    >
      <Icon strokeWidth={2} aria-hidden="true" />
    </span>
  );
}
