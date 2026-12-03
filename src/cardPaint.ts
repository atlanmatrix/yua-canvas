import { isPdfFile } from "./clipboard";
import { cardDownload } from "./downloads";
import { cardRect } from "./geometry";
import { t as tr } from "./i18n";
import {
  strokeBounds,
  strokePath,
  type CardStroke,
  type Stroke,
} from "./presentation";
import type { PdfBitmap } from "./previewDisk";
import type { Card, Rect } from "./storage";

export const supportsCardPaint = (card: Card) =>
  card.kind === "image" || isPdfFile(card);

export function cardContentBox(
  card: Pick<Card, "kind" | "mime" | "title" | "width" | "height" | "contentAspectRatio">,
  rect: Pick<Rect, "width" | "height">,
): Rect {
  const innerW = Math.max(1, rect.width - 2);
  const innerH = Math.max(1, rect.height - 2);
  const aspect =
    card.contentAspectRatio ||
    (card.width && card.height ? card.width / card.height : undefined);
  if (!aspect || !Number.isFinite(aspect) || aspect <= 0) {
    return { x: 1, y: 1, width: innerW, height: innerH };
  }
  const width = Math.min(innerW, innerH * aspect);
  const height = width / aspect;
  return {
    x: 1 + (innerW - width) / 2,
    y: 1 + (innerH - height) / 2,
    width,
    height,
  };
}

export function cardStrokesForPage(card: Card, page?: number): CardStroke[] {
  const strokes = card.strokes;
  if (!strokes?.length) return [];
  if (!isPdfFile(card)) return strokes;
  const target = page ?? card.pdfPage ?? 1;
  return strokes.filter((s) => (s.page ?? 1) === target);
}

export function visibleCardStrokes(card: Card, page?: number): CardStroke[] {
  if (
    !supportsCardPaint(card) ||
    card.masked ||
    card.locked ||
    card.displayMode === "small" ||
    card.strokesHidden ||
    !card.strokes?.length
  )
    return [];
  return cardStrokesForPage(card, page);
}

export function projectCardStrokes(
  strokes: CardStroke[],
  box: Rect,
): Stroke[] {
  return strokes.map((s) => ({
    id: s.id,
    color: s.color,
    width: Math.max(
      0.5,
      s.width * (box.width / (s.refWidth && s.refWidth > 0 ? s.refWidth : box.width)),
    ),
    points: s.points.map((p) => ({
      x: box.x + p.x * box.width,
      y: box.y + p.y * box.height,
    })),
  }));
}

export function cardStrokeWorldBounds(card: Card): Rect[] {
  const strokes = visibleCardStrokes(card);
  if (!strokes.length) return [];
  const rect = cardRect(card);
  const box = cardContentBox(card, rect);
  const projected = projectCardStrokes(strokes, {
    x: rect.x + box.x,
    y: rect.y + box.y,
    width: box.width,
    height: box.height,
  });
  return strokeBounds(projected);
}

export function hasExportableCardStrokes(card: Card): boolean {
  return (
    supportsCardPaint(card) &&
    !card.masked &&
    !card.locked &&
    !card.strokesHidden &&
    !!card.strokes?.length
  );
}

function loadBlobImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(tr("导出失败，请重试")));
    };
    img.src = url;
  });
}

function drawProjectedStrokesOnCanvas(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of strokes) {
    const path = strokePath(s);
    if (!path) continue;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.stroke(new Path2D(path));
  }
}

async function compositeBitmapWithStrokes(
  blob: Blob,
  strokes: CardStroke[],
): Promise<Blob> {
  const img = await loadBlobImage(blob);
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  if (!imgW || !imgH) throw new Error(tr("导出失败，请重试"));
  const projected = projectCardStrokes(strokes, {
    x: 0,
    y: 0,
    width: imgW,
    height: imgH,
  });
  const boxes = strokeBounds(projected);
  let minX = 0;
  let minY = 0;
  let maxX = imgW;
  let maxY = imgH;
  for (const b of boxes) {
    minX = Math.min(minX, b.x - 2);
    minY = Math.min(minY, b.y - 2);
    maxX = Math.max(maxX, b.x + b.width + 2);
    maxY = Math.max(maxY, b.y + b.height + 2);
  }
  const left = Math.floor(minX);
  const top = Math.floor(minY);
  const totalW = Math.max(1, Math.ceil(maxX) - left);
  const totalH = Math.max(1, Math.ceil(maxY) - top);
  const scale = Math.min(
    1,
    8192 / totalW,
    8192 / totalH,
    Math.sqrt(32_000_000 / (totalW * totalH)),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(totalW * scale));
  canvas.height = Math.max(1, Math.round(totalH * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.translate(-left, -top);
  ctx.drawImage(img, 0, 0, imgW, imgH);
  drawProjectedStrokesOnCanvas(ctx, projected);
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (out) =>
        out ? resolve(out) : reject(new Error(tr("导出失败，请重试"))),
      "image/png",
    ),
  );
}

function pngFilename(name: string): string {
  const trimmed = name.trim() || "image.png";
  if (/\.png$/i.test(trimmed)) return trimmed;
  if (/\.(jpe?g|webp|gif|bmp|avif|svg)$/i.test(trimmed)) {
    return trimmed.replace(/\.[^.]+$/, ".png");
  }
  return `${trimmed}.png`;
}

export async function exportAnnotatedImage(
  card: Card,
): Promise<{ blob: Blob; name: string }> {
  if (!card.blob) return cardDownload(card);
  const strokes = card.strokesHidden ? [] : card.strokes || [];
  if (!strokes.length) return { blob: card.blob, name: card.title };
  const blob = await compositeBitmapWithStrokes(card.blob, strokes);
  return { blob, name: pngFilename(card.title) };
}

export async function exportAnnotatedPdfPageBlob(
  card: Card,
  pageNum: number,
  bitmap: PdfBitmap,
): Promise<Blob> {
  const pageStrokes = card.strokesHidden
    ? []
    : cardStrokesForPage(card, pageNum);
  if (!pageStrokes.length) return bitmap.blob;
  return await compositeBitmapWithStrokes(bitmap.blob, pageStrokes);
}

function parseHexRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return [0, 0, 0];
  return [
    parseInt(m[1], 16) / 255,
    parseInt(m[2], 16) / 255,
    parseInt(m[3], 16) / 255,
  ];
}

export async function exportAnnotatedPdf(
  card: Card,
): Promise<{ blob: Blob; name: string }> {
  if (!card.blob) return cardDownload(card);
  const strokes = card.strokesHidden ? [] : card.strokes || [];
  if (!strokes.length) {
    return {
      blob: card.blob.slice(0, card.blob.size, "application/pdf"),
      name: card.title,
    };
  }
  const {
    PDFDocument,
    LineCapStyle,
    LineJoinStyle,
    pushGraphicsState,
    popGraphicsState,
    setLineCap,
    setLineJoin,
    setLineWidth,
    setStrokingColor,
    moveTo,
    lineTo,
    appendBezierCurve,
    stroke,
    rgb,
  } = await import("pdf-lib");

  try {
    const pdfDoc = await PDFDocument.load(await card.blob.arrayBuffer(), {
      ignoreEncryption: true,
    });
    const byPage = new Map<number, CardStroke[]>();
    for (const s of strokes) {
      const p = s.page ?? 1;
      const list = byPage.get(p);
      if (list) list.push(s);
      else byPage.set(p, [s]);
    }
    const pageCount = pdfDoc.getPageCount();
    for (const [pageNum, pageStrokes] of byPage) {
      if (pageNum < 1 || pageNum > pageCount) continue;
      const page = pdfDoc.getPage(pageNum - 1);
      const crop = page.getCropBox();
      const media = page.getMediaBox();
      const box =
        crop && crop.width > 0 && crop.height > 0 ? crop : media;
      const rot = ((page.getRotation().angle % 360) + 360) % 360;
      const visW = rot === 90 || rot === 270 ? box.height : box.width;
      const toPdf = (u: number, v: number): { x: number; y: number } => {
        if (rot === 90) {
          return { x: box.x + v * box.width, y: box.y + u * box.height };
        }
        if (rot === 180) {
          return {
            x: box.x + (1 - u) * box.width,
            y: box.y + v * box.height,
          };
        }
        if (rot === 270) {
          return {
            x: box.x + (1 - v) * box.width,
            y: box.y + (1 - u) * box.height,
          };
        }
        return {
          x: box.x + u * box.width,
          y: box.y + (1 - v) * box.height,
        };
      };

      let minX = box.x;
      let minY = box.y;
      let maxX = box.x + box.width;
      let maxY = box.y + box.height;

      const mapped = pageStrokes.map((s) => {
        const sw = Math.max(
          0.5,
          s.width * (visW / (s.refWidth && s.refWidth > 0 ? s.refWidth : visW)),
        );
        const pts = s.points.map((p) => toPdf(p.x, p.y));
        const pad = sw / 2 + 2;
        for (const pt of pts) {
          minX = Math.min(minX, pt.x - pad);
          minY = Math.min(minY, pt.y - pad);
          maxX = Math.max(maxX, pt.x + pad);
          maxY = Math.max(maxY, pt.y + pad);
        }
        return { color: s.color, width: sw, pts };
      });

      if (
        minX < box.x - 0.01 ||
        minY < box.y - 0.01 ||
        maxX > box.x + box.width + 0.01 ||
        maxY > box.y + box.height + 0.01
      ) {
        const newX = Math.floor(minX);
        const newY = Math.floor(minY);
        const newW = Math.ceil(maxX) - newX;
        const newH = Math.ceil(maxY) - newY;
        page.setMediaBox(newX, newY, newW, newH);
        page.setCropBox(newX, newY, newW, newH);
      }

      for (const item of mapped) {
        if (!item.pts.length) continue;
        const [r, g, b] = parseHexRgb(item.color);
        const ops = [
          pushGraphicsState(),
          setLineCap(LineCapStyle.Round),
          setLineJoin(LineJoinStyle.Round),
          setLineWidth(item.width),
          setStrokingColor(rgb(r, g, b)),
        ];
        const first = item.pts[0];
        ops.push(moveTo(first.x, first.y));
        if (item.pts.length === 1) {
          ops.push(lineTo(first.x + 0.01, first.y));
        } else {
          let curX = first.x;
          let curY = first.y;
          for (let i = 1; i < item.pts.length - 1; i++) {
            const a = item.pts[i];
            const bPt = item.pts[i + 1];
            const midX = (a.x + bPt.x) / 2;
            const midY = (a.y + bPt.y) / 2;
            const c1x = curX + (2 / 3) * (a.x - curX);
            const c1y = curY + (2 / 3) * (a.y - curY);
            const c2x = midX + (2 / 3) * (a.x - midX);
            const c2y = midY + (2 / 3) * (a.y - midY);
            ops.push(appendBezierCurve(c1x, c1y, c2x, c2y, midX, midY));
            curX = midX;
            curY = midY;
          }
          const last = item.pts[item.pts.length - 1];
          ops.push(lineTo(last.x, last.y));
        }
        ops.push(stroke(), popGraphicsState());
        page.pushOperators(...ops);
      }
    }

    const bytes = await pdfDoc.save();
    return {
      blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
      name: card.title,
    };
  } catch {
    // Fallback for encrypted/unmodifiable PDFs: render each page with its strokes.
    const { requestPdfPreview } = await import("./pdfPreviewCache");
    const pdfDoc = await PDFDocument.create();
    const signal = new AbortController().signal;
    let total = 1;
    for (let p = 1; p <= total; p++) {
      const bitmap = await requestPdfPreview(card.blob, p, 1400, 2000, signal);
      total = bitmap.pages;
      const pageBlob = await exportAnnotatedPdfPageBlob(card, p, bitmap);
      const img = await pdfDoc.embedPng(await pageBlob.arrayBuffer());
      const scale = 0.5;
      const page = pdfDoc.addPage([img.width * scale, img.height * scale]);
      page.drawImage(img, {
        x: 0,
        y: 0,
        width: img.width * scale,
        height: img.height * scale,
      });
    }
    const bytes = await pdfDoc.save();
    return {
      blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
      name: card.title,
    };
  }
}

export async function exportCardFile(
  card: Card,
): Promise<{ blob: Blob; name: string }> {
  if (hasExportableCardStrokes(card) && card.blob) {
    if (card.kind === "image") return await exportAnnotatedImage(card);
    if (isPdfFile(card)) return await exportAnnotatedPdf(card);
  }
  return cardDownload(card);
}
