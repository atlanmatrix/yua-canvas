import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { t as tr } from "./i18n";
import { Check, Unlink, X } from "./icons";
import type { Node as PmNode } from "prosemirror-model";
import { EditorView, type NodeView } from "prosemirror-view";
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

export type MarkdownWysiwygHandle = {
  focus: () => void;
  runCommand: (cmd: MarkdownCommand) => void;
  getMarkdown: () => string;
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
    boxWrap.className = "md-wysiwyg-task-checkbox";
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
}: {
  value: string;
  wrap?: boolean;
  disabled?: boolean;
  editorRef?: Ref<MarkdownWysiwygHandle>;
  onChange: (markdown: string) => void;
  onActiveStateChange?: (state: ActiveMarkdownState) => void;
  onFinish?: (cancelled?: boolean) => void;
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

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onActiveStateChangeRef = useRef(onActiveStateChange);
  onActiveStateChangeRef.current = onActiveStateChange;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const lastRawValueRef = useRef(value);
  const lastSerializedRef = useRef("");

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
    }),
    [focusEditor, runCommand],
  );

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
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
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
      },
    });

    viewRef.current = view;
    if (!disabledRef.current) {
      requestAnimationFrame(() => {
        if (viewRef.current === view && !disabledRef.current) {
          (view.dom as HTMLElement).focus({ preventScroll: true });
        }
      });
    }

    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, []);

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
      requestAnimationFrame(() => {
        if (viewRef.current === view) {
          (view.dom as HTMLElement).focus({ preventScroll: true });
        }
      });
    }
  }, [disabled]);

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
