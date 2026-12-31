import { t as tr } from "../../shared/i18n";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PinOff } from "../../shared/icons";
import { Bell, BellOff, ChevronDown, ChevronUp, Pin } from "../../shared/icons";
import { collectPins, type PinnedItem } from "./pins";
import type { ScheduleReminderPin } from "../schedule/scheduleReminders";
import type { Board, PinColor } from "../../data";
import {
  CanvasContextMenu,
  ColorSwatches,
  MenuSection,
} from "./CanvasContextMenu";

import { LOCAL_STORE_KEYS, readLocalString, removeLocalKey, writeLocalString } from "../../data/localStore";
const PIN_BAR_COLLAPSED_KEY = LOCAL_STORE_KEYS.pinBarCollapsed;

const colors: { value: PinColor; name: string; background: string }[] = [
  { value: "info", name: "蓝色", background: "#2563eb" },
  { value: "warn", name: "橙色", background: "#fdba74" },
  { value: "danger", name: "红色", background: "#dc2626" },
  { value: "normal", name: "默认", background: "#6b7280" },
];

function readCollapsedState() {
  try {
    return readLocalString(PIN_BAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function PinBar({
  board,
  path,
  schedulePins = [],
  inert = false,
  onJump,
  onRename,
  onColorChange,
  onUnpin,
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
  onUnpin: (pin: PinnedItem) => void;
  onScheduleReminderClick?: (pin: ScheduleReminderPin) => void;
  onRequestSchedulePermission?: () => void;
}) {
  const [editing, setEditing] = useState<string>(),
    [name, setName] = useState("");
  const [collapsed, setCollapsed] = useState(readCollapsedState);
  const [menu, setMenu] = useState<{
    pinId: string;
    pinKind: PinnedItem["kind"];
    x: number;
    y: number;
    trigger: HTMLButtonElement;
  }>();
  const listId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        if (next) writeLocalString(PIN_BAR_COLLAPSED_KEY, "1");
        else removeLocalKey(PIN_BAR_COLLAPSED_KEY);
      } catch {}
      if (next) {
        setMenu(undefined);
        setEditing(undefined);
      }
      return next;
    });
  };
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
      <div
        className="pin-dock"
        data-collapsed={collapsed ? "true" : undefined}
        inert={inert}
        aria-hidden={inert || undefined}
      >
        {!collapsed && (
          <nav
            id={listId}
            className="pin-bar"
            aria-label={tr("Pin 定位")}
            inert={inert}
            aria-hidden={inert || undefined}
          >
            <Pin size={13} aria-hidden="true" />
            {schedulePins.map((pin) => (
              <div key={pin.id} className="pin-bar-item">
                <button
                  data-pin-color={pin.color}
                  data-schedule-pin={
                    pin.kind === "schedule-permission"
                      ? "permission"
                      : "reminder"
                  }
                  data-tooltip={
                    pin.kind === "schedule-permission"
                      ? tr("点击重新申请提醒权限")
                      : pin.label
                  }
                  data-tooltip-truncated={
                    pin.kind === "schedule-permission" ? undefined : ""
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
              </div>
            ))}
            {pins.map((pin) => {
              const key = JSON.stringify([pin.path, pin.kind, pin.id]);
              return (
                <div key={key} className="pin-bar-item">
                  {editing === key ? (
                    <input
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
                        if (e.nativeEvent.isComposing || e.keyCode === 229)
                          return;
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
                      data-pin-color={pin.color || "normal"}
                      data-tooltip={pin.name}
                      data-tooltip-truncated=""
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
                  )}
                </div>
              );
            })}
          </nav>
        )}
        <div className="pin-toggle-wrap">
          <div className="pin-bar-item">
            <button
              type="button"
              className="pin-toggle-pill"
              aria-expanded={!collapsed}
              aria-controls={collapsed ? undefined : listId}
              onClick={toggleCollapsed}
            >
              {collapsed ? (
                <>
                  <Pin size={12} aria-hidden="true" />
                  <span>{tr("展开 Pin")}</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </>
              ) : (
                <>
                  <ChevronUp size={13} aria-hidden="true" />
                  <span>{tr("收起 Pin")}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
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
              <MenuSection label={tr("Pin 操作")}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onUnpin(menuPin);
                    setMenu(undefined);
                  }}
                >
                  <PinOff size={14} aria-hidden="true" />
                  {tr("取消 Pin")}
                </button>
              </MenuSection>
            </CanvasContextMenu>
          </div>,
          document.body,
        )}
    </>
  );
}
