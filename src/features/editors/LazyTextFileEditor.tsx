import {
  useEffect,
  useState,
  type ComponentProps,
  type ComponentType,
} from "react";
import type { InlineFileEditor } from "./TextFileEditor";

type InlineFileEditorProps = ComponentProps<typeof InlineFileEditor>;

let textFileEditorPromise: Promise<typeof import("./TextFileEditor")> | undefined;
let loadedInlineFileEditor: ComponentType<InlineFileEditorProps> | null = null;

function loadTextFileEditor() {
  return (textFileEditorPromise ||= import("./TextFileEditor").then((m) => {
    loadedInlineFileEditor = m.InlineFileEditor;
    return m;
  }));
}

export function preloadTextFileEditor(): Promise<void> {
  if (loadedInlineFileEditor) return Promise.resolve();
  return loadTextFileEditor().then(() => {});
}

/**
 * Renders InlineFileEditor synchronously once preloaded, avoiding React 19's
 * 300ms Suspense reveal throttle and keeping toolbar portal height stable.
 */
export function LazyInlineFileEditor(props: InlineFileEditorProps) {
  const [Editor, setEditor] =
    useState<ComponentType<InlineFileEditorProps> | null>(
      () => loadedInlineFileEditor,
    );
  useEffect(() => {
    if (Editor) return;
    let active = true;
    void loadTextFileEditor().then((m) => {
      if (active) setEditor(() => m.InlineFileEditor);
    });
    return () => {
      active = false;
    };
  }, [Editor]);
  return Editor ? <Editor {...props} /> : null;
}
