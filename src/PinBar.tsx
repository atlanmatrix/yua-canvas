import { t as tr } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, BellOff, Pin } from "./icons";
import { collectPins, type PinnedItem } from "./pins";
import type { ScheduleReminderPin } from "./scheduleReminders";
import type { Board, PinColor } from "./storage";
import {
  CanvasContextMenu,
  ColorSwatches,
  MenuSection,
} from "./CanvasContextMenu";
const colors: { value: PinColor; name: string; background: string }[] = [
  { value: "info", name: "蓝色", background: "#2563eb" },
  { value: "warn", name: "橙色", background: "#fdba74" },
  { value: "danger", name: "红色", background: "#dc2626" },
  { value: "normal", name: "默认", background: "#6b7280" },
];
export function PinBar({
  board,
  path,
  schedulePins = [],
  inert = false,
  onJump,
  onRename,
  onColorChange,
  onScheduleReminderClick,
  onRequestSchedulePermission,
}: {
  board: Board;
  path: string[];
  schedulePins?: ScheduleReminderPin[];
  inert?: boolean;
  onJump: (pin: PinnedItem) => void;
  onRename: (pin: PinnedItem, name: string) => void;
  onColorChange: (pin: PinnedItem, color: PinColor) => void;
  onScheduleReminderClick?: (pin: ScheduleReminderPin) => void;
  onRequestSchedulePermission?: () => void;
}) {
  const [editing, setEditing] = useState<string>(),
    [name, setName] = useState("");
  const [menu, setMenu] = useState<{
    pinId: string;
    pinKind: PinnedItem["kind"];
    x: number;
    y: number;
    trigger: HTMLButtonElement;
  }>();
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = () => {
    menu?.trigger.focus();
    setMenu(undefined);
  };
  useEffect(() => {
    if (!menu) return;
    menuRef.current
      ?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
      ?.focus();
    const dismiss = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(undefined);
    };
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, [menu]);
  const pins = collectPins(board, path);
  if (!pins.length && !schedulePins.length) return null;
  const menuPin =
    menu &&
    pins.find((pin) => pin.id === menu.pinId && pin.kind === menu.pinKind);
  return (
    <>
      <nav
        className="pin-bar"
        aria-label={tr("Pin 定位")}
        inert={inert}
        aria-hidden={inert || undefined}
      >
        <Pin size={13} aria-hidden="true" />
        {schedulePins.map((pin) => (
          <button
            key={pin.id}
            data-pin-color={pin.color}
            data-schedule-pin={
              pin.kind === "schedule-permission" ? "permission" : "reminder"
            }
            title={
              pin.kind === "schedule-permission"
                ? tr("点击重新申请提醒权限")
                : pin.label
            }
            onClick={() => {
              if (pin.kind === "schedule-permission") {
                onRequestSchedulePermission?.();
              } else {
                onScheduleReminderClick?.(pin);
              }
            }}
          >
            {pin.kind === "schedule-permission" ? (
              <BellOff size={13} aria-hidden="true" />
            ) : (
              <Bell size={13} aria-hidden="true" />
            )}
            <span>{pin.label}</span>
          </button>
        ))}
        {pins.map((pin) => {
          const key = JSON.stringify([pin.path, pin.kind, pin.id]);
          return editing === key ? (
            <input
              key={key}
              aria-label={tr("Pin 名称")}
              maxLength={100}
              autoFocus
              value={name}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                if (name.trim()) onRename(pin, name.trim());
                setEditing(undefined);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setEditing(undefined);
                }
              }}
            />
          ) : (
            <button
              key={key}
              data-pin-color={pin.color || "normal"}
              title={pin.name + tr("（双击重命名，右键设置颜色）")}
              aria-haspopup="menu"
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMenu({
                  pinId: pin.id,
                  pinKind: pin.kind,
                  x: e.clientX,
                  y: e.clientY,
                  trigger: e.currentTarget,
                });
              }}
              onClick={(e) => {
                // The second click belongs to renaming; keep its editor still.
                if (e.detail < 2) onJump(pin);
              }}
              onDoubleClick={() => {
                setName(pin.name);
                setEditing(key);
              }}
            >
              <span>{pin.name}</span>
            </button>
          );
        })}
      </nav>
      {menu &&
        menuPin &&
        createPortal(
          <div
            ref={menuRef}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape" || e.key === "Tab") {
                if (e.key === "Escape") e.preventDefault();
                closeMenu();
                return;
              }
              if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key))
                return;
              e.preventDefault();
              const items = [
                ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
                  "button",
                ),
              ];
              const current = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              const next =
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? items.length - 1
                    : (current +
                        (e.key === "ArrowUp" ? -1 : 1) +
                        items.length) %
                      items.length;
              items[next]?.focus();
            }}
          >
            <CanvasContextMenu x={menu.x} y={menu.y}>
              <MenuSection label={tr("外观")}>
                <ColorSwatches
                  label={tr("Pin 颜色")}
                  optionLabel={tr("Pin 颜色")}
                  colors={colors}
                  value={menuPin.color || "normal"}
                  onChange={(color) => onColorChange(menuPin, color)}
                />
              </MenuSection>
            </CanvasContextMenu>
          </div>,
          document.body,
        )}
    </>
  );
}
