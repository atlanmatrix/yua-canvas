import { cardRect } from "./geometry";
import { serializeFlowchart } from "./flowchartData";
import {
  drawioCardTitle,
  isDrawioContent,
  isDrawioFileName,
  parseDrawioFlowchart,
} from "./flowchartDrawio";
import { createGalleryCard } from "./galleryData";
import { t as tr } from "./i18n";
import { type Card, type GalleryImage } from "./storage";
import { isTextFile } from "./clipboard";
export const xlsxMime =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const officeMimes = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
} as const;
export type OfficeKind = keyof typeof officeMimes;
export function officeKind(
  file: Pick<Card, "title" | "mime">,
): OfficeKind | undefined {
  for (const kind of ["docx", "pptx"] as const)
    if (
      file.mime === officeMimes[kind] ||
      file.title.toLowerCase().endsWith("." + kind)
    )
      return kind;
}
export function isXlsxFile(file: Pick<Card, "title" | "mime">) {
  return file.mime === xlsxMime || /\.xlsx$/i.test(file.title);
}
export function fileMime(name: string) {
  const extension = name.split(".").pop()?.toLowerCase();
  const types: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    svg: "image/svg+xml",
    bmp: "image/bmp",
    txt: "text/plain",
    md: "text/markdown",
    markdown: "text/markdown",
    mdown: "text/markdown",
    json: "application/json",
    pdf: "application/pdf",
    xlsx: xlsxMime,
    ...officeMimes,
    csv: "text/csv",
    html: "text/html",
    css: "text/css",
    js: "text/javascript",
    drawio: "application/xml",
    zip: "application/zip",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    mp4: "video/mp4",
    webm: "video/webm",
  };
  return (
    types[extension || ""] ||
    (isTextFile({ title: name } as Card)
      ? "text/plain"
      : "application/octet-stream")
  );
}
// Use the displayed frames so wide reading previews leave the next file visible.
export function placeFileRows(
  cards: Card[],
  point: { x: number; y: number },
  columns: number,
) {
  let y = point.y;
  for (let start = 0; start < cards.length; start += columns) {
    const row = cards.slice(start, start + columns);
    let x = point.x,
      rowHeight = 0;
    for (const card of row) {
      card.x = x;
      card.y = y;
      const { width, height } = cardRect(card);
      x += width + 24;
      rowHeight = Math.max(rowHeight, height);
    }
    y += rowHeight + 24;
  }
  return cards;
}
export async function cardsFromFiles(
  files: File[],
  point: { x: number; y: number },
  pastedImages = false,
  groupMultipleImages = false,
): Promise<Card[]> {
  const naturalSizes = new Map<string, { width: number; height: number }>();
  const cards = await Promise.all(
    files.map(async (file): Promise<Card> => {
      const info = { title: file.name, mime: file.type };
      if (
        file.size <= 5_000_000 &&
        (isDrawioFileName(file.name) || /\.(?:xml|svg)$/i.test(file.name))
      ) {
        try {
          const raw = await file.text();
          if (isDrawioContent(raw)) {
            const parsed = parseDrawioFlowchart(raw);
            return {
              id: crypto.randomUUID(),
              kind: "flowchart",
              displayMode: "medium",
              title: drawioCardTitle(file.name, tr("流程图")),
              text: serializeFlowchart(parsed),
              x: point.x,
              y: point.y,
              width: 460,
              height: 420,
              color: "#ffffff",
              createdAt: Date.now(),
            };
          }
        } catch {
          // Invalid draw.io or plain .svg/.xml files fall through to default card creation
        }
      }
      const office = officeKind(info);
      const mime = office
        ? officeMimes[office]
        : isXlsxFile(info)
          ? xlsxMime
          : file.type || fileMime(file.name);
      const kind = mime.startsWith("image/") ? "image" : "file";
      const id = crypto.randomUUID();
      let size = isTextFile({ title: file.name, mime } as Card)
        ? { width: 320, height: 240 }
        : { width: 240, height: 250 };
      if (office) size = { width: 420, height: office === "docx" ? 380 : 300 };
      if (mime === xlsxMime) size = { width: 400, height: 260 };
      if (mime === "application/pdf") size = { width: 360, height: 480 };
      if (kind === "image") {
        const url = URL.createObjectURL(file);
        try {
          const image = new Image();
          image.src = url;
          await image.decode();
          if (image.naturalWidth > 0 && image.naturalHeight > 0) {
            naturalSizes.set(id, {
              width: image.naturalWidth,
              height: image.naturalHeight,
            });
          }
          const scale = pastedImages
            ? image.naturalWidth > 2560 || image.naturalHeight > 1440
              ? 0.5
              : 1
            : Math.min(
                480 / image.naturalWidth,
                720 / image.naturalHeight,
                Math.max(
                  1,
                  80 / Math.max(image.naturalWidth, image.naturalHeight),
                ),
              );
          size = {
            width: image.naturalWidth * scale,
            height: image.naturalHeight * scale,
          };
        } catch {
          /* An unreadable image remains downloadable in its original form. */
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      return {
        id,
        kind,
        displayMode:
          pastedImages && kind === "image"
            ? ("large" as const)
            : ("medium" as const),
        title: file.name,
        text: "",
        ...point,
        color: "#ffffff",
        blob: file,
        mime,
        createdAt: Date.now(),
        ...size,
      };
    }),
  );
  const imageCards = cards.filter(
    (card) => card.kind === "image" && Boolean(card.blob),
  );
  if (groupMultipleImages && imageCards.length >= 2) {
    const galleryImages: GalleryImage[] = imageCards.map((card, index) => {
      const natural = naturalSizes.get(card.id);
      return {
        id: card.id,
        title: card.title,
        mime: card.mime,
        blob: card.blob!,
        width: natural?.width ?? (card.width ? Math.round(card.width) : undefined),
        height:
          natural?.height ?? (card.height ? Math.round(card.height) : undefined),
        createdAt: (card.createdAt ?? Date.now()) + index,
      };
    });
    const galleryCard = createGalleryCard(galleryImages, point);
    const otherCards = cards.filter(
      (card) => !(card.kind === "image" && Boolean(card.blob)),
    );
    return placeFileRows([galleryCard, ...otherCards], point, 4);
  }
  return placeFileRows(cards, point, 4);
}
