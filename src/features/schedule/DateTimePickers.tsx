import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { ChevronsLeft, ChevronsRight, Clock } from "../../shared/icons";
import { CalendarDays, ChevronLeft, ChevronRight } from "../../shared/icons";
import { locale, t as tr, usePreferences } from "../../shared/i18n";
import {
  formatClockTime,
  formatIsoDate,
  formatIsoMonth,
  formatMonthHeading,
  isValidIsoDate,
  monthGridDays,
  parseEndMinutes,
  parseStartMinutes,
  shiftIsoMonth,
} from "./scheduleData";

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) =>
  String(i).padStart(2, "0"),
);
const QUICK_TIME_RANGES = [
  "全天",
  "09:00-10:00",
  "14:00-15:00",
  "19:00-20:00",
] as const;

const QUICK_SINGLE_TIMES = [
  "09:00",
  "10:00",
  "14:00",
  "15:00",
  "16:00",
] as const;

function useFloatingPosition(
  open: boolean,
  anchorRef: React.RefObject<HTMLElement | null>,
  desiredWidth: number,
  desiredHeight: number,
) {
  const [style, setStyle] = useState<CSSProperties | undefined>();

  useLayoutEffect(() => {
    if (!open) {
      setStyle(undefined);
      return;
    }
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 8;
      const gap = 6;
      const width = Math.min(desiredWidth, vw - margin * 2);
      const spaceBelow = vh - rect.bottom - margin - gap;
      const spaceAbove = rect.top - margin - gap;
      const openAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
      const left = Math.max(margin, Math.min(rect.left, vw - width - margin));
      setStyle(
        openAbove
          ? {
              position: "fixed",
              left,
              bottom: vh - rect.top + gap,
              width,
              maxHeight: Math.max(180, spaceAbove),
            }
          : {
              position: "fixed",
              left,
              top: rect.bottom + gap,
              width,
              maxHeight: Math.max(180, spaceBelow),
            },
      );
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, anchorRef, desiredWidth, desiredHeight]);

  return style;
}

/** Platform-styled custom Date Picker (editable YYYY-MM-DD + floating calendar popover). */
export function DatePickerField({
  label,
  ariaLabel,
  value,
  onChange,
  placement = "popover",
  compact = false,
  required = false,
  allowEmpty = false,
  placeholder = "YYYY-MM-DD",
  className,
}: {
  label?: string;
  ariaLabel?: string;
  value: string;
  onChange: (dateIso: string) => void;
  placement?: "popover" | "portal";
  compact?: boolean;
  required?: boolean;
  allowEmpty?: boolean;
  placeholder?: string;
  className?: string;
}) {
  usePreferences();
  const lang = locale();
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const controlRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const todayIso = formatIsoDate(new Date());
  const hasValidValue = isValidIsoDate(value);
  const validValue = hasValidValue ? value : allowEmpty ? "" : todayIso;
  const calendarAnchor = hasValidValue ? value : todayIso;
  const [draftText, setDraftText] = useState(validValue);
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(() => calendarAnchor.slice(0, 7));

  useEffect(() => {
    setDraftText(value);
    if (isValidIsoDate(value)) {
      setViewMonth(value.slice(0, 7));
    }
  }, [value]);

  const floatingStyle = useFloatingPosition(open, controlRef, 280, 316);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onOutside, true);
    return () => document.removeEventListener("pointerdown", onOutside, true);
  }, [open]);

  const cells = useMemo(() => monthGridDays(viewMonth), [viewMonth]);
  const monthHeading = useMemo(
    () => formatMonthHeading(viewMonth, lang),
    [viewMonth, lang],
  );
  const narrowWeekdays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        new Intl.DateTimeFormat(lang, { weekday: "narrow" }).format(
          new Date(2023, 11, 31 + i),
        ),
      ),
    [lang],
  );

  const pickDate = (dateIso: string) => {
    onChange(dateIso);
    setDraftText(dateIso);
    if (isValidIsoDate(dateIso)) {
      setViewMonth(dateIso.slice(0, 7));
    }
    setOpen(false);
    inputRef.current?.focus({ preventScroll: true });
  };

  const popover = open ? (
    <div
      ref={popoverRef}
      id={id + "-popover"}
      role="dialog"
      aria-label={tr("选择日期")}
      className="app-picker-popover app-date-popover"
      style={floatingStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          inputRef.current?.focus({ preventScroll: true });
        }
      }}
      onWheel={(e) => {
        if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      }}
    >
      <div className="app-date-popover-head">
        <button
          type="button"
          aria-label={tr("上一年")}
          title={tr("上一年")}
          onClick={() => setViewMonth((m) => shiftIsoMonth(m, -12))}
        >
          <ChevronsLeft size={14} />
        </button>
        <button
          type="button"
          aria-label={tr("上个月")}
          title={tr("上个月")}
          onClick={() => setViewMonth((m) => shiftIsoMonth(m, -1))}
        >
          <ChevronLeft size={15} />
        </button>
        <strong className="app-date-popover-month" aria-live="polite">
          {monthHeading}
        </strong>
        <button
          type="button"
          aria-label={tr("下个月")}
          title={tr("下个月")}
          onClick={() => setViewMonth((m) => shiftIsoMonth(m, 1))}
        >
          <ChevronRight size={15} />
        </button>
        <button
          type="button"
          aria-label={tr("下一年")}
          title={tr("下一年")}
          onClick={() => setViewMonth((m) => shiftIsoMonth(m, 12))}
        >
          <ChevronsRight size={14} />
        </button>
      </div>

      <div className="app-date-grid" role="grid" aria-label={tr("选择日期")}>
        {narrowWeekdays.map((wd, i) => (
          <span key={i} className="app-date-weekday" role="columnheader">
            {wd}
          </span>
        ))}
        {cells.map((cell) => (
          <button
            key={cell.date}
            type="button"
            role="gridcell"
            aria-label={cell.date}
            aria-selected={hasValidValue && cell.date === validValue}
            aria-current={cell.date === todayIso ? "date" : undefined}
            data-outside={!cell.inMonth ? "true" : undefined}
            onClick={() => pickDate(cell.date)}
          >
            {cell.day}
          </button>
        ))}
      </div>

      <div className="app-picker-popover-footer">
        <span className="app-picker-summary">
          {validValue || tr("不限")}
        </span>
        <div className="app-picker-footer-actions">
          {allowEmpty && validValue && (
            <button
              type="button"
              className="app-picker-today-btn"
              onClick={() => pickDate("")}
            >
              {tr("清空")}
            </button>
          )}
          <button
            type="button"
            className="app-picker-today-btn"
            onClick={() => {
              const nowToday = formatIsoDate(new Date());
              setViewMonth(formatIsoMonth(new Date()));
              pickDate(nowToday);
            }}
          >
            {tr("今天")}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div
      ref={rootRef}
      className={[
        "app-picker app-date-picker",
        compact ? "app-picker-compact" : "",
        className || "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {label && (
        <span id={id + "-label"} className="app-select-label">
          {label}
        </span>
      )}
      <div
        ref={controlRef}
        className="app-picker-control"
        data-open={open ? "true" : undefined}
      >
        <input
          ref={inputRef}
          type="text"
          className="app-picker-input"
          inputMode="numeric"
          aria-label={ariaLabel || label}
          placeholder={placeholder}
          maxLength={10}
          required={required}
          value={draftText}
          onChange={(e) => {
            const next = e.target.value;
            setDraftText(next);
            const clean = next.trim();
            if (allowEmpty && clean === "") {
              onChange("");
            } else if (isValidIsoDate(clean)) {
              onChange(clean);
              setViewMonth(clean.slice(0, 7));
            }
          }}
          onBlur={() => {
            const clean = draftText.trim();
            if (allowEmpty && clean === "") {
              setDraftText("");
              if (value !== "") onChange("");
            } else if (!isValidIsoDate(clean)) {
              setDraftText(validValue);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && !open) {
              e.preventDefault();
              setOpen(true);
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        <button
          type="button"
          className="app-picker-trigger"
          aria-label={tr("选择日期")}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? id + "-popover" : undefined}
          onClick={() => {
            if (!open && isValidIsoDate(calendarAnchor)) {
              setViewMonth(calendarAnchor.slice(0, 7));
            }
            setOpen((v) => !v);
          }}
        >
          <CalendarDays size={compact ? 14 : 15} />
        </button>
      </div>
      {placement === "portal" && typeof document !== "undefined"
        ? popover && createPortal(popover, document.body)
        : popover}
    </div>
  );
}

function splitMinutes(total?: number): { h: string; m: string } | null {
  if (total === undefined || total < 0) return null;
  const h = String(Math.floor(total / 60) % 24).padStart(2, "0");
  const m = String(total % 60).padStart(2, "0");
  return { h, m };
}

function addHourClamped(h: string, m: string): { h: string; m: string } {
  const total = Math.min(23 * 60 + 59, Number(h) * 60 + Number(m) + 60);
  return {
    h: String(Math.floor(total / 60)).padStart(2, "0"),
    m: String(total % 60).padStart(2, "0"),
  };
}

function subtractHourClamped(h: string, m: string): { h: string; m: string } {
  const total = Math.max(0, Number(h) * 60 + Number(m) - 60);
  return {
    h: String(Math.floor(total / 60)).padStart(2, "0"),
    m: String(total % 60).padStart(2, "0"),
  };
}

/** Platform-styled custom Time Range Picker (editable input + scrollable start/end hour & minute columns + presets). */
export function TimeRangePickerField({
  label,
  ariaLabel,
  value,
  onChange,
  placeholder,
  placement = "popover",
  compact = false,
  singleTime = false,
  className,
}: {
  label?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  placement?: "popover" | "portal";
  compact?: boolean;
  singleTime?: boolean;
  className?: string;
}) {
  usePreferences();
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const controlRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const floatingStyle = useFloatingPosition(
    open,
    controlRef,
    singleTime ? 200 : 326,
    320,
  );

  const startMins = parseStartMinutes(value);
  const endMins = singleTime ? undefined : parseEndMinutes(value);
  const isAllDay = !singleTime && startMins === -1;
  const startParts = splitMinutes(startMins);
  const endParts = splitMinutes(endMins);
  const isStartOnly = !singleTime && !!startParts && !endParts && !isAllDay;

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onOutside, true);
    return () => document.removeEventListener("pointerdown", onOutside, true);
  }, [open]);

  // Center active hour/minute buttons in each scrollable column when opened
  useEffect(() => {
    if (!open || !popoverRef.current) return;
    const activeButtons = popoverRef.current.querySelectorAll<HTMLElement>(
      '.app-time-col button[aria-selected="true"]',
    );
    activeButtons.forEach((btn) =>
      btn.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior }),
    );
  }, [open]);

  const setStart = (nextH: string, nextM: string) => {
    if (!singleTime && endParts) {
      onChange(`${nextH}:${nextM}-${endParts.h}:${endParts.m}`);
    } else {
      onChange(`${nextH}:${nextM}`);
    }
  };

  const setEnd = (nextH: string, nextM: string) => {
    const start = startParts || subtractHourClamped(nextH, nextM);
    onChange(`${start.h}:${start.m}-${nextH}:${nextM}`);
  };

  const allDayLabel = tr("全天");

  const popover = open ? (
    <div
      ref={popoverRef}
      id={id + "-popover"}
      role="dialog"
      aria-label={tr("选择时间")}
      className="app-picker-popover app-time-popover"
      data-single-time={singleTime ? "true" : undefined}
      style={floatingStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          inputRef.current?.focus({ preventScroll: true });
        }
      }}
      onWheel={(e) => {
        if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      }}
    >
      <div className="app-time-popover-top">
        <span className="app-time-preview">
          {singleTime
            ? startParts
              ? `${startParts.h}:${startParts.m}`
              : "--:--"
            : isAllDay
              ? allDayLabel
              : startParts && endParts
                ? `${startParts.h}:${startParts.m} — ${endParts.h}:${endParts.m}`
                : startParts
                  ? `${startParts.h}:${startParts.m}`
                  : "--:--"}
        </span>
        <div className="app-time-top-actions">
          {!singleTime && (
            <>
              <button
                type="button"
                className="app-time-mode-btn"
                data-active={isStartOnly ? "true" : undefined}
                aria-pressed={isStartOnly}
                onClick={() => {
                  if (isStartOnly && startParts) {
                    const end = addHourClamped(startParts.h, startParts.m);
                    onChange(`${startParts.h}:${startParts.m}-${end.h}:${end.m}`);
                  } else if (startParts) {
                    onChange(`${startParts.h}:${startParts.m}`);
                  } else {
                    onChange(formatClockTime(new Date()));
                  }
                }}
              >
                {tr("仅开始")}
              </button>
              <button
                type="button"
                className="app-time-mode-btn"
                data-active={isAllDay ? "true" : undefined}
                onClick={() => {
                  onChange(isAllDay ? "" : allDayLabel);
                  if (!isAllDay) setOpen(false);
                }}
              >
                {allDayLabel}
              </button>
            </>
          )}
          {value && (
            <button
              type="button"
              className="app-time-clear-btn"
              onClick={() => onChange("")}
            >
              {tr("清空")}
            </button>
          )}
        </div>
      </div>

      <div className="app-time-columns-wrap">
        <div className="app-time-side">
          <span className="app-time-side-label">{tr("开始时间")}</span>
          <div className="app-time-pair">
            <div
              className="app-time-col"
              role="listbox"
              aria-label={tr("开始小时")}
            >
              {HOURS.map((h) => (
                <button
                  key={h}
                  type="button"
                  role="option"
                  aria-selected={startParts?.h === h}
                  onClick={() => setStart(h, startParts?.m || "00")}
                >
                  {h}
                </button>
              ))}
            </div>
            <div
              className="app-time-col"
              role="listbox"
              aria-label={tr("开始分钟")}
            >
              {MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="option"
                  aria-selected={startParts?.m === m}
                  onClick={() => setStart(startParts?.h || "09", m)}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>

        {!singleTime && (
          <>
            <span className="app-time-sep" aria-hidden="true">
              —
            </span>

            <div className="app-time-side">
              <span className="app-time-side-label">{tr("结束时间（可选）")}</span>
              <div className="app-time-pair">
                <div
                  className="app-time-col"
                  role="listbox"
                  aria-label={tr("结束小时")}
                >
                  {HOURS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      role="option"
                      aria-selected={endParts?.h === h}
                      onClick={() => setEnd(h, endParts?.m || "00")}
                    >
                      {h}
                    </button>
                  ))}
                </div>
                <div
                  className="app-time-col"
                  role="listbox"
                  aria-label={tr("结束分钟")}
                >
                  {MINUTES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="option"
                      aria-selected={endParts?.m === m}
                      onClick={() => setEnd(endParts?.h || "10", m)}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="app-picker-popover-footer app-time-footer">
        <div
          className="app-time-presets"
          role="group"
          aria-label={tr("常用时间段")}
        >
          {(singleTime ? QUICK_SINGLE_TIMES : QUICK_TIME_RANGES).map(
            (preset) => {
              const presetLabel = preset === "全天" ? allDayLabel : preset;
              return (
                <button
                  key={preset}
                  type="button"
                  className="app-time-preset-chip"
                  data-active={value === presetLabel ? "true" : undefined}
                  onClick={() => {
                    onChange(presetLabel);
                    setOpen(false);
                  }}
                >
                  {presetLabel}
                </button>
              );
            },
          )}
        </div>
        <button
          type="button"
          className="app-picker-confirm-btn"
          onClick={() => setOpen(false)}
        >
          {tr("确定")}
        </button>
      </div>
    </div>
  ) : null;

  return (
    <div
      ref={rootRef}
      className={[
        "app-picker app-time-picker",
        compact ? "app-picker-compact" : "",
        className || "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {label && (
        <span id={id + "-label"} className="app-select-label">
          {label}
        </span>
      )}
      <div
        ref={controlRef}
        className="app-picker-control"
        data-open={open ? "true" : undefined}
      >
        <input
          ref={inputRef}
          type="text"
          className="app-picker-input"
          aria-label={ariaLabel || label}
          maxLength={80}
          placeholder={
            placeholder ||
            (singleTime
              ? tr("例如 09:00 或 14:30")
              : tr("例如 09:00、09:00-10:00 或 全天"))
          }
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && !open) {
              e.preventDefault();
              setOpen(true);
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        <button
          type="button"
          className="app-picker-trigger"
          aria-label={tr("选择时间")}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? id + "-popover" : undefined}
          onClick={() => setOpen((v) => !v)}
        >
          <Clock size={compact ? 14 : 15} />
        </button>
      </div>
      {placement === "portal" && typeof document !== "undefined"
        ? popover && createPortal(popover, document.body)
        : popover}
    </div>
  );
}
