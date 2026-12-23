import { CanvasContextMenu, MenuSection } from "./CanvasContextMenu";
import { t as tr } from "./i18n";
import { CalendarDays, Plus } from "./icons";
import {
  formatFullDate,
  SCHEDULE_ITEM_KINDS,
  SCHEDULE_KIND_LABELS,
  scheduleKindBadgeChar,
  type ScheduleItemKind,
} from "./scheduleData";

export function ScheduleCellContextMenu({
  dateIso,
  x,
  y,
  lang,
  onAddKind,
  onNewSchedule,
  onOpenDayModal,
}: {
  dateIso: string;
  x: number;
  y: number;
  lang: "zh-CN" | "en-US";
  onAddKind: (kind: ScheduleItemKind) => void;
  onNewSchedule: () => void;
  onOpenDayModal: () => void;
}) {
  return (
    <CanvasContextMenu x={x} y={y}>
      <div className="schedule-cell-menu" data-date={dateIso}>
        <div className="schedule-cell-menu-header">
          <CalendarDays size={13} aria-hidden="true" />
          <span>{formatFullDate(dateIso, lang)}</span>
        </div>
        <MenuSection label={tr("快捷添加")}>
          <div className="schedule-cell-menu-heading" aria-hidden="true">
            {tr("快捷添加")}
          </div>
          {SCHEDULE_ITEM_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              className="schedule-preset-direct-btn"
              data-preset={kind}
              role="menuitem"
              onClick={() => onAddKind(kind)}
            >
              <span
                className="schedule-kind-badge"
                data-kind={kind}
                aria-hidden="true"
              >
                {scheduleKindBadgeChar(kind, lang)}
              </span>
              <span>{tr(SCHEDULE_KIND_LABELS[kind])}</span>
            </button>
          ))}
        </MenuSection>

        <MenuSection label={tr("日程操作")}>
          <button type="button" role="menuitem" onClick={onNewSchedule}>
            <Plus size={14} aria-hidden="true" />
            <span>{tr("新建日程")}</span>
          </button>
          <button type="button" role="menuitem" onClick={onOpenDayModal}>
            <CalendarDays size={14} aria-hidden="true" />
            <span>{tr("查看当日日程")}</span>
          </button>
        </MenuSection>
      </div>
    </CanvasContextMenu>
  );
}
