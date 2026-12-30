import { useLayoutEffect, useRef } from "react";
import { Markdown, Diagram } from "./Markdown";
import { CodePreview } from "./CodePreview";
import {
  getPreviewScrollTop,
  savePreviewScrollTop,
} from "./markdownCursor";
import { languageForFile } from "../canvas/textFormats";
import { t as tr } from "../../shared/i18n";

// Saved attachments and unsaved file drafts use the same format renderer.
export function TextFilePreview({
  cardId,
  source,
  name,
  mime,
  thumbnail = false,
  loading = false,
  wrap = false,
  onToggleTask,
}: {
  cardId?: string;
  source: string;
  name: string;
  mime?: string;
  thumbnail?: boolean;
  loading?: boolean;
  wrap?: boolean;
  onToggleTask?: (line: number, checked: boolean) => void;
}) {
  const mdPreviewRef = useRef<HTMLDivElement>(null);
  const language = languageForFile(name);
  const isMd = language === "markdown" || (!language && mime === "text/markdown");

  useLayoutEffect(() => {
    const el = mdPreviewRef.current;
    if (!isMd || !el || !cardId || loading) return;
    const saved = getPreviewScrollTop(cardId);
    if (saved > 0) {
      el.scrollTop = saved;
    }
  }, [isMd, cardId, loading, source]);

  if (isMd)
    return (
      <div
        ref={mdPreviewRef}
        className={thumbnail ? "markdown-file-preview" : undefined}
        data-file-preview-state={loading ? "loading" : "ready"}
        onScroll={(e) => {
          if (cardId && !loading) {
            savePreviewScrollTop(cardId, e.currentTarget.scrollTop);
          }
        }}
        onWheel={(e) => {
          if (
            !e.ctrlKey &&
            !e.metaKey &&
            e.currentTarget.scrollHeight > e.currentTarget.clientHeight
          )
            e.stopPropagation();
        }}
      >
        <Markdown onToggleTask={onToggleTask}>{source}</Markdown>
      </div>
    );
  if (language === "mermaid")
    return (
      <div
        className="mermaid-preview"
        data-file-preview-state={loading ? "loading" : "ready"}
      >
        <Diagram source={source} language="mermaid" standalone />
      </div>
    );
  return (
    <CodePreview
      source={source}
      language={language}
      className={thumbnail ? "file-content-thumbnail" : "file-text"}
      label={thumbnail ? tr("{0} 内容预览", name) : undefined}
      loading={loading}
      wrap={wrap}
    />
  );
}
