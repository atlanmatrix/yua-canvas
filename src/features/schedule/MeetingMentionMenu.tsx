import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { t as tr } from "../../shared/i18n";
import { UserPlus } from "../../shared/icons";
import type { MentionCandidate } from "./meetingMinutes";

const MENU_WIDTH = 272;
const MENU_MAX_HEIGHT = 260;
const MENU_MARGIN = 8;
const MENU_HEADER_HEIGHT = 30;
const MENU_ITEM_HEIGHT = 40;

export function clampMentionMenuPosition(
  anchor: { left: number; top: number; bottom: number },
  itemCount: number,
): { left: number; top: number } {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const estHeight = Math.min(
    MENU_MAX_HEIGHT,
    MENU_HEADER_HEIGHT + Math.max(1, itemCount) * MENU_ITEM_HEIGHT + 12,
  );
  const left = Math.max(
    MENU_MARGIN,
    Math.min(anchor.left, vw - MENU_WIDTH - MENU_MARGIN),
  );
  const belowTop = anchor.bottom + 4;
  const spaceBelow = vh - belowTop - MENU_MARGIN;
  const spaceAbove = anchor.top - 4 - MENU_MARGIN;
  if (spaceBelow < estHeight && spaceAbove > spaceBelow) {
    return {
      left,
      top: Math.max(MENU_MARGIN, anchor.top - 4 - estHeight),
    };
  }
  return {
    left,
    top: Math.max(MENU_MARGIN, Math.min(belowTop, vh - estHeight - MENU_MARGIN)),
  };
}

export function MeetingMentionMenu({
  position,
  candidates,
  activeIndex,
  onHoverIndex,
  onSelect,
}: {
  position: { left: number; top: number };
  candidates: MentionCandidate[];
  activeIndex: number;
  onHoverIndex: (index: number) => void;
  onSelect: (candidate: MentionCandidate) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const active = listRef.current?.querySelector('[data-active="true"]');
    active?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, candidates]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="meeting-mention-menu canvas-editor"
      role="listbox"
      aria-label={tr("选择人员")}
      style={{ left: position.left, top: position.top }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.preventDefault()}
      onWheel={(e) => {
        if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      }}
    >
      <div className="meeting-mention-head" aria-hidden="true">
        <span>@ {tr("选择人员")}</span>
      </div>
      <div ref={listRef} className="meeting-mention-list">
        {candidates.length === 0 ? (
          <div className="meeting-mention-empty">
            {tr("暂无联系人，输入姓名即可添加")}
          </div>
        ) : (
          candidates.map((candidate, index) => {
            const active = index === activeIndex;
            return (
              <button
                key={candidate.id}
                type="button"
                role="option"
                aria-selected={active}
                data-active={active}
                className="meeting-mention-item"
                onMouseDown={(e) => e.preventDefault()}
                onPointerMove={() => onHoverIndex(index)}
                onClick={() => onSelect(candidate)}
              >
                <span
                  className={
                    "meeting-mention-avatar" +
                    (candidate.isNew ? " is-new" : "")
                  }
                  aria-hidden="true"
                >
                  {candidate.isNew ? (
                    <UserPlus size={14} />
                  ) : (
                    candidate.name.slice(0, 1).toUpperCase()
                  )}
                </span>
                <span className="meeting-mention-body">
                  <span className="meeting-mention-row">
                    <span className="meeting-mention-name">
                      {candidate.isNew
                        ? tr("添加并提及「{0}」", candidate.name)
                        : candidate.label}
                    </span>
                    {candidate.isAttendee && (
                      <span className="meeting-mention-tag">{tr("参会")}</span>
                    )}
                  </span>
                  {(candidate.sub || candidate.isNew) && (
                    <span className="meeting-mention-sub">
                      {candidate.isNew ? tr("同时存入通讯录") : candidate.sub}
                    </span>
                  )}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>,
    document.body,
  );
}
