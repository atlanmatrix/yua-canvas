import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { t as tr } from "../../shared/i18n";
import { isPrimaryMod } from "../../shared/shortcutScope";
import { Check, Unlink, X } from "../../shared/icons";
import type { Node as PmNode } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import { EditorView, type NodeView } from "prosemirror-view";
import {
  plainOffsetToPmPos,
  pmPosToPlainOffset,
  pmPosToSourceOffset,
  sourceOffsetToPmPos,
  type MarkdownActivationPoint,
} from "./markdownCursor";
import {
  createMarkdownClipboardProps,
  createMarkdownEditorState,
  getActiveMarkdownState,
  getCurrentLinkHref,
  handleMarkdownTextInput,
  markdownSchema,
  removeLinkCommand,
  serializeDocToMarkdown,
  setLinkCommand,
  toggleBulletListCommand,
  toggleMarkCommand,
  toggleTaskListCommand,
  type ActiveMarkdownState,
  type MarkdownCommand,
} from "./markdownWysiwyg";
import {
  createContactFromManualInput,
  type ContactEntry,
} from "../schedule/contactsData";
import {
  buildMentionCandidates,
  detectMentionInTextBefore,
  type MentionCandidate,
} from "../schedule/meetingMinutes";
import {
  clampMentionMenuPosition,
  MeetingMentionMenu,
} from "../schedule/MeetingMentionMenu";

export type MarkdownWysiwygHandle = {
  focus: () => void;
  runCommand: (cmd: MarkdownCommand) => void;
  getMarkdown: () => string;
  getCursorInfo: () => {
    sourceOffset: number;
    scrollTop: number;
    plainOffset: number;
  };
  placeAtCoords: (
    clientX: number,
    clientY: number,
    fallbackPlainOffset?: number,
    scrollTop?: number,
  ) => boolean;
  placeAtSourceOffset: (sourceOffset: number, scrollTop?: number) => void;
  getScrollElement: () => HTMLElement | null;
};

class TaskItemNodeView implements NodeView {
  dom: HTMLLIElement;
  contentDOM: HTMLElement;
  private checkbox: HTMLInputElement;
  private node: PmNode;
  private view: EditorView;
  private getPos: () => number | undefined;

  constructor(
    node: PmNode,
    view: EditorView,
    getPos: () => number | undefined,
  ) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;

    this.dom = document.createElement("li");
    this.dom.className = "task-list-item";
    this.dom.dataset.taskChecked = node.attrs.checked ? "true" : "false";

    const boxWrap = document.createElement("span");
    boxWrap.className = "md-wysiwyg-task-checkbox markdown-task-checkbox-wrap";
    boxWrap.contentEditable = "false";

    this.checkbox = document.createElement("input");
    this.checkbox.type = "checkbox";
    this.checkbox.className = "markdown-task-checkbox";
    this.checkbox.checked = Boolean(node.attrs.checked);
    this.checkbox.setAttribute("aria-label", tr("切换待办状态"));

    this.checkbox.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
    });
    this.checkbox.addEventListener("mousedown", (e) => {
      e.stopPropagation();
    });
    this.checkbox.addEventListener("click", (e) => {
      e.stopPropagation();
    });
    this.checkbox.addEventListener("dblclick", (e) => {
      e.stopPropagation();
    });
    this.checkbox.addEventListener("change", () => {
      const pos = this.getPos();
      if (typeof pos !== "number") return;
      const nextChecked = this.checkbox.checked;
      const trTx = this.view.state.tr.setNodeMarkup(pos, undefined, {
        ...this.node.attrs,
        checked: nextChecked,
      });
      this.view.dispatch(trTx);
      (this.view.dom as HTMLElement).focus({ preventScroll: true });
    });

    boxWrap.append(this.checkbox);
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "md-wysiwyg-task-content";
    this.dom.append(boxWrap, this.contentDOM);
  }

  update(node: PmNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    const checked = Boolean(node.attrs.checked);
    this.dom.dataset.taskChecked = checked ? "true" : "false";
    if (this.checkbox.checked !== checked) {
      this.checkbox.checked = checked;
    }
    return true;
  }

  stopEvent(event: Event): boolean {
    const target = event.target as Node | null;
    if (!target) return false;
    if (target === this.checkbox) return true;
    const el = target instanceof Element ? target : target.parentElement;
    return Boolean(el?.closest(".md-wysiwyg-task-checkbox"));
  }

  ignoreMutation(
    mutation: MutationRecord | { type: "selection"; target: Node },
  ): boolean {
    if (mutation.type === "selection") return false;
    if (mutation.type === "attributes" && mutation.target === this.dom) {
      return true;
    }
    const target = mutation.target as Node | null;
    const el = target instanceof Element ? target : target?.parentElement;
    return Boolean(el?.closest(".md-wysiwyg-task-checkbox"));
  }
}

function isDocEmpty(doc: PmNode): boolean {
  return (
    doc.childCount === 1 &&
    doc.firstChild?.type.name === "paragraph" &&
    doc.firstChild.content.size === 0
  );
}

export function MarkdownWysiwygEditor({
  value,
  wrap = true,
  disabled = false,
  editorRef,
  onChange,
  onActiveStateChange,
  onFinish,
  onToggleMode,
  initialActivation,
  initialSourceOffset,
  initialScrollTop,
  onCursorSnapshot,
  mentionContacts,
  mentionAttendees,
  mentionAttendeeIds,
  onAddMentionContact,
}: {
  value: string;
  wrap?: boolean;
  disabled?: boolean;
  editorRef?: Ref<MarkdownWysiwygHandle>;
  onChange: (markdown: string) => void;
  onActiveStateChange?: (state: ActiveMarkdownState) => void;
  onFinish?: (cancelled?: boolean) => void;
  onToggleMode?: () => void;
  initialActivation?: MarkdownActivationPoint | null;
  initialSourceOffset?: number;
  initialScrollTop?: number;
  onCursorSnapshot?: (snap: {
    sourceOffset: number;
    scrollTop: number;
    plainOffset: number;
  }) => void;
  mentionContacts?: ContactEntry[];
  mentionAttendees?: string[];
  mentionAttendeeIds?: string[];
  onAddMentionContact?: (contact: ContactEntry) => void;
}) {
  const shellRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const viewRef = useRef<EditorView | null>(null);

  const [emptyDoc, setEmptyDoc] = useState(() => !value.trim());
  const [linkBar, setLinkBar] = useState<{
    href: string;
    hasExisting: boolean;
  } | null>(null);

  type MentionState = {
    from: number;
    to: number;
    query: string;
    position: { left: number; top: number };
    candidates: MentionCandidate[];
    activeIndex: number;
  };
  const [mentionPopup, setMentionPopup] = useState<MentionState | null>(null);
  const mentionRef = useRef<MentionState | null>(null);
  const dismissedMentionRef = useRef<{ from: number; query: string } | null>(
    null,
  );

  const mentionContactsRef = useRef(mentionContacts);
  mentionContactsRef.current = mentionContacts;
  const mentionAttendeesRef = useRef(mentionAttendees);
  mentionAttendeesRef.current = mentionAttendees;
  const mentionAttendeeIdsRef = useRef(mentionAttendeeIds);
  mentionAttendeeIdsRef.current = mentionAttendeeIds;
  const onAddMentionContactRef = useRef(onAddMentionContact);
  onAddMentionContactRef.current = onAddMentionContact;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onActiveStateChangeRef = useRef(onActiveStateChange);
  onActiveStateChangeRef.current = onActiveStateChange;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const onToggleModeRef = useRef(onToggleMode);
  onToggleModeRef.current = onToggleMode;
  const onCursorSnapshotRef = useRef(onCursorSnapshot);
  onCursorSnapshotRef.current = onCursorSnapshot;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const lastRawValueRef = useRef(value);
  const lastSerializedRef = useRef("");
  const pendingActivationRef = useRef<MarkdownActivationPoint | null>(
    initialActivation ?? null,
  );
  const initialSourceOffsetRef = useRef<number | undefined>(initialSourceOffset);
  const initialScrollTopRef = useRef<number | undefined>(initialScrollTop);
  const lastLiveScrollTopRef = useRef<number>(
    initialScrollTop ?? initialActivation?.previewScrollTop ?? 0,
  );
  const initialPlacementDoneRef = useRef(false);

  const getCursorInfo = useCallback(() => {
    const view = viewRef.current;
    const shell = shellRef.current;
    const scrollTop =
      shell && shell.isConnected
        ? shell.scrollTop
        : lastLiveScrollTopRef.current;
    if (shell && shell.isConnected) {
      lastLiveScrollTopRef.current = scrollTop;
    }
    if (!view) {
      return { sourceOffset: 0, scrollTop, plainOffset: 0 };
    }
    const md = serializeDocToMarkdown(view.state.doc);
    const pmPos = view.state.selection.head;
    return {
      sourceOffset: pmPosToSourceOffset(view.state.doc, pmPos, md),
      scrollTop,
      plainOffset: pmPosToPlainOffset(view.state.doc, pmPos),
    };
  }, []);

  const reportCursorSnapshot = useCallback(() => {
    if (disabledRef.current || !viewRef.current) return;
    onCursorSnapshotRef.current?.(getCursorInfo());
  }, [getCursorInfo]);

  function shouldPreserveExternalFocus(shell: HTMLElement | null): boolean {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return false;
    if (shell?.contains(active)) return false;
    // Preserve focus when a user interacts with the toolbar while the lazy editor chunk is still loading.
    return Boolean(
      active.closest(".file-edit-toolbar, [role='dialog'], [role='listbox'], [role='menu']"),
    );
  }

  const placeAtSourceOffset = useCallback(
    (sourceOffset: number, scrollTop?: number, skipFocus = false) => {
      const view = viewRef.current;
      if (!view) return;
      const shell = shellRef.current;
      if (shell && typeof scrollTop === "number" && Number.isFinite(scrollTop)) {
        const clampedScroll = Math.max(0, scrollTop);
        shell.scrollTop = clampedScroll;
        lastLiveScrollTopRef.current = clampedScroll;
      }
      const md = serializeDocToMarkdown(view.state.doc);
      const targetPos = sourceOffsetToPmPos(view.state.doc, sourceOffset, md);
      const clamped = Math.max(0, Math.min(view.state.doc.content.size, targetPos));
      if (!skipFocus) {
        (view.dom as HTMLElement).focus({ preventScroll: true });
      }
      const tr = view.state.tr.setSelection(
        TextSelection.near(view.state.doc.resolve(clamped)),
      );
      view.dispatch(tr);
      if (shell && typeof scrollTop === "number" && Number.isFinite(scrollTop)) {
        const clampedScroll = Math.max(0, scrollTop);
        shell.scrollTop = clampedScroll;
        lastLiveScrollTopRef.current = shell.isConnected
          ? shell.scrollTop
          : clampedScroll;
      }
      reportCursorSnapshot();
    },
    [reportCursorSnapshot],
  );

  const placeAtCoords = useCallback(
    (
      clientX: number,
      clientY: number,
      fallbackPlainOffset?: number,
      scrollTop?: number,
      skipFocus = false,
    ): boolean => {
      const view = viewRef.current;
      if (!view) return false;
      const shell = shellRef.current;
      if (shell && typeof scrollTop === "number" && Number.isFinite(scrollTop)) {
        const clampedScroll = Math.max(0, scrollTop);
        shell.scrollTop = clampedScroll;
        lastLiveScrollTopRef.current = clampedScroll;
      }
      let targetPos: number | undefined;
      if (fallbackPlainOffset !== undefined) {
        targetPos = plainOffsetToPmPos(view.state.doc, fallbackPlainOffset);
      }
      if (targetPos === undefined) {
        try {
          const hit = view.posAtCoords({ left: clientX, top: clientY });
          if (hit && hit.pos >= 0 && hit.pos <= view.state.doc.content.size) {
            targetPos = hit.pos;
          }
        } catch {
          targetPos = undefined;
        }
      }
      if (targetPos === undefined) {
        targetPos = Math.min(1, view.state.doc.content.size);
      }
      const clamped = Math.max(
        0,
        Math.min(view.state.doc.content.size, targetPos),
      );
      if (!skipFocus) {
        (view.dom as HTMLElement).focus({ preventScroll: true });
      }
      const selection = TextSelection.near(view.state.doc.resolve(clamped));
      const tr = view.state.tr.setSelection(selection);
      view.dispatch(tr);
      if (shell && typeof scrollTop === "number" && Number.isFinite(scrollTop)) {
        const clampedScroll = Math.max(0, scrollTop);
        shell.scrollTop = clampedScroll;
        lastLiveScrollTopRef.current = shell.isConnected
          ? shell.scrollTop
          : clampedScroll;
      }
      if (shell && Number.isFinite(clientY) && clientY > 0) {
        requestAnimationFrame(() => {
          if (viewRef.current !== view || disabledRef.current) return;
          try {
            const caret = view.coordsAtPos(view.state.selection.head);
            if (caret && Number.isFinite(caret.top)) {
              const caretMid = (caret.top + caret.bottom) / 2;
              const delta = caretMid - clientY;
              if (Math.abs(delta) > 2) {
                shell.scrollTop = Math.max(0, shell.scrollTop + delta);
                if (shell.isConnected) {
                  lastLiveScrollTopRef.current = shell.scrollTop;
                }
                reportCursorSnapshot();
              }
            }
          } catch {
            // Ignore coords lookup failures on unlaid nodes
          }
        });
      }
      reportCursorSnapshot();
      return true;
    },
    [reportCursorSnapshot],
  );

  const applyInitialPlacementIfReady = useCallback(() => {
    const view = viewRef.current;
    if (!view || disabledRef.current || initialPlacementDoneRef.current) return;
    initialPlacementDoneRef.current = true;
    const skipFocus = shouldPreserveExternalFocus(shellRef.current);
    const activation = pendingActivationRef.current;
    pendingActivationRef.current = null;
    const savedOffset = initialSourceOffsetRef.current;
    const savedScroll = initialScrollTopRef.current;
    initialSourceOffsetRef.current = undefined;
    initialScrollTopRef.current = undefined;

    if (activation) {
      placeAtCoords(
        activation.clientX,
        activation.clientY,
        activation.plainOffset,
        activation.previewScrollTop,
        skipFocus,
      );
    } else if (savedOffset !== undefined || savedScroll !== undefined) {
      placeAtSourceOffset(savedOffset ?? 0, savedScroll, skipFocus);
    } else if (!skipFocus) {
      (view.dom as HTMLElement).focus({ preventScroll: true });
    }
  }, [placeAtCoords, placeAtSourceOffset]);

  const openLinkBar = useCallback(() => {
    const view = viewRef.current;
    if (!view || disabledRef.current) return false;
    const existing = getCurrentLinkHref(view.state);
    setLinkBar({
      href: existing || "https://",
      hasExisting: Boolean(existing),
    });
    requestAnimationFrame(() => {
      linkInputRef.current?.focus({ preventScroll: true });
      linkInputRef.current?.select();
    });
    return true;
  }, []);

  const openLinkBarRef = useRef(openLinkBar);
  openLinkBarRef.current = openLinkBar;

  const focusEditor = useCallback(() => {
    const view = viewRef.current;
    if (!view || disabledRef.current) return;
    (view.dom as HTMLElement).focus({ preventScroll: true });
  }, []);

  const runCommand = useCallback(
    (cmd: MarkdownCommand) => {
      const view = viewRef.current;
      if (!view || disabledRef.current) return;
      if (cmd === "link") {
        openLinkBar();
        return;
      }
      const { marks } = markdownSchema;
      const commandFn =
        cmd === "bold"
          ? toggleMarkCommand(marks.strong)
          : cmd === "italic"
            ? toggleMarkCommand(marks.em)
            : cmd === "code"
              ? toggleMarkCommand(marks.code)
              : cmd === "strike"
                ? toggleMarkCommand(marks.strike)
                : cmd === "list"
                  ? toggleBulletListCommand
                  : toggleTaskListCommand;
      commandFn(view.state, view.dispatch, view);
      (view.dom as HTMLElement).focus({ preventScroll: true });
    },
    [openLinkBar],
  );

  useImperativeHandle(
    editorRef,
    () => ({
      focus: focusEditor,
      runCommand,
      getMarkdown: () =>
        viewRef.current
          ? serializeDocToMarkdown(viewRef.current.state.doc)
          : lastRawValueRef.current,
      getCursorInfo,
      placeAtCoords,
      placeAtSourceOffset,
      getScrollElement: () => shellRef.current,
    }),
    [
      focusEditor,
      getCursorInfo,
      placeAtCoords,
      placeAtSourceOffset,
      runCommand,
    ],
  );

  const closeMentionMenu = useCallback(() => {
    mentionRef.current = null;
    setMentionPopup(null);
  }, []);

  const evaluateMention = useCallback(
    (view: EditorView) => {
      const contactsList = mentionContactsRef.current;
      if (contactsList === undefined || disabledRef.current) {
        if (mentionRef.current) closeMentionMenu();
        return;
      }
      const { state } = view;
      if (!state.selection.empty) {
        if (mentionRef.current) closeMentionMenu();
        return;
      }
      const { $from } = state.selection;
      if ($from.parent.type.name === "code_block") {
        if (mentionRef.current) closeMentionMenu();
        return;
      }
      if ($from.marks().some((m) => m.type.name === "code")) {
        if (mentionRef.current) closeMentionMenu();
        return;
      }
      const textBefore = $from.parent.textBetween(
        0,
        $from.parentOffset,
        "\0",
        "\0",
      );
      const attendeesList = mentionAttendeesRef.current || [];
      const attendeeIdsList = mentionAttendeeIdsRef.current || [];
      const hit = detectMentionInTextBefore(textBefore, (q) =>
        buildMentionCandidates(
          contactsList,
          attendeesList,
          attendeeIdsList,
          q,
        ).some((c) => !c.isNew),
      );
      if (!hit) {
        dismissedMentionRef.current = null;
        if (mentionRef.current) closeMentionMenu();
        return;
      }
      const from = $from.pos - (textBefore.length - hit.atOffset);
      const to = $from.pos;
      if (
        dismissedMentionRef.current &&
        dismissedMentionRef.current.from === from &&
        dismissedMentionRef.current.query === hit.query
      ) {
        if (mentionRef.current) closeMentionMenu();
        return;
      }
      dismissedMentionRef.current = null;
      const candidates = buildMentionCandidates(
        contactsList,
        attendeesList,
        attendeeIdsList,
        hit.query,
      );
      let coords: { left: number; top: number; bottom: number };
      try {
        coords = view.coordsAtPos(from);
      } catch {
        const rect = (view.dom as HTMLElement).getBoundingClientRect();
        coords = { left: rect.left + 12, top: rect.top + 12, bottom: rect.top + 32 };
      }
      const position = clampMentionMenuPosition(coords, candidates.length);
      const prev = mentionRef.current;
      const activeIndex =
        prev && prev.from === from && prev.query === hit.query
          ? Math.min(prev.activeIndex, Math.max(0, candidates.length - 1))
          : 0;
      const next: MentionState = {
        from,
        to,
        query: hit.query,
        position,
        candidates,
        activeIndex,
      };
      mentionRef.current = next;
      setMentionPopup(next);
    },
    [closeMentionMenu],
  );

  const selectMentionCandidate = useCallback(
    (candidate: MentionCandidate) => {
      const view = viewRef.current;
      const trigger = mentionRef.current;
      if (!view || !trigger) return;
      const tr = view.state.tr.insertText(
        `@${candidate.name} `,
        trigger.from,
        trigger.to,
      );
      dismissedMentionRef.current = null;
      mentionRef.current = null;
      setMentionPopup(null);
      view.dispatch(tr);
      if (candidate.isNew) {
        onAddMentionContactRef.current?.(
          createContactFromManualInput(candidate.name),
        );
      }
      (view.dom as HTMLElement).focus({ preventScroll: true });
    },
    [],
  );

  const evaluateMentionRef = useRef(evaluateMention);
  evaluateMentionRef.current = evaluateMention;
  const closeMentionMenuRef = useRef(closeMentionMenu);
  closeMentionMenuRef.current = closeMentionMenu;
  const selectMentionCandidateRef = useRef(selectMentionCandidate);
  selectMentionCandidateRef.current = selectMentionCandidate;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const initialState = createMarkdownEditorState(lastRawValueRef.current, {
      "Mod-k": () => openLinkBarRef.current(),
    });
    lastSerializedRef.current = serializeDocToMarkdown(initialState.doc);
    setEmptyDoc(isDocEmpty(initialState.doc));
    onActiveStateChangeRef.current?.(getActiveMarkdownState(initialState));

    const clipboardProps = createMarkdownClipboardProps();

    const view = new EditorView(host, {
      state: initialState,
      editable: () => !disabledRef.current,
      attributes: {
        class: "markdown md-wysiwyg-editor",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": tr("所见即所得编辑器"),
        spellcheck: "false",
      },
      nodeViews: {
        task_item(node, pmView, getPos) {
          return new TaskItemNodeView(node, pmView, getPos);
        },
      },
      handleTextInput(pmView, from, to, text) {
        return handleMarkdownTextInput(pmView, from, to, text);
      },
      handleKeyDown(_pmView, event) {
        if (event.isComposing || event.keyCode === 229) return false;
        const activeMention = mentionRef.current;
        if (activeMention) {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            dismissedMentionRef.current = {
              from: activeMention.from,
              query: activeMention.query,
            };
            closeMentionMenuRef.current();
            return true;
          }
          if (activeMention.candidates.length > 0) {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              event.stopPropagation();
              const nextIdx =
                (activeMention.activeIndex + 1) %
                activeMention.candidates.length;
              const updated = { ...activeMention, activeIndex: nextIdx };
              mentionRef.current = updated;
              setMentionPopup(updated);
              return true;
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              event.stopPropagation();
              const nextIdx =
                (activeMention.activeIndex -
                  1 +
                  activeMention.candidates.length) %
                activeMention.candidates.length;
              const updated = { ...activeMention, activeIndex: nextIdx };
              mentionRef.current = updated;
              setMentionPopup(updated);
              return true;
            }
            if (
              event.key === "Tab" ||
              (event.key === "Enter" &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey &&
                !event.altKey)
            ) {
              event.preventDefault();
              event.stopPropagation();
              selectMentionCandidateRef.current(
                activeMention.candidates[activeMention.activeIndex] ||
                  activeMention.candidates[0],
              );
              return true;
            }
          }
        }
        if (
          isPrimaryMod(event) &&
          !event.altKey &&
          (event.key === "/" || event.code === "Slash")
        ) {
          event.preventDefault();
          event.stopPropagation();
          onToggleModeRef.current?.();
          return true;
        }
        if (isPrimaryMod(event) && event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          onFinishRef.current?.(false);
          return true;
        }
        return false;
      },
      handlePaste: clipboardProps.handlePaste,
      dispatchTransaction(tr) {
        const nextState = view.state.apply(tr);
        view.updateState(nextState);
        setEmptyDoc(isDocEmpty(nextState.doc));
        onActiveStateChangeRef.current?.(getActiveMarkdownState(nextState));
        if (tr.docChanged) {
          const serialized = serializeDocToMarkdown(nextState.doc);
          lastSerializedRef.current = serialized;
          lastRawValueRef.current = serialized;
          onChangeRef.current(serialized);
        }
        if (!disabledRef.current && (tr.docChanged || tr.selectionSet)) {
          reportCursorSnapshot();
          evaluateMentionRef.current(view);
        }
      },
    });

    viewRef.current = view;
    applyInitialPlacementIfReady();

    return () => {
      reportCursorSnapshot();
      closeMentionMenuRef.current();
      viewRef.current = null;
      view.destroy();
    };
  }, [applyInitialPlacementIfReady, reportCursorSnapshot]);

  useEffect(() => {
    if (mentionContacts === undefined) {
      dismissedMentionRef.current = null;
      if (mentionRef.current) closeMentionMenu();
      return;
    }
    const view = viewRef.current;
    if (view && mentionRef.current) {
      evaluateMention(view);
    }
  }, [
    mentionContacts,
    mentionAttendees,
    mentionAttendeeIds,
    evaluateMention,
    closeMentionMenu,
  ]);

  useEffect(() => {
    if (!mentionPopup) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (target instanceof Element && target.closest(".meeting-mention-menu")) {
        return;
      }
      closeMentionMenu();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [mentionPopup, closeMentionMenu]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (value === lastRawValueRef.current || value === lastSerializedRef.current) {
      return;
    }
    const nextState = createMarkdownEditorState(value, {
      "Mod-k": () => openLinkBarRef.current(),
    });
    lastRawValueRef.current = value;
    lastSerializedRef.current = serializeDocToMarkdown(nextState.doc);
    view.updateState(nextState);
    setEmptyDoc(isDocEmpty(nextState.doc));
    onActiveStateChangeRef.current?.(getActiveMarkdownState(nextState));
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.setProps({ editable: () => !disabled });
    if (!disabled) {
      applyInitialPlacementIfReady();
    }
  }, [disabled, value, applyInitialPlacementIfReady]);

  const applyLink = () => {
    const view = viewRef.current;
    if (!view || !linkBar) return;
    const trimmed = linkBar.href.trim();
    if (trimmed) {
      setLinkCommand(trimmed)(view.state, view.dispatch, view);
    } else if (linkBar.hasExisting) {
      removeLinkCommand()(view.state, view.dispatch, view);
    }
    setLinkBar(null);
    requestAnimationFrame(() => {
      (viewRef.current?.dom as HTMLElement | undefined)?.focus({
        preventScroll: true,
      });
    });
  };

  const clearLink = () => {
    const view = viewRef.current;
    if (view) {
      removeLinkCommand()(view.state, view.dispatch, view);
    }
    setLinkBar(null);
    requestAnimationFrame(() => {
      (viewRef.current?.dom as HTMLElement | undefined)?.focus({
        preventScroll: true,
      });
    });
  };

  const cancelLinkBar = () => {
    setLinkBar(null);
    requestAnimationFrame(() => {
      (viewRef.current?.dom as HTMLElement | undefined)?.focus({
        preventScroll: true,
      });
    });
  };

  return (
    <div
      ref={shellRef}
      className={"md-wysiwyg-shell" + (wrap ? " is-wrap" : "")}
      onScroll={(e) => {
        if (e.currentTarget.isConnected) {
          lastLiveScrollTopRef.current = e.currentTarget.scrollTop;
          reportCursorSnapshot();
        }
        if (mentionRef.current) {
          closeMentionMenu();
        }
      }}
      onPointerDown={(e) => {
        if (e.target === shellRef.current || e.target === hostRef.current) {
          requestAnimationFrame(focusEditor);
        }
      }}
      onWheel={(e) => {
        if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      }}
    >
      <div
        ref={hostRef}
        className="md-wysiwyg-host"
        data-empty={emptyDoc ? "true" : undefined}
        data-placeholder={tr("开始输入 Markdown，支持 # 标题、- [ ] 待办...")}
      />
      {mentionPopup && (
        <MeetingMentionMenu
          position={mentionPopup.position}
          candidates={mentionPopup.candidates}
          activeIndex={mentionPopup.activeIndex}
          onHoverIndex={(idx) => {
            const cur = mentionRef.current;
            if (!cur || cur.activeIndex === idx) return;
            const updated = { ...cur, activeIndex: idx };
            mentionRef.current = updated;
            setMentionPopup(updated);
          }}
          onSelect={selectMentionCandidate}
        />
      )}
      {linkBar && (
        <div
          className="md-wysiwyg-link-bar"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              cancelLinkBar();
            } else if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              applyLink();
            }
          }}
        >
          <input
            ref={linkInputRef}
            type="url"
            className="md-wysiwyg-link-input"
            aria-label={tr("链接地址")}
            placeholder="https://"
            value={linkBar.href}
            onChange={(e) =>
              setLinkBar((cur) => (cur ? { ...cur, href: e.target.value } : null))
            }
          />
          <button
            type="button"
            className="md-wysiwyg-link-btn is-apply"
            aria-label={tr("确认链接")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={applyLink}
          >
            <Check size={14} />
          </button>
          {linkBar.hasExisting && (
            <button
              type="button"
              className="md-wysiwyg-link-btn"
              aria-label={tr("移除链接")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={clearLink}
            >
              <Unlink size={14} />
            </button>
          )}
          <button
            type="button"
            className="md-wysiwyg-link-btn"
            aria-label={tr("取消")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={cancelLinkBar}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
