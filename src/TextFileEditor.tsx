import { t as tr } from "./i18n";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeftRight,
  Bold,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileText,
  Italic,
  Link2,
  List,
  ListTodo,
  Pencil,
  Sparkles,
  Type,
  WrapText,
} from "./icons";
import type { Card } from "./storage";
import { fileMime } from "./files";
import { TextFilePreview } from "./TextFilePreview";
import { SelectField } from "./SelectField";
import { toggleMarkdownTaskLine } from "./markdownTasks";
import {
  MarkdownWysiwygEditor,
  type MarkdownWysiwygHandle,
} from "./MarkdownWysiwygEditor";
import {
  type ActiveMarkdownState,
  type MarkdownCommand,
} from "./markdownWysiwyg";
import {
  fileExtension,
  languageForFile,
  splitFileName,
  TEXT_FILE_TYPES,
  withFileExtension,
} from "./textFormats";
import {
  applyCompletion,
  applyMarkdownCommand,
  formatJsonText,
  getCompletions,
  handleSmartEnter,
  handleSmartKey,
  handleSmartTab,
  validateJson,
  type CompletionItem,
  type EditResult,
} from "./fileSmartComplete";

export type TextFormat = {
  encoding: "utf-8" | "utf-16le" | "utf-16be";
  bom: boolean;
  newline: "\n" | "\r\n" | "\r";
};

export type FileEditorPatch = Partial<
  Pick<
    Card,
    | "blob"
    | "mime"
    | "title"
    | "editableFile"
    | "textMode"
    | "markdownMode"
    | "contentAspectRatio"
  >
>;

export async function decodeTextFile(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? "utf-16le"
      : bytes[0] === 254 && bytes[1] === 255
        ? "utf-16be"
        : "utf-8";
  const bom =
    encoding !== "utf-8" ||
    (bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191);
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  const newline = (text.match(/\r\n|\r|\n/)?.[0] ||
    "\n") as TextFormat["newline"];
  return {
    text: text.replace(/\r\n?/g, "\n"),
    format: { encoding, bom, newline } as TextFormat,
  };
}

export function encodeTextFile(
  text: string,
  format: TextFormat,
  mime: string,
): Blob {
  const normalized = text
    .replace(/\r\n?/g, "\n")
    .replaceAll("\n", format.newline);
  if (format.encoding === "utf-8")
    return new Blob(
      [
        ...(format.bom ? [new Uint8Array([239, 187, 191])] : []),
        new TextEncoder().encode(normalized),
      ],
      { type: mime },
    );
  const bytes = new Uint8Array(normalized.length * 2 + (format.bom ? 2 : 0));
  const little = format.encoding === "utf-16le";
  if (format.bom) bytes.set(little ? [255, 254] : [254, 255]);
  const data = new DataView(bytes.buffer);
  for (let i = 0; i < normalized.length; i++)
    data.setUint16(
      i * 2 + (format.bom ? 2 : 0),
      normalized.charCodeAt(i),
      little,
    );
  return new Blob([bytes], { type: mime });
}

const LARGE_TEXT_THRESHOLD = 256 * 1024;
const RENAME_MIN_EXPANDED_WIDTH = 168;
const RENAME_EXPAND_DELTA = 44;
const RENAME_MAX_EXPANDED_WIDTH = 240;

function resolveDraftFileName(
  draftStem: string,
  suffix: string,
  fallback: string,
) {
  const trimmed = draftStem.trim();
  return trimmed ? `${trimmed}${suffix}` : fallback;
}
const COMPLETION_BADGES: Record<CompletionItem["kind"], string> = {
  key: "KEY",
  value: "VAL",
  snippet: "SNP",
  heading: "HD",
  language: "LNG",
  tag: "TAG",
  attr: "ATR",
  property: "CSS",
  keyword: "KW",
  identifier: "ID",
  anchor: "ANC",
  callout: "TIP",
};

function defaultWrapFor(
  textMode: Card["textMode"],
  name: string,
  mime?: string,
) {
  if (textMode) return textMode === "wrap";
  const lang = languageForFile(name);
  return (
    lang === "plaintext" ||
    lang === "markdown" ||
    (!lang && (mime === "text/plain" || mime === "text/markdown"))
  );
}

function measureTextareaCaret(
  textarea: HTMLTextAreaElement,
  cursor: number,
  wrap: boolean,
): { x: number; y: number; aboveY: number } {
  const rect = textarea.getBoundingClientRect();
  const scale = textarea.offsetWidth ? rect.width / textarea.offsetWidth : 1;
  const cs = getComputedStyle(textarea);
  const mirror = document.createElement("div");
  mirror.style.position = "fixed";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.top = "-99999px";
  mirror.style.left = "-99999px";
  mirror.style.boxSizing = cs.boxSizing;
  mirror.style.width = `${textarea.clientWidth}px`;
  mirror.style.font = cs.font;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.paddingTop = cs.paddingTop;
  mirror.style.paddingRight = cs.paddingRight;
  mirror.style.paddingBottom = cs.paddingBottom;
  mirror.style.paddingLeft = cs.paddingLeft;
  mirror.style.borderTopWidth = cs.borderTopWidth;
  mirror.style.borderLeftWidth = cs.borderLeftWidth;
  mirror.style.tabSize = cs.tabSize;
  mirror.style.whiteSpace = wrap ? "pre-wrap" : "pre";
  mirror.style.overflowWrap = wrap ? "anywhere" : "normal";
  mirror.style.wordBreak = wrap ? "break-word" : "normal";

  mirror.append(document.createTextNode(textarea.value.slice(0, cursor)));
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.append(marker);
  mirror.append(document.createTextNode(textarea.value.slice(cursor) || " "));
  document.body.append(mirror);

  const mirrorRect = mirror.getBoundingClientRect();
  const markerRect = marker.getBoundingClientRect();
  mirror.remove();

  const localX = Math.max(
    0,
    Math.min(
      textarea.clientWidth - 12,
      markerRect.left - mirrorRect.left - textarea.scrollLeft,
    ),
  );
  const lineH = parseFloat(cs.lineHeight) || 22;
  const localY = Math.max(
    0,
    Math.min(
      textarea.clientHeight,
      markerRect.top - mirrorRect.top - textarea.scrollTop,
    ),
  );
  return {
    x: rect.left + localX * scale,
    y: rect.top + (localY + lineH) * scale + 4,
    aboveY: rect.top + localY * scale - 4,
  };
}

export function InlineFileEditor({
  card,
  toolbarHost,
  inlineToolbar = false,
  onRegisterFlush,
  onChange,
  onFinish,
  onDownload,
}: {
  card: Card;
  toolbarHost: HTMLElement | null;
  inlineToolbar?: boolean;
  onRegisterFlush?: (fn: (() => void) | null) => void;
  onChange: (
    patch: FileEditorPatch,
    meta: { changed: boolean; hasContent: boolean },
  ) => void;
  onFinish: (cancelled?: boolean) => void;
  onDownload: () => void;
}) {
  const emptyInitial = !!card.blob && card.blob.size === 0;
  type EditorMode = "source" | "wysiwyg" | "preview";
  const initialLang = languageForFile(card.title || "") || "plaintext";
  const [markdownMode, setMarkdownMode] = useState<Card["markdownMode"]>(
    card.markdownMode,
  );
  const [mode, setMode] = useState<EditorMode>(() =>
    initialLang === "markdown" && card.markdownMode === "wysiwyg"
      ? "wysiwyg"
      : "source",
  );
  const previewing = mode === "preview";
  const [wysiwygActive, setWysiwygActive] = useState<ActiveMarkdownState>({
    bold: false,
    italic: false,
    code: false,
    strike: false,
    list: false,
    todo: false,
    link: false,
  });
  const [name, setName] = useState(card.title || "未命名.txt");
  const [nameDraft, setNameDraft] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameWidths, setRenameWidths] = useState<{
    from: number;
    to: number;
  }>();
  const [text, setText] = useState("");
  const [format, setFormat] = useState<TextFormat | undefined>(() =>
    emptyInitial ? { encoding: "utf-8", bom: false, newline: "\n" } : undefined,
  );
  const [wrap, setWrap] = useState(() =>
    defaultWrapFor(card.textMode, card.title, card.mime),
  );
  const [error, setError] = useState("");
  const [statusNotice, setStatusNotice] = useState("");
  const [copiedAt, setCopiedAt] = useState(0);
  const [completions, setCompletions] = useState<CompletionItem[]>([]);
  const [activeCompletion, setActiveCompletion] = useState(0);
  const [popupPos, setPopupPos] = useState<{
    left: number;
    top: number;
    above?: boolean;
  }>();
  const [editTick, setEditTick] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const wysiwygRef = useRef<MarkdownWysiwygHandle>(null);
  const completionListRef = useRef<HTMLDivElement>(null);
  const nameButtonRef = useRef<HTMLButtonElement>(null);
  const previousNameRef = useRef(name);
  const renameSuffixRef = useRef("");
  const renamingRef = useRef(false);
  const composingRef = useRef(false);
  const initialFocusAppliedRef = useRef(emptyInitial);

  const originalBlobRef = useRef<Blob | undefined>(card.blob);
  const originalTextRef = useRef("");
  const originalTitleRef = useRef(card.title || "未命名.txt");
  const originalTextModeRef = useRef<Card["textMode"]>(card.textMode);
  const originalMarkdownModeRef = useRef<Card["markdownMode"]>(
    card.markdownMode,
  );
  const originalSetRef = useRef(emptyInitial);
  const decodedBlobRef = useRef<Blob | undefined>(
    emptyInitial ? card.blob : undefined,
  );
  const lastEmittedBlobRef = useRef<Blob | undefined>(card.blob);
  const formatRef = useRef<TextFormat | undefined>(format);
  formatRef.current = format;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const emitNowRef = useRef<
    | ((
        nextText: string,
        nextName: string,
        nextWrap: boolean,
        nextMarkdownMode?: Card["markdownMode"],
      ) => void)
    | undefined
  >(undefined);

  const effectiveName = renaming
    ? resolveDraftFileName(
        nameDraft,
        renameSuffixRef.current,
        previousNameRef.current,
      )
    : name;
  const pendingEmitTimerRef = useRef<number | undefined>(undefined);
  const latestDraftRef = useRef({
    text: "",
    name: card.title || "未命名.txt",
    wrap: defaultWrapFor(card.textMode, card.title, card.mime),
    markdownMode: card.markdownMode as Card["markdownMode"],
  });
  latestDraftRef.current = {
    text,
    name: effectiveName,
    wrap,
    markdownMode,
  };

  const pendingSelectionRef = useRef<{
    start: number;
    end: number;
    trigger?: boolean;
    lang?: string;
  } | null>(null);

  useEffect(() => {
    if (!card.blob) return;
    if (
      card.blob === lastEmittedBlobRef.current &&
      decodedBlobRef.current !== undefined
    )
      return;
    let active = true;
    setError("");
    decodeTextFile(card.blob)
      .then((result) => {
        if (!active) return;
        formatRef.current = result.format;
        decodedBlobRef.current = card.blob;
        if (!originalSetRef.current) {
          originalTextRef.current = result.text;
          originalBlobRef.current = card.blob;
          originalSetRef.current = true;
        }
        setFormat(result.format);
        setText(result.text);
        if (latestDraftRef.current.name !== originalTitleRef.current) {
          emitNowRef.current?.(
            result.text,
            latestDraftRef.current.name,
            latestDraftRef.current.wrap,
            latestDraftRef.current.markdownMode,
          );
        }
        if (!initialFocusAppliedRef.current) {
          initialFocusAppliedRef.current = true;
          pendingSelectionRef.current = {
            start: result.text.length,
            end: result.text.length,
          };
        }
      })
      .catch(() => {
        if (active) setError(tr("无法解码此文件，原文件仍可下载"));
      });
    return () => {
      active = false;
    };
  }, [card.blob]);

  useEffect(() => {
    if (!copiedAt) return;
    const timer = window.setTimeout(() => setCopiedAt(0), 1500);
    return () => window.clearTimeout(timer);
  }, [copiedAt]);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = window.setTimeout(() => setStatusNotice(""), 2600);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  useEffect(() => {
    return () => {
      if (pendingEmitTimerRef.current !== undefined) {
        window.clearTimeout(pendingEmitTimerRef.current);
      }
    };
  }, []);

  const emitNow = useCallback(
    (
      nextText: string,
      nextName: string,
      nextWrap: boolean,
      nextMarkdownMode: Card["markdownMode"] = latestDraftRef.current
        .markdownMode,
    ) => {
      if (pendingEmitTimerRef.current !== undefined) {
        window.clearTimeout(pendingEmitTimerRef.current);
        pendingEmitTimerRef.current = undefined;
      }
      const fmt = formatRef.current;
      const origBlob = originalBlobRef.current;
      if (!fmt || !origBlob) return;
      const trimmedName =
        nextName.trim() || originalTitleRef.current || "未命名.txt";
      const renamed = trimmedName !== originalTitleRef.current;
      const declaredMime =
        renamed || card.editableFile
          ? fileMime(trimmedName)
          : origBlob.type || card.mime || "text/plain";
      const mime =
        renamed && declaredMime === "application/octet-stream"
          ? "text/plain"
          : declaredMime;
      const textUnchanged = nextText === originalTextRef.current;
      const blob = textUnchanged
        ? origBlob.slice(0, origBlob.size, mime)
        : encodeTextFile(nextText, fmt, mime);
      lastEmittedBlobRef.current = blob;
      decodedBlobRef.current = blob;
      const nextMode: Card["textMode"] = nextWrap ? "wrap" : "scroll";
      const changed =
        !textUnchanged ||
        renamed ||
        nextMode !== originalTextModeRef.current ||
        nextMarkdownMode !== originalMarkdownModeRef.current;
      const hasContent = nextText.trim().length > 0 || renamed;
      onChangeRef.current(
        {
          blob,
          mime,
          title: trimmedName,
          textMode: nextMode,
          markdownMode: nextMarkdownMode,
          contentAspectRatio: undefined,
          ...(renamed && declaredMime === "application/octet-stream"
            ? { editableFile: true }
            : {}),
        },
        { changed, hasContent },
      );
    },
    [card.editableFile, card.mime],
  );
  emitNowRef.current = emitNow;

  const scheduleEmit = useCallback(
    (
      nextText: string,
      nextName: string,
      nextWrap: boolean,
      nextMarkdownMode: Card["markdownMode"] = latestDraftRef.current
        .markdownMode,
    ) => {
      if (pendingEmitTimerRef.current !== undefined) {
        window.clearTimeout(pendingEmitTimerRef.current);
        pendingEmitTimerRef.current = undefined;
      }
      if (nextText.length > LARGE_TEXT_THRESHOLD) {
        pendingEmitTimerRef.current = window.setTimeout(() => {
          emitNow(nextText, nextName, nextWrap, nextMarkdownMode);
        }, 150);
      } else {
        emitNow(nextText, nextName, nextWrap, nextMarkdownMode);
      }
    },
    [emitNow],
  );

  const onRegisterFlushRef = useRef(onRegisterFlush);
  onRegisterFlushRef.current = onRegisterFlush;

  const flushEmit = useCallback(() => {
    if (pendingEmitTimerRef.current !== undefined || latestDraftRef.current) {
      const {
        text: t,
        name: n,
        wrap: w,
        markdownMode: mm,
      } = latestDraftRef.current;
      if (formatRef.current && originalBlobRef.current) {
        emitNow(t, n, w, mm);
      }
    }
  }, [emitNow]);

  useEffect(() => {
    onRegisterFlushRef.current?.(flushEmit);
    return () => {
      onRegisterFlushRef.current?.(null);
    };
  }, [flushEmit]);

  const cancelPendingEmit = useCallback(() => {
    if (pendingEmitTimerRef.current !== undefined) {
      window.clearTimeout(pendingEmitTimerRef.current);
      pendingEmitTimerRef.current = undefined;
    }
  }, []);

  const language = languageForFile(effectiveName.trim()) || "plaintext";
  const extension = fileExtension(effectiveName.trim());
  const effectiveMime = useMemo(() => {
    const m = fileMime(effectiveName.trim() || card.title);
    return m === "application/octet-stream" ? "text/plain" : m;
  }, [effectiveName, card.title]);

  const jsonDiagnostic = useMemo(
    () => (language === "json" && !previewing ? validateJson(text) : undefined),
    [language, previewing, text],
  );

  const types = useMemo(() => {
    const list = TEXT_FILE_TYPES.map((type) => ({
      value: type.extension,
      label: `${type.language === "plaintext" ? tr("纯文本") : type.language} (.${type.extension})`,
      shortLabel: `.${type.extension}`,
    }));
    list.unshift({
      value: "",
      label: tr("无后缀"),
      shortLabel: tr("无后缀"),
    });
    if (extension && !list.some((type) => type.value === extension)) {
      list.unshift({
        value: extension,
        label: `.${extension}`,
        shortLabel: `.${extension}`,
      });
    }
    return list;
  }, [extension]);

  const positionPopup = useCallback(
    (cursor: number, itemCount: number) => {
      const el = textareaRef.current;
      if (!el || itemCount === 0) {
        setPopupPos(undefined);
        return;
      }
      const caret = measureTextareaCaret(el, cursor, wrap);
      const menuW = 260;
      const menuH = Math.min(240, itemCount * 32 + 12);
      const margin = 8;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const left = Math.max(margin, Math.min(caret.x, vw - menuW - margin));
      const spaceBelow = vh - caret.y - margin;
      if (spaceBelow < menuH && caret.aboveY > spaceBelow) {
        setPopupPos({
          left,
          top: Math.max(margin, caret.aboveY - menuH),
          above: true,
        });
      } else {
        setPopupPos({
          left,
          top: Math.max(margin, Math.min(caret.y, vh - menuH - margin)),
          above: false,
        });
      }
    },
    [wrap],
  );

  const refreshCompletions = useCallback(
    (
      sourceText: string,
      cursor: number,
      lang: string,
      manual: boolean,
    ) => {
      const items = getCompletions(sourceText, cursor, lang, manual);
      setCompletions(items);
      setActiveCompletion(0);
      if (items.length > 0) {
        positionPopup(cursor, items.length);
      } else {
        setPopupPos(undefined);
      }
    },
    [positionPopup],
  );

  useLayoutEffect(() => {
    const pending = pendingSelectionRef.current;
    if (!pending || !textareaRef.current) return;
    pendingSelectionRef.current = null;
    const el = textareaRef.current;
    el.focus({ preventScroll: true });
    el.setSelectionRange(pending.start, pending.end);
    if (pending.trigger) {
      refreshCompletions(
        el.value,
        pending.end,
        pending.lang || language,
        false,
      );
    }
  }, [text, format, mode, language, editTick, refreshCompletions]);

  useEffect(() => {
    if (!completions.length) return;
    const active = completionListRef.current?.querySelector(
      '[data-active="true"]',
    );
    active?.scrollIntoView({ block: "nearest" });
  }, [activeCompletion, completions]);

  const applyEdit = useCallback(
    (result: EditResult, triggerNext?: boolean, nextLang?: string) => {
      pendingSelectionRef.current = {
        start: result.selectionStart,
        end: result.selectionEnd,
        trigger: triggerNext ?? result.triggerCompletion,
        lang: nextLang,
      };
      latestDraftRef.current = {
        ...latestDraftRef.current,
        text: result.text,
      };
      setText(result.text);
      setEditTick((n) => n + 1);
      scheduleEmit(
        result.text,
        latestDraftRef.current.name,
        latestDraftRef.current.wrap,
      );
      if (!(triggerNext ?? result.triggerCompletion)) {
        setCompletions([]);
        setPopupPos(undefined);
      }
    },
    [scheduleEmit],
  );

  const acceptCompletion = useCallback(
    (item: CompletionItem) => {
      const res = applyCompletion(latestDraftRef.current.text, item);
      applyEdit(res, !!res.triggerCompletion);
    },
    [applyEdit],
  );

  const runMarkdownCmd = useCallback(
    (cmd: MarkdownCommand) => {
      if (mode === "wysiwyg" && language === "markdown") {
        wysiwygRef.current?.runCommand(cmd);
        return;
      }
      if (cmd === "strike") return;
      const el = textareaRef.current;
      if (!el) return;
      const start = el.selectionStart ?? text.length;
      const end = el.selectionEnd ?? text.length;
      const res = applyMarkdownCommand(text, start, end, cmd);
      applyEdit(res, false);
    },
    [mode, language, text, applyEdit],
  );

  const handlePreviewTaskToggle = useCallback(
    (line: number, checked: boolean) => {
      const currentText = latestDraftRef.current.text;
      const nextText = toggleMarkdownTaskLine(currentText, line, checked);
      if (nextText === currentText) return;
      latestDraftRef.current = { ...latestDraftRef.current, text: nextText };
      setText(nextText);
      emitNow(
        nextText,
        latestDraftRef.current.name,
        latestDraftRef.current.wrap,
        latestDraftRef.current.markdownMode,
      );
    },
    [emitNow],
  );

  const handleWysiwygChange = useCallback(
    (nextText: string) => {
      latestDraftRef.current = { ...latestDraftRef.current, text: nextText };
      setText(nextText);
      scheduleEmit(
        nextText,
        latestDraftRef.current.name,
        latestDraftRef.current.wrap,
        latestDraftRef.current.markdownMode,
      );
    },
    [scheduleEmit],
  );

  const formatJson = useCallback(() => {
    const formatted = formatJsonText(latestDraftRef.current.text);
    if (!formatted.ok) {
      setStatusNotice(
        tr(
          "第 {0} 行第 {1} 列：{2}",
          formatted.diagnostic.line,
          formatted.diagnostic.column,
          formatted.diagnostic.message,
        ),
      );
      return;
    }
    setStatusNotice("");
    const len = formatted.text.length;
    applyEdit(
      { text: formatted.text, selectionStart: len, selectionEnd: len },
      false,
    );
  }, [applyEdit]);

  const startRename = () => {
    const buttonEl = nameButtonRef.current;
    const computedWidth = buttonEl
      ? parseFloat(getComputedStyle(buttonEl).width)
      : NaN;
    const fromWidth =
      Number.isFinite(computedWidth) && computedWidth > 0
        ? Math.round(computedWidth * 100) / 100
        : buttonEl?.offsetWidth || 96;
    const toWidth = Math.min(
      RENAME_MAX_EXPANDED_WIDTH,
      Math.max(
        RENAME_MIN_EXPANDED_WIDTH,
        Math.round(fromWidth) + RENAME_EXPAND_DELTA,
      ),
    );
    const { stem, suffix } = splitFileName(name);
    previousNameRef.current = name;
    renameSuffixRef.current = suffix;
    renamingRef.current = true;
    setNameDraft(stem);
    setRenameWidths({ from: fromWidth, to: toWidth });
    setRenaming(true);
  };

  const focusActiveEditor = () => {
    if (mode === "wysiwyg" && language === "markdown") {
      requestAnimationFrame(() => wysiwygRef.current?.focus());
    } else if (mode === "source") {
      requestAnimationFrame(() =>
        textareaRef.current?.focus({ preventScroll: true }),
      );
    }
  };

  const handleRenameCommit = (candidate: string, refocusTextarea: boolean) => {
    if (!renamingRef.current) return;
    renamingRef.current = false;
    const next = resolveDraftFileName(
      candidate,
      renameSuffixRef.current,
      previousNameRef.current,
    );
    latestDraftRef.current = { ...latestDraftRef.current, name: next };
    setName(next);
    setNameDraft("");
    setRenaming(false);
    setRenameWidths(undefined);
    emitNow(latestDraftRef.current.text, next, latestDraftRef.current.wrap);
    if (refocusTextarea && !previewing) {
      focusActiveEditor();
    }
  };

  const handleRenameCancel = () => {
    if (!renamingRef.current) return;
    renamingRef.current = false;
    latestDraftRef.current = {
      ...latestDraftRef.current,
      name: previousNameRef.current,
    };
    setName(previousNameRef.current);
    setNameDraft("");
    setRenaming(false);
    setRenameWidths(undefined);
    if (!previewing) {
      focusActiveEditor();
    }
  };

  const handleTypeChange = (nextExtension: string) => {
    const nextName = withFileExtension(
      latestDraftRef.current.name,
      nextExtension,
    );
    const nextLang = languageForFile(nextName.trim()) || "plaintext";
    let nextEditorMode = mode;
    let nextMarkdownMode = latestDraftRef.current.markdownMode;
    if (nextLang !== "markdown" && mode === "wysiwyg") {
      nextEditorMode = "source";
      setMode("source");
    } else if (
      nextLang === "markdown" &&
      mode === "source" &&
      nextMarkdownMode === "wysiwyg"
    ) {
      nextEditorMode = "wysiwyg";
      setMode("wysiwyg");
    }
    latestDraftRef.current = {
      ...latestDraftRef.current,
      name: nextName,
      markdownMode: nextMarkdownMode,
    };
    if (renamingRef.current) {
      renameSuffixRef.current = nextExtension ? "." + nextExtension : "";
      previousNameRef.current = nextName;
    }
    setName(nextName);
    setCompletions([]);
    setPopupPos(undefined);
    const nextWrap =
      card.textMode !== undefined
        ? wrap
        : defaultWrapFor(undefined, nextName, fileMime(nextName));
    setWrap(nextWrap);
    emitNow(latestDraftRef.current.text, nextName, nextWrap, nextMarkdownMode);
    if (nextEditorMode === "wysiwyg" && nextLang === "markdown") {
      requestAnimationFrame(() => wysiwygRef.current?.focus());
    } else if (nextEditorMode === "source") {
      requestAnimationFrame(() =>
        textareaRef.current?.focus({ preventScroll: true }),
      );
    }
  };

  const handleCopyContent = async () => {
    try {
      await navigator.clipboard?.writeText(latestDraftRef.current.text);
      setCopiedAt(performance.now());
    } catch {
      setStatusNotice(tr("复制失败，请允许访问剪贴板"));
    }
  };

  const toolbarContent = (
    <>
      <div
        className={"file-toolbar-name-wrap" + (renaming ? " is-renaming" : "")}
      >
        {renaming ? (
          <input
            aria-label={tr("文件名")}
            className="file-toolbar-name-input"
            size={1}
            style={
              renameWidths
                ? ({
                    "--file-name-from-width": `${renameWidths.from}px`,
                    "--file-name-to-width": `${renameWidths.to}px`,
                  } as CSSProperties)
                : undefined
            }
            value={nameDraft}
            autoFocus
            onFocus={(e) => e.target.select()}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={(e) => handleRenameCommit(e.target.value, false)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                handleRenameCommit(e.currentTarget.value, true);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                handleRenameCancel();
              }
            }}
          />
        ) : (
          <button
            ref={nameButtonRef}
            type="button"
            className="file-toolbar-name"
            aria-label={tr("文件名")}
            title={name}
            onClick={startRename}
          >
            <FileText size={14} aria-hidden="true" />
            <span>{name}</span>
          </button>
        )}
      </div>
      <SelectField
        ariaLabel={tr("文件类型")}
        hideLabel
        compact
        placement="portal"
        className="file-toolbar-type"
        menuClassName="canvas-editor"
        value={extension}
        options={types}
        onChange={handleTypeChange}
      />
      <span className="file-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className={"file-toolbar-btn" + (mode === "source" ? " active" : "")}
        aria-label={tr("编辑文件")}
        data-tooltip={language === "markdown" ? tr("源码编辑") : tr("编辑")}
        aria-pressed={mode === "source"}
        disabled={!format}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setCompletions([]);
          setPopupPos(undefined);
          setMode("source");
          if (language === "markdown" && markdownMode !== undefined) {
            setMarkdownMode("source");
            latestDraftRef.current = {
              ...latestDraftRef.current,
              markdownMode: "source",
            };
            emitNow(
              latestDraftRef.current.text,
              latestDraftRef.current.name,
              latestDraftRef.current.wrap,
              "source",
            );
          }
          requestAnimationFrame(() =>
            textareaRef.current?.focus({ preventScroll: true }),
          );
        }}
      >
        <Pencil size={15} />
      </button>
      {language === "markdown" && (
        <button
          type="button"
          className={
            "file-toolbar-btn" + (mode === "wysiwyg" ? " active" : "")
          }
          aria-label={tr("所见即所得")}
          data-tooltip={tr("所见即所得")}
          aria-pressed={mode === "wysiwyg"}
          disabled={!format}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            flushEmit();
            setCompletions([]);
            setPopupPos(undefined);
            setMarkdownMode("wysiwyg");
            latestDraftRef.current = {
              ...latestDraftRef.current,
              markdownMode: "wysiwyg",
            };
            setMode("wysiwyg");
            emitNow(
              latestDraftRef.current.text,
              latestDraftRef.current.name,
              latestDraftRef.current.wrap,
              "wysiwyg",
            );
            requestAnimationFrame(() => wysiwygRef.current?.focus());
          }}
        >
          <Type size={15} />
        </button>
      )}
      <button
        type="button"
        className={"file-toolbar-btn" + (mode === "preview" ? " active" : "")}
        aria-label={tr("预览文件")}
        data-tooltip={tr("预览")}
        aria-pressed={mode === "preview"}
        disabled={!format}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          flushEmit();
          setCompletions([]);
          setPopupPos(undefined);
          setMode("preview");
        }}
      >
        <Eye size={15} />
      </button>
      {!previewing && language === "markdown" && (
        <>
          <span className="file-toolbar-sep" aria-hidden="true" />
          <button
            type="button"
            className={
              "file-toolbar-btn" +
              (mode === "wysiwyg" && wysiwygActive.bold ? " active" : "")
            }
            aria-label={tr("加粗")}
            data-tooltip={tr("加粗 (⌘/Ctrl + B)")}
            aria-pressed={mode === "wysiwyg" ? wysiwygActive.bold : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runMarkdownCmd("bold")}
          >
            <Bold size={15} />
          </button>
          <button
            type="button"
            className={
              "file-toolbar-btn" +
              (mode === "wysiwyg" && wysiwygActive.italic ? " active" : "")
            }
            aria-label={tr("倾斜")}
            data-tooltip={tr("倾斜 (⌘/Ctrl + I)")}
            aria-pressed={mode === "wysiwyg" ? wysiwygActive.italic : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runMarkdownCmd("italic")}
          >
            <Italic size={15} />
          </button>
          <button
            type="button"
            className={
              "file-toolbar-btn" +
              (mode === "wysiwyg" && wysiwygActive.code ? " active" : "")
            }
            aria-label={tr("行内代码")}
            data-tooltip={tr("行内代码 (⌘/Ctrl + E)")}
            aria-pressed={mode === "wysiwyg" ? wysiwygActive.code : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runMarkdownCmd("code")}
          >
            <Code2 size={15} />
          </button>
          <button
            type="button"
            className={
              "file-toolbar-btn" +
              (mode === "wysiwyg" && wysiwygActive.list ? " active" : "")
            }
            aria-label={tr("无序列表")}
            data-tooltip={tr("无序列表")}
            aria-pressed={mode === "wysiwyg" ? wysiwygActive.list : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runMarkdownCmd("list")}
          >
            <List size={15} />
          </button>
          <button
            type="button"
            className={
              "file-toolbar-btn" +
              (mode === "wysiwyg" && wysiwygActive.todo ? " active" : "")
            }
            aria-label={tr("待办列表")}
            data-tooltip={tr("待办列表")}
            aria-pressed={mode === "wysiwyg" ? wysiwygActive.todo : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runMarkdownCmd("todo")}
          >
            <ListTodo size={15} />
          </button>
          <button
            type="button"
            className={
              "file-toolbar-btn" +
              (mode === "wysiwyg" && wysiwygActive.link ? " active" : "")
            }
            aria-label={tr("插入链接")}
            data-tooltip={tr("插入链接 (⌘/Ctrl + K)")}
            aria-pressed={mode === "wysiwyg" ? wysiwygActive.link : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runMarkdownCmd("link")}
          >
            <Link2 size={15} />
          </button>
        </>
      )}
      {!previewing && language === "json" && (
        <>
          <span className="file-toolbar-sep" aria-hidden="true" />
          <button
            type="button"
            className="file-toolbar-btn"
            aria-label={tr("格式化 JSON")}
            data-tooltip={tr("格式化 JSON (⇧⌥F)")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={formatJson}
          >
            <Sparkles size={15} />
          </button>
        </>
      )}
      <span className="file-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="file-toolbar-btn"
        aria-label={wrap ? tr("切换为滚动模式") : tr("切换为换行模式")}
        data-tooltip={wrap ? tr("滚动") : tr("换行")}
        aria-pressed={!wrap}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const nextWrap = !wrap;
          setWrap(nextWrap);
          emitNow(latestDraftRef.current.text, latestDraftRef.current.name, nextWrap);
        }}
      >
        {wrap ? <ArrowLeftRight size={15} /> : <WrapText size={15} />}
      </button>
      <button
        type="button"
        className="file-toolbar-btn"
        aria-label={tr("复制文件内容")}
        data-tooltip={tr(copiedAt ? "已复制" : "复制内容")}
        data-copied={copiedAt ? true : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void handleCopyContent()}
      >
        {copiedAt ? <Check size={15} /> : <Copy size={15} />}
      </button>
      <button
        type="button"
        className="file-toolbar-btn"
        aria-label={tr("下载原文件")}
        data-tooltip={tr("下载原文件")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          flushEmit();
          onDownload();
        }}
      >
        <Download size={15} />
      </button>
      <button
        type="button"
        className="file-toolbar-btn file-toolbar-done"
        aria-label={tr("完成编辑")}
        data-tooltip={tr("完成 (⌘/Ctrl + Enter)")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          flushEmit();
          onFinishRef.current(false);
        }}
      >
        <Check size={15} />
      </button>
    </>
  );

  return (
    <div
      className="inline-file-editor canvas-editor"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onWheel={(e) => {
        if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
      }}
      onBlur={(e) => {
        const related = e.relatedTarget as HTMLElement | null;
        if (related && !related.closest(".canvas-editor")) {
          flushEmit();
          onFinishRef.current(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          e.stopPropagation();
          cancelPendingEmit();
          onFinishRef.current(true);
        } else if (e.key !== "Escape") {
          e.stopPropagation();
        }
      }}
    >
      {toolbarHost ? (
        createPortal(toolbarContent, toolbarHost)
      ) : inlineToolbar ? (
        <div
          className="file-edit-toolbar file-edit-toolbar-inline canvas-editor"
          role="toolbar"
          aria-label={tr("文件编辑工具")}
        >
          {toolbarContent}
        </div>
      ) : null}
      {error && (
        <p className="inline-file-error" role="alert">
          {error}
        </p>
      )}
      {previewing ? (
        <div className="inline-file-preview">
          <TextFilePreview
            source={text}
            name={effectiveName.trim() || card.title}
            mime={effectiveMime}
            thumbnail
            wrap={wrap}
            onToggleTask={
              language === "markdown" ? handlePreviewTaskToggle : undefined
            }
          />
        </div>
      ) : mode === "wysiwyg" && language === "markdown" ? (
        <MarkdownWysiwygEditor
          editorRef={wysiwygRef}
          value={text}
          wrap={wrap}
          disabled={!format}
          onChange={handleWysiwygChange}
          onActiveStateChange={setWysiwygActive}
          onFinish={(cancelled) => {
            if (!cancelled) flushEmit();
            else cancelPendingEmit();
            onFinishRef.current(cancelled);
          }}
        />
      ) : (
        <textarea
          ref={textareaRef}
          className={"inline-file-textarea" + (wrap ? " is-wrap" : "")}
          aria-label={tr("文件内容")}
          value={text}
          autoFocus
          disabled={!format}
          spellCheck={false}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            composingRef.current = false;
            const pos =
              e.currentTarget.selectionStart ?? e.currentTarget.value.length;
            refreshCompletions(e.currentTarget.value, pos, language, false);
          }}
          onChange={(e) => {
            const nextText = e.target.value;
            const pos = e.target.selectionStart ?? nextText.length;
            setText(nextText);
            setStatusNotice("");
            scheduleEmit(nextText, effectiveName, wrap);
            if (!composingRef.current) {
              refreshCompletions(nextText, pos, language, false);
            }
          }}
          onClick={() => {
            if (completions.length) {
              setCompletions([]);
              setPopupPos(undefined);
            }
          }}
          onKeyDown={(e) => {
            if (
              e.nativeEvent.isComposing ||
              e.keyCode === 229 ||
              composingRef.current
            )
              return;
            const mod = e.ctrlKey || e.metaKey;
            const keyLower = e.key.toLowerCase();

            if (completions.length > 0) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                setActiveCompletion((i) => (i + 1) % completions.length);
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                setActiveCompletion(
                  (i) => (i - 1 + completions.length) % completions.length,
                );
                return;
              }
              if (
                e.key === "Tab" ||
                (e.key === "Enter" && !mod && !e.shiftKey && !e.altKey)
              ) {
                e.preventDefault();
                e.stopPropagation();
                acceptCompletion(completions[activeCompletion] || completions[0]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setCompletions([]);
                setPopupPos(undefined);
                return;
              }
            }

            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              cancelPendingEmit();
              onFinishRef.current(true);
              return;
            }
            if (mod && e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              flushEmit();
              onFinishRef.current(false);
              return;
            }
            if (mod && keyLower === "s" && !e.altKey) {
              e.preventDefault();
              e.stopPropagation();
              flushEmit();
              return;
            }
            if (
              (e.ctrlKey && e.key === " ") ||
              (e.altKey && e.key === "/")
            ) {
              e.preventDefault();
              e.stopPropagation();
              const pos = e.currentTarget.selectionStart ?? text.length;
              refreshCompletions(text, pos, language, true);
              return;
            }
            if (
              language === "json" &&
              e.shiftKey &&
              e.altKey &&
              keyLower === "f"
            ) {
              e.preventDefault();
              e.stopPropagation();
              formatJson();
              return;
            }
            if (
              language === "markdown" &&
              mod &&
              !e.altKey &&
              !e.shiftKey &&
              (keyLower === "b" ||
                keyLower === "i" ||
                keyLower === "e" ||
                keyLower === "k")
            ) {
              e.preventDefault();
              e.stopPropagation();
              const map = {
                b: "bold",
                i: "italic",
                e: "code",
                k: "link",
              } as const;
              runMarkdownCmd(map[keyLower as keyof typeof map]);
              return;
            }

            const start = e.currentTarget.selectionStart ?? text.length;
            const end = e.currentTarget.selectionEnd ?? start;

            if (e.key === "Tab" && !mod && !e.altKey) {
              e.preventDefault();
              e.stopPropagation();
              applyEdit(
                handleSmartTab(text, start, end, e.shiftKey, language),
                false,
              );
              return;
            }

            if (
              e.key === "Enter" &&
              !mod &&
              !e.shiftKey &&
              !e.altKey
            ) {
              const res = handleSmartEnter(text, start, end, language);
              if (res) {
                e.preventDefault();
                e.stopPropagation();
                applyEdit(res, false);
                return;
              }
            }

            if (
              !mod &&
              !e.altKey &&
              (e.key === "Backspace" ||
                e.key === "{" ||
                e.key === "}" ||
                e.key === "[" ||
                e.key === "]" ||
                e.key === "(" ||
                e.key === ")" ||
                e.key === '"' ||
                e.key === "'" ||
                e.key === "`" ||
                e.key === "*" ||
                e.key === "~" ||
                e.key === ">" ||
                e.key === ":")
            ) {
              const res = handleSmartKey(text, start, end, e.key, language);
              if (res) {
                e.preventDefault();
                e.stopPropagation();
                applyEdit(res, !!res.triggerCompletion);
              }
            }
          }}
        />
      )}
      {!previewing && (statusNotice || jsonDiagnostic) && (
        <div
          className={
            "inline-file-status " +
            (statusNotice || (jsonDiagnostic && !jsonDiagnostic.valid)
              ? "is-error"
              : "is-valid")
          }
          role={
            statusNotice || (jsonDiagnostic && !jsonDiagnostic.valid)
              ? "status"
              : undefined
          }
        >
          {statusNotice
            ? statusNotice
            : jsonDiagnostic && !jsonDiagnostic.valid
              ? tr(
                  "第 {0} 行第 {1} 列：{2}",
                  jsonDiagnostic.line,
                  jsonDiagnostic.column,
                  jsonDiagnostic.message,
                )
              : tr("JSON 有效")}
        </div>
      )}
      {mode === "source" &&
        completions.length > 0 &&
        popupPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={completionListRef}
            role="listbox"
            aria-label={tr("智能补全")}
            className="file-autocomplete-menu canvas-editor"
            style={{ left: popupPos.left, top: popupPos.top }}
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => {
              if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
            }}
          >
            {completions.map((item, i) => (
              <button
                key={item.label + ":" + item.kind + ":" + i}
                type="button"
                role="option"
                aria-selected={i === activeCompletion}
                data-active={i === activeCompletion}
                className="file-autocomplete-item"
                onMouseDown={(e) => e.preventDefault()}
                onPointerMove={() => setActiveCompletion(i)}
                onClick={() => acceptCompletion(item)}
              >
                <span className="file-autocomplete-badge">
                  {COMPLETION_BADGES[item.kind]}
                </span>
                <span className="file-autocomplete-label">{item.label}</span>
                {item.detail && (
                  <span className="file-autocomplete-detail">
                    {item.detail}
                  </span>
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

export { InlineFileEditor as TextFileEditor };
