import type { Card } from "./storage";
import { isToolKind } from "./tools";
export function textDownloadName(now = new Date()): string {
  const pad = (value: number, length = 2) =>
    String(value).padStart(length, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}-${pad(now.getMilliseconds(), 3)}.txt`;
}
export function cardDownload(card: Card): { blob: Blob; name: string } {
  if (card.kind === "mindmap")
    return { blob: new Blob([card.text], { type: "application/json" }), name: "mindmap.json" };
  if (card.kind === "flowchart")
    return {
      blob: new Blob([card.text], { type: "application/json" }),
      name: "flowchart.json",
    };
  if (card.kind === "agent") return { blob: new Blob([card.text], { type: "application/json" }), name: "agent.json" };
  if (card.kind === "schedule") return { blob: new Blob([card.text], { type: "application/json" }), name: "schedule.json" };
  if (card.kind === "matter") return { blob: new Blob([card.text], { type: "application/json" }), name: "matter.json" };
  if (isToolKind(card.kind)) return { blob: new Blob([card.text], { type: "application/json" }), name: `${card.kind}.json` };
  if (card.kind === "mermaid")
    return {
      blob: new Blob([card.text], { type: "text/vnd.mermaid" }),
      name: textDownloadName().replace(/\.txt$/, ".mmd"),
    };
  if (card.blob && card.kind !== "miniature")
    return { blob: card.blob, name: card.title };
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
