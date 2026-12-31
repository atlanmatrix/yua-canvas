import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "./icons";

export type SelectOption = {
  value: string;
  label: string;
  shortLabel?: string;
  group?: string;
  leading?: ReactNode;
};

/** App-rendered select: the same choices and keyboard behavior on desktop and touch. */
export function SelectField({
  label,
  ariaLabel,
  hideLabel = false,
  value,
  options,
  onChange,
  placement = "inline",
  compact = false,
  autoFocus = false,
  preserveFocus = false,
  restoreFocusOnSelect = true,
  className,
  menuClassName,
}: {
  label?: string;
  ariaLabel?: string;
  hideLabel?: boolean;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placement?: "inline" | "popover" | "portal";
  compact?: boolean;
  autoFocus?: boolean;
  preserveFocus?: boolean;
  restoreFocusOnSelect?: boolean;
  className?: string;
  menuClassName?: string;
}) {
  const id = useId(),
    root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    menuRef = useRef<HTMLDivElement>(null),
    search = useRef({ text: "", time: 0 });
  const [open, setOpen] = useState(false),
    [active, setActive] = useState(0),
    [floatingStyle, setFloatingStyle] = useState<CSSProperties | undefined>();
  const selected = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const currentOption = options[selected];

  useEffect(() => {
    if (autoFocus) trigger.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useEffect(() => {
    if (open)
      menuRef.current
        ?.querySelector('[data-active="true"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  useLayoutEffect(() => {
    if (!open || placement === "inline") {
      setFloatingStyle(undefined);
      return;
    }
    const position = () => {
      const btn = trigger.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 8;
      const gap = 4;
      const spaceBelow = vh - rect.bottom - margin - gap;
      const spaceAbove = rect.top - margin - gap;
      const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(
        120,
        Math.min(280, openAbove ? spaceAbove : spaceBelow),
      );
      const minWidth = Math.min(Math.max(rect.width, 148), vw - margin * 2);
      const left = Math.max(margin, Math.min(rect.left, vw - minWidth - margin));
      setFloatingStyle(
        openAbove
          ? {
              position: "fixed",
              left,
              bottom: vh - rect.top + gap,
              minWidth,
              maxWidth: vw - margin * 2,
              maxHeight,
            }
          : {
              position: "fixed",
              left,
              top: rect.bottom + gap,
              minWidth,
              maxWidth: vw - margin * 2,
              maxHeight,
            },
      );
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open, placement]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        !root.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  function choose(index: number) {
    const opt = options[index];
    if (!opt) return;
    onChange(opt.value);
    setOpen(false);
    if (!preserveFocus && restoreFocusOnSelect) trigger.current?.focus();
  }

  const showVisibleLabel = !!label && !hideLabel;
  const accessibleName = ariaLabel || label;

  const menuContent = open ? (
    <div
      ref={menuRef}
      id={id}
      role="listbox"
      aria-labelledby={
        showVisibleLabel && !ariaLabel ? id + "-label" : undefined
      }
      aria-label={
        !showVisibleLabel || ariaLabel ? accessibleName : undefined
      }
      className={[
        "app-select-options",
        placement === "inline" ? "" : "app-select-floating",
        menuClassName || "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={floatingStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => {
        if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      }}
    >
      {options.map((o, i) => {
        const showGroup = o.group && o.group !== options[i - 1]?.group;
        return (
          <div key={o.value + "::" + i} className="app-select-entry">
            {showGroup && (
              <div className="app-select-group" role="presentation">
                {o.group}
              </div>
            )}
            <button
              id={id + "-" + i}
              type="button"
              role="option"
              className="app-select-option"
              tabIndex={-1}
              aria-selected={value === o.value}
              data-active={i === active}
              onMouseDown={
                preserveFocus ? (e) => e.preventDefault() : undefined
              }
              onPointerMove={() => setActive(i)}
              onClick={() => choose(i)}
            >
              <span className="app-select-option-main">
                {o.leading}
                <span>{o.label}</span>
              </span>
              {o.value === value && <Check size={15} />}
            </button>
          </div>
        );
      })}
    </div>
  ) : null;

  return (
    <div
      ref={root}
      className={[
        "app-select",
        compact ? "app-select-compact" : "",
        className || "",
      ]
        .filter(Boolean)
        .join(" ")}
      onBlur={(e) => {
        const related = e.relatedTarget as Node | null;
        if (
          !e.currentTarget.contains(related) &&
          !menuRef.current?.contains(related)
        ) {
          setOpen(false);
        }
      }}
    >
      {showVisibleLabel && (
        <span id={id + "-label"} className="app-select-label">
          {label}
        </span>
      )}
      <button
        ref={trigger}
        type="button"
        role="combobox"
        className="app-select-trigger"
        aria-labelledby={
          showVisibleLabel && !ariaLabel ? id + "-label" : undefined
        }
        aria-label={
          !showVisibleLabel || ariaLabel ? accessibleName : undefined
        }
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open ? id + "-" + active : undefined}
        onMouseDown={preserveFocus ? (e) => e.preventDefault() : undefined}
        onClick={() => {
          search.current.text = "";
          setActive(selected);
          setOpen(!open);
        }}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
            e.preventDefault();
            if (!options.length) return;
            setOpen(true);
            setActive(
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? options.length - 1
                  : !open
                    ? selected
                    : (active +
                        (e.key === "ArrowDown" ? 1 : -1) +
                        options.length) %
                      options.length,
            );
          } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (open) choose(active);
            else {
              setActive(selected);
              setOpen(true);
            }
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          } else if (e.key === "Tab") setOpen(false);
          else if (
            e.key.length === 1 &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            const now = Date.now();
            const previous =
              now - search.current.time < 700 ? search.current.text : "";
            const query = previous + e.key.toLowerCase();
            search.current = { text: query, time: now };
            // Repeating a character cycles through matches, as in a native select.
            const repeated = [...query].every(
              (character) => character === query[0],
            );
            const prefix = repeated ? query[0] : query;
            const start = repeated ? (open ? active : selected) + 1 : 0;
            const index = Array.from(
              { length: options.length },
              (_, i) => (start + i) % options.length,
            ).find(
              (i) =>
                options[i].label.toLowerCase().startsWith(prefix) ||
                options[i].value.toLowerCase().startsWith(prefix),
            );
            setOpen(true);
            if (index !== undefined) setActive(index);
          }
        }}
      >
        <span
          className="app-select-value"
          title={currentOption?.shortLabel ? currentOption.label : undefined}
        >
          {currentOption?.leading}
          <span>{currentOption?.shortLabel ?? currentOption?.label ?? ""}</span>
        </span>
        <ChevronDown size={compact ? 14 : 16} />
      </button>
      {placement === "portal" && typeof document !== "undefined"
        ? menuContent && createPortal(menuContent, document.body)
        : menuContent}
    </div>
  );
}
