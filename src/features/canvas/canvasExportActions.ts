import { archiveSelection } from "../../data/fragments";
import {
  drawioDownloadName,
  exportFlowchartDrawio,
  flowchartExportBaseName,
} from "../flowchart/flowchartDrawio";
import { parseFlowchart } from "../flowchart/flowchartData";
import type { ExportFormat } from "../export/ExportMenu";
import { exportBoard, type Board, type Card } from "../../data";
import { t as tr } from "../../shared/i18n";

export type ExportChoiceOptions = {
  board: Board;
  format: ExportFormat;
  scope?: "workspace" | "canvas" | string[];
  download: (blob: Blob, name: string) => void;
  downloadCard: (card: Card) => Promise<void>;
  exportAll: () => Promise<void>;
  notify: (message: string) => void;
  onBusyChange: (busy: boolean) => void;
};

export async function runExportChoice({
  board,
  format,
  scope = "workspace",
  download,
  downloadCard,
  exportAll,
  notify,
  onBusyChange,
}: ExportChoiceOptions): Promise<void> {
  if (format === "canvas" && scope === "workspace") {
    await exportAll();
    return;
  }
  onBusyChange(true);
  try {
    if (format === "file") {
      if (!Array.isArray(scope) || scope.length !== 1) return;
      const card = board.cards.find((card) => card.id === scope[0]);
      if (card) await downloadCard(card);
      return;
    }
    if (format === "drawio") {
      if (!Array.isArray(scope) || scope.length !== 1) return;
      const card = board.cards.find((card) => card.id === scope[0]);
      if (card?.kind !== "flowchart") return;
      const xml = exportFlowchartDrawio(
        parseFlowchart(card.text),
        card.title || tr("流程图"),
      );
      download(
        new Blob([xml], { type: "application/xml;charset=utf-8" }),
        drawioDownloadName(card.title, tr("流程图")),
      );
      return;
    }
    const snapshot: Board = Array.isArray(scope)
      ? { version: 1, ...archiveSelection(board, scope) }
      : board;
    const singleFlowchart =
      Array.isArray(scope) && scope.length === 1
        ? board.cards.find(
            (card) => card.id === scope[0] && card.kind === "flowchart",
          )
        : undefined;
    const name = singleFlowchart
      ? flowchartExportBaseName(singleFlowchart.title, tr("流程图"))
      : `yua-canvas-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    if (format === "canvas") {
      download(
        new Blob([await exportBoard(snapshot)], { type: "application/json" }),
        `${name}.json`,
      );
    } else if (format === "pdf") {
      const { exportPdf } = await import("../export/exportPdf");
      download(await exportPdf(snapshot), `${name}.pdf`);
    } else if (format === "html") {
      const { exportHtml } = await import("../export/exportHtml");
      download(await exportHtml(snapshot), `${name}.html`);
    } else {
      const { exportPng } = await import("../export/exportPng");
      download(await exportPng(snapshot), `${name}.png`);
    }
  } catch (error) {
    notify(error instanceof Error ? error.message : "导出失败，请重试");
  } finally {
    onBusyChange(false);
  }
}
