import { zipSync } from "fflate";
import { flowchartExportBaseName } from "./flowchartDrawio";
import { t as tr } from "./i18n";
import type { Card } from "./storage";
import { isToolKind } from "./tools";
export function textDownloadName(now = new Date()): string {
  const pad = (value: number, length = 2) =>
    String(value).padStart(length, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}-${pad(now.getMilliseconds(), 3)}.txt`;
}
export async function galleryDownload(
  card: Card,
): Promise<{ blob: Blob; name: string } | null> {
  const images = card.gallery || [];
  if (!images.length) return null;
  if (images.length === 1) {
    return { blob: images[0].blob, name: images[0].title || "image.png" };
  }
  const used = new Set<string>();
  const entries: Record<string, Uint8Array> = {};
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const clean = (img.title || `image-${i + 1}.png`).replace(/[\\/]/g, "_");
    const dot = clean.lastIndexOf(".");
    const stem = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : "";
    let name = clean;
    let dup = 2;
    while (used.has(name.toLowerCase())) name = `${stem} (${dup++})${ext}`;
    used.add(name.toLowerCase());
    entries[name] = new Uint8Array(await img.blob.arrayBuffer());
  }
  const zipped = zipSync(entries);
  const safeTitle = (card.title || "图库").replace(/[\\/]/g, "_");
  return {
    blob: new Blob([new Uint8Array(zipped)], { type: "application/zip" }),
    name: `${safeTitle}.zip`,
  };
}
export function cardDownload(card: Card): { blob: Blob; name: string } {
  if (card.kind === "mindmap")
    return { blob: new Blob([card.text], { type: "application/json" }), name: "mindmap.json" };
  if (card.kind === "flowchart")
    return {
      blob: new Blob([card.text], { type: "application/json" }),
      name: `${flowchartExportBaseName(card.title, tr("流程图"))}.json`,
    };
  if (card.kind === "agent") return { blob: new Blob([card.text], { type: "application/json" }), name: "agent.json" };
  if (card.kind === "matter") return { blob: new Blob([card.text], { type: "application/json" }), name: "matter.json" };
  if (isToolKind(card.kind)) return { blob: new Blob([card.text], { type: "application/json" }), name: `${card.kind}.json` };
  if (card.kind === "mermaid")
    return {
      blob: new Blob([card.text], { type: "text/vnd.mermaid" }),
      name: textDownloadName().replace(/\.txt$/, ".mmd"),
    };
  if (card.blob && card.kind !== "miniature") {
    let name = card.title;
    if (card.kind === "image") {
      const trimmed = (name || "").trim();
      if (!trimmed || !/\.[a-z0-9]{1,8}$/i.test(trimmed)) {
        const mime = (card.mime || card.blob.type || "").toLowerCase();
        const extMap: Record<string, string> = {
          "image/png": ".png",
          "image/jpeg": ".jpg",
          "image/jpg": ".jpg",
          "image/webp": ".webp",
          "image/gif": ".gif",
          "image/svg+xml": ".svg",
          "image/avif": ".avif",
          "image/bmp": ".bmp",
        };
        const ext = extMap[mime] || ".png";
        name = `${trimmed || tr("图片")}${ext}`;
      }
    }
    return { blob: card.blob, name };
  }
  const text =
    card.kind === "todo"
      ? (card.tasks || [])
          .map((t) => `- [${t.done ? "x" : " "}] ${t.text}`)
          .join("\n")
      : card.kind === "miniature"
        ? card.miniatureView || card.text
        : card.text;
  return {
    blob: new Blob([text], { type: "text/plain;charset=utf-8" }),
    name: textDownloadName(),
  };
}
