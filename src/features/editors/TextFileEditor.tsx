import { t as tr } from "../../shared/i18n";
import {
  lazy,
  Suspense,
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
  ListChecks,
  ListTodo,
  NotebookPen,
  Pencil,
  Sparkles,
  Type,
  Users,
  WrapText,
  X,
} from "../../shared/icons";
import type { Card } from "../../data";
import {
  createContactFromManualInput,
  formatContactLabel,
  matchContact,
  type ContactEntry,
} from "../schedule/contactsData";
import {
  applyMeetingHeaderToMarkdown,
  buildMentionCandidates,
  detectMentionInTextBefore,
  isInsideMarkdownCodeAt,
  type MeetingMeta,
  type MentionCandidate,
} from "../schedule/meetingMinutes";
import {
  clampMentionMenuPosition,
  MeetingMentionMenu,
} from "../schedule/MeetingMentionMenu";
import { fileMime } from "../canvas/files";
import { TextFilePreview } from "./TextFilePreview";
import { SelectField } from "../../shared/SelectField";
import { toggleMarkdownTaskLine } from "./markdownTasks";
import type { MarkdownWysiwygHandle } from "./MarkdownWysiwygEditor";
const MarkdownWysiwygEditor = lazy(() =>
  import("./MarkdownWysiwygEditor").then((m) => ({
    default: m.MarkdownWysiwygEditor,
  })),
);
import {
  type ActiveMarkdownState,
  type MarkdownCommand,
} from "./markdownWysiwyg";
import {
  getMarkdownCursor,
  plainOffsetToSourceOffset,
  saveMarkdownCursor,
  savePreviewScrollTop,
  sourceOffsetToPlainOffset,
  type MarkdownActivationPoint,
} from "./markdownCursor";
import {
  fileExtension,
  languageForFile,
  splitFileName,
  TEXT_FILE_TYPES,
  withFileExtension,
} from "../canvas/textFormats";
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
    | "autoTitle"
    | "textMode"
    | "markdownMode"
    | "contentAspectRatio"
  >
> & {
  plainText?: string;
};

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
  activationPoint,
  contacts = [],
  onRegisterFlush,
  onChange,
  onFinish,
  onDownload,
  onUpdateMeetingMeta,
  onGenerateMeetingTodos,
  onConvertToMeeting,
  onConvertToMarkdown,
}: {
  card: Card;
  toolbarHost: HTMLElement | null;
  inlineToolbar?: boolean;
  activationPoint?: MarkdownActivationPoint | null;
  contacts?: ContactEntry[];
  onRegisterFlush?: (fn: (() => void) | null) => void;
  onChange: (
    patch: FileEditorPatch,
    meta: { changed: boolean; hasContent: boolean },
  ) => void;
  onFinish: (cancelled?: boolean) => void;
  onDownload: () => void;
  onUpdateMeetingMeta?: (patch: {
    topic?: string;
    attendees?: string[];
    attendeeIds?: string[];
    newContacts?: ContactEntry[];
  }) => void;
  onGenerateMeetingTodos?: (markdown: string) => void;
  onConvertToMeeting?: (markdown: string) => void;
  onConvertToMarkdown?: () => void;
}) {
  const emptyInitial = !!card.blob && card.blob.size === 0;
  type EditorMode = "source" | "wysiwyg" | "preview";
  const initialLang = languageForFile(card.title || "") || "plaintext";
  const savedCursorSnapshot = useMemo(
    () => getMarkdownCursor(card.id),
    [card.id],
  );
  const initialMdMode: Card["markdownMode"] | undefined =
    initialLang === "markdown"
      ? card.markdownMode === "source"
        ? "source"
        : "wysiwyg"
      : card.markdownMode;
  const [markdownMode, setMarkdownMode] = useState<Card["markdownMode"]>(
    initialMdMode,
  );
  const [mode, setMode] = useState<EditorMode>(() =>
    initialLang === "markdown" && card.markdownMode !== "source"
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
  const initialActivationRef = useRef<MarkdownActivationPoint | null>(
    activationPoint ?? null,
  );

  const originalBlobRef = useRef<Blob | undefined>(card.blob);
  const originalTextRef = useRef("");
  const originalTitleRef = useRef(card.title || "未命名.txt");
  const explicitlyRenamedRef = useRef(card.autoTitle === false);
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
    markdownMode: initialMdMode as Card["markdownMode"],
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
    scrollTop?: number;
    trigger?: boolean;
    lang?: string;
  } | null>(null);
  const [wysiwygRestore, setWysiwygRestore] = useState<{
    sourceOffset?: number;
    scrollTop?: number;
    activation?: MarkdownActivationPoint | null;
    seq: number;
  }>(() => ({
    activation: activationPoint ?? null,
    sourceOffset: activationPoint ? undefined : savedCursorSnapshot?.sourceOffset,
    scrollTop:
      activationPoint?.previewScrollTop ?? savedCursorSnapshot?.scrollTop,
    seq: 0,
  }));
  const persistMarkdownCursorRef = useRef<() => void>(() => {});
  const focusActiveEditorRef = useRef<() => void>(() => {});
  const meetingPopoverRef = useRef<HTMLDivElement>(null);
  const [meetingPopover, setMeetingPopover] = useState<{
    kind: "topic" | "attendees";
    left: number;
    top: number;
  } | null>(null);
  const [topicDraft, setTopicDraft] = useState(
    () => card.meeting?.topic || "",
  );
  const [attendeeInput, setAttendeeInput] = useState("");
  const [attendeeQuery, setAttendeeQuery] = useState("");
  const [sourceMention, setSourceMention] = useState<{
    from: number;
    to: number;
    query: string;
    position: { left: number; top: number };
  } | null>(null);
  const [sourceMentionIndex, setSourceMentionIndex] = useState(0);
  const dismissedSourceMentionRef = useRef<{
    from: number;
    query: string;
  } | null>(null);

  useEffect(() => {
    if (!renamingRef.current && card.title && card.title !== latestDraftRef.current.name) {
      setName(card.title);
      latestDraftRef.current = { ...latestDraftRef.current, name: card.title };
    }
  }, [card.title]);

  useEffect(() => {
    if (!card.meeting) {
      setMeetingPopover(null);
      setSourceMention(null);
      dismissedSourceMentionRef.current = null;
    }
  }, [card.meeting]);

  useEffect(() => {
    if (!sourceMention) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (target instanceof Element && target.closest(".meeting-mention-menu")) {
        return;
      }
      setSourceMention(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [sourceMention]);

  useEffect(() => {
    if (!meetingPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (meetingPopoverRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest("[data-meeting-popover-trigger]")
      ) {
        return;
      }
      setMeetingPopover(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setMeetingPopover(null);
        focusActiveEditorRef.current();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [meetingPopover]);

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
          const act = initialActivationRef.current;
          const saved = getMarkdownCursor(card.id);
          let startOffset = result.text.length;
          let targetScrollTop: number | undefined;
          if (act && act.plainOffset !== undefined) {
            startOffset = plainOffsetToSourceOffset(
              result.text,
              act.plainOffset,
            );
            targetScrollTop = act.previewScrollTop;
          } else if (saved) {
            startOffset = Math.max(
              0,
              Math.min(result.text.length, saved.sourceOffset),
            );
            targetScrollTop = saved.scrollTop;
          }
          pendingSelectionRef.current = {
            start: startOffset,
            end: startOffset,
            scrollTop: targetScrollTop,
          };
        }
      })
      .catch(() => {
        if (active) setError(tr("无法解码此文件，原文件仍可下载"));
      });
    return () => {
      active = false;
    };
  }, [card.blob, card.id]);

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
      persistMarkdownCursorRef.current();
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
          plainText: nextText,
          ...(renamed && declaredMime === "application/octet-stream"
            ? { editableFile: true }
            : {}),
          ...(explicitlyRenamedRef.current ? { autoTitle: false } : {}),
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

  const isMeetingCard = Boolean(card.meeting);
  const meetingAttendees = card.meeting?.attendees;
  const meetingAttendeeIds = card.meeting?.attendeeIds;

  const sourceMentionCandidates = useMemo(() => {
    if (!isMeetingCard || !sourceMention) return [];
    return buildMentionCandidates(
      contacts,
      meetingAttendees || [],
      meetingAttendeeIds || [],
      sourceMention.query,
    );
  }, [
    isMeetingCard,
    sourceMention,
    contacts,
    meetingAttendees,
    meetingAttendeeIds,
  ]);

  const refreshSourceMention = useCallback(
    (sourceText: string, cursor: number): boolean => {
      const el = textareaRef.current;
      if (!isMeetingCard || !el || isInsideMarkdownCodeAt(sourceText, cursor)) {
        dismissedSourceMentionRef.current = null;
        setSourceMention(null);
        return false;
      }
      const lineStart = sourceText.lastIndexOf("\n", cursor - 1) + 1;
      const textBefore = sourceText.slice(lineStart, cursor);
      const hit = detectMentionInTextBefore(textBefore, (q) =>
        buildMentionCandidates(
          contacts,
          meetingAttendees || [],
          meetingAttendeeIds || [],
          q,
        ).some((c) => !c.isNew),
      );
      if (!hit) {
        dismissedSourceMentionRef.current = null;
        setSourceMention(null);
        return false;
      }
      const from = lineStart + hit.atOffset;
      if (
        dismissedSourceMentionRef.current &&
        dismissedSourceMentionRef.current.from === from &&
        dismissedSourceMentionRef.current.query === hit.query
      ) {
        setSourceMention(null);
        return false;
      }
      dismissedSourceMentionRef.current = null;
      const nextCandidates = buildMentionCandidates(
        contacts,
        meetingAttendees || [],
        meetingAttendeeIds || [],
        hit.query,
      );
      const caret = measureTextareaCaret(el, from, wrap);
      const lineH = parseFloat(getComputedStyle(el).lineHeight) || 22;
      const position = clampMentionMenuPosition(
        {
          left: caret.x,
          top: caret.aboveY + 4,
          bottom: caret.aboveY + 4 + lineH,
        },
        nextCandidates.length,
      );
      setSourceMention((prev) => {
        if (!prev || prev.from !== from || prev.query !== hit.query) {
          setSourceMentionIndex(0);
        }
        return { from, to: cursor, query: hit.query, position };
      });
      setCompletions([]);
      setPopupPos(undefined);
      return true;
    },
    [isMeetingCard, contacts, meetingAttendees, meetingAttendeeIds, wrap],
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
    if (pending.scrollTop !== undefined) {
      el.scrollTop = Math.max(0, pending.scrollTop);
    }
    if (pending.trigger) {
      refreshCompletions(
        el.value,
        pending.end,
        pending.lang || language,
        false,
      );
    }
  }, [text, format, mode, language, editTick, refreshCompletions]);

  const persistMarkdownCursor = useCallback(
    (targetMode?: "wysiwyg" | "source") => {
      if (language !== "markdown") return;
      if (mode === "wysiwyg") {
        const info = wysiwygRef.current?.getCursorInfo();
        if (!info) return;
        saveMarkdownCursor(card.id, {
          sourceOffset: info.sourceOffset,
          scrollTop: info.scrollTop,
          plainOffset: info.plainOffset,
          mode: targetMode ?? "wysiwyg",
        });
        savePreviewScrollTop(card.id, info.scrollTop);
      } else if (mode === "source") {
        const el = textareaRef.current;
        if (!el) return;
        const sourceOffset =
          el.selectionStart ?? latestDraftRef.current.text.length;
        const scrollTop = el.scrollTop || 0;
        saveMarkdownCursor(card.id, {
          sourceOffset,
          scrollTop,
          mode: targetMode ?? "source",
        });
        savePreviewScrollTop(card.id, scrollTop);
      }
    },
    [card.id, language, mode],
  );
  persistMarkdownCursorRef.current = () => persistMarkdownCursor();

  const switchMarkdownMode = useCallback(
    (next: "wysiwyg" | "source") => {
      if (language !== "markdown" || !format || mode === next) return;
      flushEmit();
      setCompletions([]);
      setPopupPos(undefined);
      setSourceMention(null);
      dismissedSourceMentionRef.current = null;
      if (next === "source") {
        const info = wysiwygRef.current?.getCursorInfo();
        const sourceOffset = info?.sourceOffset ?? 0;
        const scrollTop = info?.scrollTop ?? 0;
        saveMarkdownCursor(card.id, {
          sourceOffset,
          scrollTop,
          plainOffset: info?.plainOffset,
          mode: "source",
        });
        savePreviewScrollTop(card.id, scrollTop);
        pendingSelectionRef.current = {
          start: sourceOffset,
          end: sourceOffset,
          scrollTop,
        };
      } else {
        const el = textareaRef.current;
        const currentText = latestDraftRef.current.text;
        const sourceOffset = el
          ? (el.selectionStart ?? currentText.length)
          : (getMarkdownCursor(card.id)?.sourceOffset ?? 0);
        const scrollTop = el
          ? el.scrollTop || 0
          : (getMarkdownCursor(card.id)?.scrollTop ?? 0);
        saveMarkdownCursor(card.id, {
          sourceOffset,
          scrollTop,
          mode: "wysiwyg",
        });
        savePreviewScrollTop(card.id, scrollTop);
        initialActivationRef.current = null;
        setWysiwygRestore((prev) => ({
          sourceOffset,
          scrollTop,
          activation: null,
          seq: prev.seq + 1,
        }));
      }
      setMarkdownMode(next);
      latestDraftRef.current = {
        ...latestDraftRef.current,
        markdownMode: next,
      };
      setMode(next);
      emitNow(
        latestDraftRef.current.text,
        latestDraftRef.current.name,
        latestDraftRef.current.wrap,
        next,
      );
      if (next === "source") {
        requestAnimationFrame(() =>
          textareaRef.current?.focus({ preventScroll: true }),
        );
      } else {
        requestAnimationFrame(() => wysiwygRef.current?.focus());
      }
    },
    [card.id, emitNow, flushEmit, format, language, mode],
  );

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

  const acceptSourceMention = useCallback(
    (candidate: MentionCandidate) => {
      if (!sourceMention) return;
      const curText = latestDraftRef.current.text;
      const inserted = `@${candidate.name} `;
      const nextText =
        curText.slice(0, sourceMention.from) +
        inserted +
        curText.slice(sourceMention.to);
      const nextPos = sourceMention.from + inserted.length;
      dismissedSourceMentionRef.current = null;
      setSourceMention(null);
      applyEdit(
        { text: nextText, selectionStart: nextPos, selectionEnd: nextPos },
        false,
      );
      if (candidate.isNew) {
        onUpdateMeetingMeta?.({
          newContacts: [createContactFromManualInput(candidate.name)],
        });
      }
    },
    [sourceMention, applyEdit, onUpdateMeetingMeta],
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
  focusActiveEditorRef.current = focusActiveEditor;

  const closeMeetingPopover = () => {
    setMeetingPopover(null);
    focusActiveEditor();
  };

  const handleRenameCommit = (candidate: string, refocusTextarea: boolean) => {
    if (!renamingRef.current) return;
    renamingRef.current = false;
    const rawNext = resolveDraftFileName(
      candidate,
      renameSuffixRef.current,
      previousNameRef.current,
    );
    const next = card.meeting ? withFileExtension(rawNext, "md") : rawNext;
    if (next !== previousNameRef.current) {
      explicitlyRenamedRef.current = true;
    }
    latestDraftRef.current = { ...latestDraftRef.current, name: next };
    setName(next);
    setNameDraft("");
    setRenaming(false);
    setRenameWidths(undefined);
    emitNow(latestDraftRef.current.text, next, latestDraftRef.current.wrap);
    if (card.meeting) {
      const stem = splitFileName(next).stem.trim();
      if (stem && stem !== card.meeting.topic) {
        onUpdateMeetingMeta?.({ topic: stem });
      }
    }
    if (refocusTextarea && !previewing) {
      focusActiveEditor();
    }
  };

  const applyMeetingTextAndName = (nextMd: string, nextTitle?: string) => {
    const resolvedTitle = nextTitle || latestDraftRef.current.name;
    latestDraftRef.current = {
      ...latestDraftRef.current,
      text: nextMd,
      name: resolvedTitle,
    };
    setText(nextMd);
    if (nextTitle) {
      setName(nextTitle);
    }
    emitNow(
      nextMd,
      resolvedTitle,
      latestDraftRef.current.wrap,
      latestDraftRef.current.markdownMode,
    );
  };

  const openMeetingPopover = (
    kind: "topic" | "attendees",
    triggerEl: HTMLButtonElement,
  ) => {
    if (meetingPopover?.kind === kind) {
      closeMeetingPopover();
      return;
    }
    const r = triggerEl.getBoundingClientRect();
    const width = 304;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const left = Math.max(8, Math.min(r.left, vw - width - 8));
    const top = Math.max(8, r.bottom + 8);
    if (kind === "topic") {
      setTopicDraft(card.meeting?.topic || splitFileName(effectiveName).stem);
    } else {
      setAttendeeQuery("");
    }
    setMeetingPopover({ kind, left, top });
  };

  const commitMeetingTopic = () => {
    if (!card.meeting) return;
    const cleanTopic = topicDraft.trim() || tr("会议纪要");
    const nextFileName = `${cleanTopic}.md`;
    const nextMd = applyMeetingHeaderToMarkdown(latestDraftRef.current.text, {
      topic: cleanTopic,
    });
    applyMeetingTextAndName(nextMd, nextFileName);
    onUpdateMeetingMeta?.({ topic: cleanTopic });
    closeMeetingPopover();
  };

  const commitMeetingAttendees = (
    attendees: string[],
    attendeeIds: string[],
    newContacts?: ContactEntry[],
  ) => {
    if (!card.meeting) return;
    const nextMd = applyMeetingHeaderToMarkdown(latestDraftRef.current.text, {
      attendees,
    });
    applyMeetingTextAndName(nextMd);
    onUpdateMeetingMeta?.({
      attendees,
      attendeeIds,
      ...(newContacts?.length ? { newContacts } : {}),
    });
  };

  const addManualAttendees = (rawInput: string) => {
    if (!card.meeting) return;
    const tokens = rawInput
      .split(/[,，、;\n]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!tokens.length) return;
    const knownContacts: ContactEntry[] = [...contacts];
    const newContacts: ContactEntry[] = [];
    const nextAttendees = [...(card.meeting.attendees || [])];
    const nextIds = [...(card.meeting.attendeeIds || [])];
    for (const token of tokens) {
      const existing = matchContact(knownContacts, token);
      if (existing) {
        const label = formatContactLabel(existing);
        if (!nextAttendees.includes(label)) nextAttendees.push(label);
        if (!nextIds.includes(existing.id)) nextIds.push(existing.id);
      } else {
        const created = createContactFromManualInput(token);
        knownContacts.push(created);
        newContacts.push(created);
        const label = formatContactLabel(created);
        if (!nextAttendees.includes(label)) nextAttendees.push(label);
        if (!nextIds.includes(created.id)) nextIds.push(created.id);
      }
    }
    setAttendeeInput("");
    commitMeetingAttendees(nextAttendees, nextIds, newContacts);
  };

  const toggleContactAttendee = (contact: ContactEntry) => {
    if (!card.meeting) return;
    const label = formatContactLabel(contact);
    const curNames = [...(card.meeting.attendees || [])];
    const curIds = [...(card.meeting.attendeeIds || [])];
    const hasContact =
      curIds.includes(contact.id) ||
      curNames.includes(label) ||
      curNames.includes(contact.name);
    if (hasContact) {
      const nextNames = curNames.filter(
        (n) => n !== label && n !== contact.name,
      );
      const nextIds = curIds.filter((id) => id !== contact.id);
      commitMeetingAttendees(nextNames, nextIds);
    } else {
      if (!curNames.includes(label)) curNames.push(label);
      if (!curIds.includes(contact.id)) curIds.push(contact.id);
      commitMeetingAttendees(curNames, curIds);
    }
  };

  const removeAttendeeChip = (label: string) => {
    if (!card.meeting) return;
    const matched = matchContact(contacts, label);
    const nextNames = (card.meeting.attendees || []).filter((n) => n !== label);
    const nextIds = matched
      ? (card.meeting.attendeeIds || []).filter((id) => id !== matched.id)
      : card.meeting.attendeeIds || [];
    commitMeetingAttendees(nextNames, nextIds);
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
    if (card.meeting) return;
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
    } else if (nextLang === "markdown" && mode !== "wysiwyg") {
      const targetMdMode =
        nextMarkdownMode === "source" ? "source" : "wysiwyg";
      nextMarkdownMode = targetMdMode;
      setMarkdownMode(targetMdMode);
      nextEditorMode = targetMdMode;
      setMode(targetMdMode);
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
    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement.closest(".file-edit-toolbar")
    ) {
      document.activeElement.blur();
    }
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
      {card.meeting ? (
        <>
          <span
            className="meeting-md-badge"
            aria-label={tr("会议纪要格式")}
            title={tr("会议纪要固定为 Markdown 格式")}
          >
            .md
          </span>
          <button
            type="button"
            data-meeting-popover-trigger="topic"
            className={
              "file-toolbar-btn" +
              (meetingPopover?.kind === "topic" ? " active" : "")
            }
            aria-label={tr("会议主题")}
            data-tooltip={tr("会议主题")}
            aria-pressed={meetingPopover?.kind === "topic"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => openMeetingPopover("topic", e.currentTarget)}
          >
            <NotebookPen size={15} />
          </button>
          <button
            type="button"
            data-meeting-popover-trigger="attendees"
            className={
              "file-toolbar-btn" +
              (meetingPopover?.kind === "attendees" ? " active" : "")
            }
            aria-label={tr("参会人员")}
            data-tooltip={tr("参会人员")}
            aria-pressed={meetingPopover?.kind === "attendees"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => openMeetingPopover("attendees", e.currentTarget)}
          >
            <Users size={15} />
          </button>
          <button
            type="button"
            className="file-toolbar-btn"
            aria-label={tr("生成 TODO")}
            data-tooltip={tr("生成 TODO")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              flushEmit();
              onGenerateMeetingTodos?.(latestDraftRef.current.text);
            }}
          >
            <ListChecks size={15} />
          </button>
          {onConvertToMarkdown && (
            <button
              type="button"
              className="file-toolbar-btn"
              aria-label={tr("转为 Markdown 文档")}
              data-tooltip={tr("转为 Markdown 文档")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setMeetingPopover(null);
                setSourceMention(null);
                flushEmit();
                onConvertToMarkdown();
              }}
            >
              <FileText size={15} />
            </button>
          )}
        </>
      ) : (
        <>
          <SelectField
            ariaLabel={tr("文件类型")}
            hideLabel
            compact
            restoreFocusOnSelect={false}
            placement="portal"
            className="file-toolbar-type"
            menuClassName="canvas-editor"
            value={extension}
            options={types}
            onChange={handleTypeChange}
          />
          {language === "markdown" && onConvertToMeeting && (
            <button
              type="button"
              className="file-toolbar-btn"
              aria-label={tr("转为会议纪要")}
              data-tooltip={tr("转为会议纪要")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                flushEmit();
                onConvertToMeeting(latestDraftRef.current.text);
              }}
            >
              <NotebookPen size={15} />
            </button>
          )}
        </>
      )}
      <span className="file-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className={"file-toolbar-btn" + (mode === "source" ? " active" : "")}
        aria-label={tr("编辑文件")}
        data-tooltip={
          language === "markdown" ? tr("源码编辑 (⌘/Ctrl + /)") : tr("编辑")
        }
        aria-pressed={mode === "source"}
        disabled={!format}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (language === "markdown") {
            switchMarkdownMode("source");
            return;
          }
          setCompletions([]);
          setPopupPos(undefined);
          setMode("source");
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
          data-tooltip={tr("所见即所得 (⌘/Ctrl + /)")}
          aria-pressed={mode === "wysiwyg"}
          disabled={!format}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => switchMarkdownMode("wysiwyg")}
        >
          <Type size={15} />
        </button>
      )}
      {language !== "markdown" && (
        <button
          type="button"
          className={
            "file-toolbar-btn" + (mode === "preview" ? " active" : "")
          }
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
      )}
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
          persistMarkdownCursor();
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
        if (!related || !related.closest(".canvas-editor")) {
          persistMarkdownCursor();
        }
        if (related && !related.closest(".canvas-editor")) {
          flushEmit();
          onFinishRef.current(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          e.stopPropagation();
          persistMarkdownCursor();
          cancelPendingEmit();
          onFinishRef.current(true);
        } else if (
          language === "markdown" &&
          format &&
          (e.ctrlKey || e.metaKey) &&
          !e.altKey &&
          !e.nativeEvent.isComposing &&
          e.keyCode !== 229 &&
          (e.key === "/" || e.code === "Slash")
        ) {
          e.preventDefault();
          e.stopPropagation();
          switchMarkdownMode(mode === "wysiwyg" ? "source" : "wysiwyg");
        } else if (
          (e.ctrlKey || e.metaKey) &&
          !e.altKey &&
          !e.shiftKey &&
          !e.nativeEvent.isComposing &&
          e.keyCode !== 229 &&
          e.key.toLowerCase() === "s"
        ) {
          e.preventDefault();
          e.stopPropagation();
          flushEmit();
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
        <Suspense fallback={null}>
          <MarkdownWysiwygEditor
            key={wysiwygRestore.seq}
            editorRef={wysiwygRef}
            value={text}
            wrap={wrap}
            disabled={!format}
            initialActivation={wysiwygRestore.activation}
            initialSourceOffset={wysiwygRestore.sourceOffset}
            initialScrollTop={wysiwygRestore.scrollTop}
            onChange={handleWysiwygChange}
            onActiveStateChange={setWysiwygActive}
            onToggleMode={() => switchMarkdownMode("source")}
            mentionContacts={card.meeting ? contacts : undefined}
            mentionAttendees={card.meeting?.attendees}
            mentionAttendeeIds={card.meeting?.attendeeIds}
            onAddMentionContact={
              card.meeting
                ? (contact) =>
                    onUpdateMeetingMeta?.({ newContacts: [contact] })
                : undefined
            }
            onCursorSnapshot={(snap) => {
              saveMarkdownCursor(card.id, { ...snap, mode: "wysiwyg" });
              savePreviewScrollTop(card.id, snap.scrollTop);
            }}
            onFinish={(cancelled) => {
              persistMarkdownCursor();
              if (!cancelled) flushEmit();
              else cancelPendingEmit();
              onFinishRef.current(cancelled);
            }}
          />
        </Suspense>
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
            if (!refreshSourceMention(e.currentTarget.value, pos)) {
              refreshCompletions(e.currentTarget.value, pos, language, false);
            }
          }}
          onChange={(e) => {
            const nextText = e.target.value;
            const pos = e.target.selectionStart ?? nextText.length;
            setText(nextText);
            setStatusNotice("");
            scheduleEmit(nextText, effectiveName, wrap);
            if (!composingRef.current) {
              if (!refreshSourceMention(nextText, pos)) {
                refreshCompletions(nextText, pos, language, false);
              }
            }
          }}
          onScroll={() => {
            persistMarkdownCursor();
            if (sourceMention) setSourceMention(null);
          }}
          onSelect={() => persistMarkdownCursor()}
          onKeyUp={(e) => {
            persistMarkdownCursor();
            if (
              sourceMention &&
              (e.key === "ArrowUp" ||
                e.key === "ArrowDown" ||
                e.key === "Enter" ||
                e.key === "Tab" ||
                e.key === "Escape")
            ) {
              return;
            }
            if (!composingRef.current && isMeetingCard) {
              const pos =
                e.currentTarget.selectionStart ?? e.currentTarget.value.length;
              refreshSourceMention(e.currentTarget.value, pos);
            }
          }}
          onMouseUp={() => persistMarkdownCursor()}
          onClick={(e) => {
            if (completions.length) {
              setCompletions([]);
              setPopupPos(undefined);
            }
            if (isMeetingCard) {
              const pos =
                e.currentTarget.selectionStart ?? e.currentTarget.value.length;
              refreshSourceMention(e.currentTarget.value, pos);
            }
            persistMarkdownCursor();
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

            if (isMeetingCard && sourceMention) {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                dismissedSourceMentionRef.current = {
                  from: sourceMention.from,
                  query: sourceMention.query,
                };
                setSourceMention(null);
                return;
              }
              if (sourceMentionCandidates.length > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  e.stopPropagation();
                  setSourceMentionIndex(
                    (i) => (i + 1) % sourceMentionCandidates.length,
                  );
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  e.stopPropagation();
                  setSourceMentionIndex(
                    (i) =>
                      (i - 1 + sourceMentionCandidates.length) %
                      sourceMentionCandidates.length,
                  );
                  return;
                }
                if (
                  e.key === "Tab" ||
                  (e.key === "Enter" && !mod && !e.shiftKey && !e.altKey)
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                  acceptSourceMention(
                    sourceMentionCandidates[sourceMentionIndex] ||
                      sourceMentionCandidates[0],
                  );
                  return;
                }
              }
            }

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
            if (mod && keyLower === "s" && !e.altKey && !e.shiftKey) {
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
              (e.key === "/" || e.code === "Slash")
            ) {
              e.preventDefault();
              e.stopPropagation();
              switchMarkdownMode("wysiwyg");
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
      {mode === "source" && isMeetingCard && sourceMention && (
        <MeetingMentionMenu
          position={sourceMention.position}
          candidates={sourceMentionCandidates}
          activeIndex={Math.min(
            sourceMentionIndex,
            Math.max(0, sourceMentionCandidates.length - 1),
          )}
          onHoverIndex={setSourceMentionIndex}
          onSelect={acceptSourceMention}
        />
      )}
      {meetingPopover &&
        card.meeting &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={meetingPopoverRef}
            className="meeting-toolbar-popover canvas-editor"
            role="dialog"
            aria-label={
              meetingPopover.kind === "topic"
                ? tr("会议主题")
                : tr("参会人员")
            }
            style={{ left: meetingPopover.left, top: meetingPopover.top }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onWheel={(e) => {
              if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                closeMeetingPopover();
              } else {
                e.stopPropagation();
              }
            }}
          >
            <div className="meeting-popover-head">
              <span>
                {meetingPopover.kind === "topic"
                  ? tr("设置会议主题")
                  : tr("选择或添加参会人员")}
              </span>
              <button
                type="button"
                className="meeting-popover-close"
                aria-label={tr("关闭")}
                onClick={closeMeetingPopover}
              >
                <X size={14} />
              </button>
            </div>
            {meetingPopover.kind === "topic" ? (
              <form
                className="meeting-popover-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  commitMeetingTopic();
                }}
              >
                <input
                  type="text"
                  className="meeting-popover-input"
                  aria-label={tr("会议主题")}
                  placeholder={tr("输入会议主题")}
                  value={topicDraft}
                  autoFocus
                  onChange={(e) => setTopicDraft(e.target.value)}
                />
                <button type="submit" className="meeting-popover-submit">
                  {tr("应用")}
                </button>
              </form>
            ) : (
              <>
                {(card.meeting.attendees || []).length > 0 && (
                  <div className="meeting-attendee-chips">
                    {(card.meeting.attendees || []).map((label) => (
                      <span key={label} className="meeting-attendee-chip">
                        <span>{label}</span>
                        <button
                          type="button"
                          aria-label={tr("移除 {0}", label)}
                          onClick={() => removeAttendeeChip(label)}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <form
                  className="meeting-popover-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    addManualAttendees(attendeeInput);
                  }}
                >
                  <input
                    type="text"
                    className="meeting-popover-input"
                    aria-label={tr("添加参会人员")}
                    placeholder={tr("手动输入姓名或邮箱，回车添加")}
                    value={attendeeInput}
                    autoFocus
                    onChange={(e) => setAttendeeInput(e.target.value)}
                  />
                  <button type="submit" className="meeting-popover-submit">
                    {tr("添加")}
                  </button>
                </form>
                {contacts.length > 0 && (
                  <>
                    <input
                      type="search"
                      className="meeting-popover-input"
                      aria-label={tr("筛选通讯录联系人")}
                      placeholder={tr("筛选通讯录...")}
                      value={attendeeQuery}
                      onChange={(e) => setAttendeeQuery(e.target.value)}
                    />
                    <div
                      className="meeting-contact-picker"
                      role="group"
                      aria-label={tr("通讯录联系人")}
                    >
                      {contacts
                        .filter((c) => {
                          const q = attendeeQuery.trim().toLowerCase();
                          if (!q) return true;
                          return [
                            c.name,
                            c.englishName,
                            c.organization,
                            c.title,
                            c.email,
                          ]
                            .filter(Boolean)
                            .some((v) => v!.toLowerCase().includes(q));
                        })
                        .map((contact) => {
                          const label = formatContactLabel(contact);
                          const selected =
                            (card.meeting?.attendeeIds || []).includes(
                              contact.id,
                            ) ||
                            (card.meeting?.attendees || []).includes(label) ||
                            (card.meeting?.attendees || []).includes(
                              contact.name,
                            );
                          const sub = [
                            contact.organization,
                            contact.title,
                            contact.email,
                          ]
                            .filter(Boolean)
                            .join(" · ");
                          return (
                            <button
                              key={contact.id}
                              type="button"
                              className="meeting-contact-option"
                              aria-pressed={selected}
                              onClick={() => toggleContactAttendee(contact)}
                            >
                              <div className="meeting-contact-option-main">
                                <span className="meeting-contact-option-name">
                                  {label}
                                </span>
                                {sub && (
                                  <span className="meeting-contact-option-sub">
                                    {sub}
                                  </span>
                                )}
                              </div>
                              {selected && <Check size={14} />}
                            </button>
                          );
                        })}
                    </div>
                  </>
                )}
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

export { InlineFileEditor as TextFileEditor };
