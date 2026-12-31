import type { Card, GalleryImage, Rect } from "../../data/boardModel";

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i;

export function inferImageMime(name: string, mime?: string): string {
  if (mime && mime.startsWith("image/")) return mime;
  const match = name.toLowerCase().match(IMAGE_EXT);
  if (!match) return mime || "";
  const ext = match[1];
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "svg") return "image/svg+xml";
  if (ext === "ico") return "image/x-icon";
  return `image/${ext}`;
}

export function isImageFile(file: File | Blob, mimeHint?: string): boolean {
  const mime = mimeHint || file.type || "";
  if (mime.startsWith("image/")) return true;
  if ("name" in file && typeof file.name === "string") {
    return IMAGE_EXT.test(file.name);
  }
  return false;
}

export async function imageDimensionsFromBlob(
  blob: Blob,
): Promise<{ width?: number; height?: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      return { width: img.naturalWidth, height: img.naturalHeight };
    }
    return {};
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function galleryImagesFromFiles(
  files: File[],
): Promise<GalleryImage[]> {
  const imageFiles = files.filter((file) => isImageFile(file));
  const now = Date.now();
  return Promise.all(
    imageFiles.map(async (file, index) => {
      const size = await imageDimensionsFromBlob(file);
      return {
        id: crypto.randomUUID(),
        title: file.name || `image-${index + 1}`,
        mime: inferImageMime(file.name, file.type),
        blob: file,
        createdAt: now + index,
        ...size,
      };
    }),
  );
}

export function createGalleryCard(
  images: GalleryImage[],
  point: { x: number; y: number },
  options?: { title?: string; displayMode?: Card["displayMode"] },
): Card {
  return {
    id: crypto.randomUUID(),
    kind: "gallery",
    displayMode: options?.displayMode ?? "medium",
    title: options?.title ?? "",
    text: "",
    x: point.x,
    y: point.y,
    width: 300,
    height: 260,
    color: "#ffffff",
    createdAt: Date.now(),
    gallery: images,
  };
}

export function galleryIconGridLayout(
  count: number,
  displayMode?: Card["displayMode"],
): { cols: number; width: number; height: number } {
  const tile = displayMode === "large" ? 112 : 80;
  const gap = 8;
  const pad = 6;
  const cols =
    count <= 1
      ? 1
      : count <= 4
        ? 2
        : count <= 9
          ? 3
          : count <= 16
            ? 4
            : 5;
  const rows = Math.max(1, Math.ceil(count / cols));
  const width = Math.max(200, cols * tile + (cols - 1) * gap + pad * 2);
  const height = Math.min(
    640,
    Math.max(120, rows * tile + (rows - 1) * gap + pad * 2),
  );
  return { cols, width, height };
}

export type GallerySpreadItem = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  zIndex: number;
};

const SPREAD_ANGLES = [-9.5, 7.5, -5.5, 10.5, -8, 6, -11.5, 8.5, -6.5, 9, -10, 5];

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export type GalleryViewport = { width: number; height: number };

export function galleryUsableViewport(viewport?: GalleryViewport) {
  const width = viewport?.width || 1280;
  const height = viewport?.height || 720;
  const topInset = 64;
  const bottomInset = 76;
  const sideMargin = Math.max(20, Math.min(36, Math.round(width * 0.025)));
  const availW = Math.max(240, width - sideMargin * 2);
  const availH = Math.max(200, height - topInset - bottomInset);
  return { width, height, topInset, bottomInset, sideMargin, availW, availH };
}

export function computeGalleryItemsBounds(
  items: GallerySpreadItem[],
  pad = 12,
): Rect {
  if (!items.length) {
    return { x: -160, y: -120, width: 320, height: 240 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of items) {
    const rad = (Math.abs(item.angle) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const hw = (item.width * cos + item.height * sin) / 2;
    const hh = (item.width * sin + item.height * cos) / 2;
    const cx = item.x + item.width / 2;
    const cy = item.y + item.height / 2;
    minX = Math.min(minX, cx - hw);
    maxX = Math.max(maxX, cx + hw);
    minY = Math.min(minY, cy - hh);
    maxY = Math.max(maxY, cy + hh);
  }
  return {
    x: minX - pad,
    y: minY - pad,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
  };
}

export function computeGallerySpreadLayout(
  images: GalleryImage[],
  viewport?: GalleryViewport,
): {
  items: GallerySpreadItem[];
  bounds: Rect;
} {
  const n = images.length;
  if (n === 0) {
    return {
      items: [],
      bounds: { x: -160, y: -120, width: 320, height: 240 },
    };
  }

  const specs = images.map((img, index) => {
    const rawAspect =
      img.width && img.height && img.height > 0 ? img.width / img.height : 4 / 3;
    const aspect = Math.min(1.85, Math.max(0.55, rawAspect));
    const seed = hashSeed(`${img.id}:${index}`);
    const tweak = ((seed % 31) - 15) / 10;
    let angle = Number(
      (SPREAD_ANGLES[index % SPREAD_ANGLES.length] + tweak).toFixed(1),
    );
    if (Math.abs(angle) < 3.5) {
      angle = angle >= 0 ? 4.2 : -4.2;
    }
    const rad = (Math.abs(angle) * Math.PI) / 180;
    return {
      id: img.id,
      aspect,
      seed,
      angle,
      cos: Math.cos(rad),
      sin: Math.sin(rad),
    };
  });

  const { availW, availH } = galleryUsableViewport(viewport);
  const fill = n === 1 ? 0.88 : 0.94;

  let bestCols = 1;
  let bestScore = -1;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const slotW = availW / cols;
    const slotH = availH / rows;
    let totalArea = 0;
    for (const s of specs) {
      const h = Math.min(
        (slotW * fill) / (s.aspect * s.cos + s.sin),
        (slotH * fill) / (s.aspect * s.sin + s.cos),
      );
      const w = h * s.aspect;
      totalArea += w * h;
    }
    const emptyFrac = (cols * rows - n) / (cols * rows);
    const score = totalArea * (1 - emptyFrac * 0.04);
    if (score > bestScore) {
      bestScore = score;
      bestCols = cols;
    }
  }

  const rows = Math.ceil(n / bestCols);
  const MIN_CELL_W = 160;
  const MIN_CELL_H = 130;
  const rawSlotW = availW / bestCols;
  const rawSlotH = availH / rows;
  const worldScale = Math.max(1, MIN_CELL_W / rawSlotW, MIN_CELL_H / rawSlotH);
  const slotW = rawSlotW * worldScale;
  const slotH = rawSlotH * worldScale;

  const items: GallerySpreadItem[] = specs.map((s, index) => {
    const h = Math.min(
      (slotW * fill) / (s.aspect * s.cos + s.sin),
      (slotH * fill) / (s.aspect * s.sin + s.cos),
    );
    const height = Math.max(24, Math.round(h));
    const width = Math.max(24, Math.round(h * s.aspect));

    const rotW = width * s.cos + height * s.sin;
    const rotH = width * s.sin + height * s.cos;
    const maxOffsetX = Math.max(0, (slotW - rotW) / 2 - 4);
    const maxOffsetY = Math.max(0, (slotH - rotH) / 2 - 4);

    const row = Math.floor(index / bestCols);
    const col = index % bestCols;
    const rowCount = row === rows - 1 ? n - row * bestCols : bestCols;

    const baseCx = (col - (rowCount - 1) / 2) * slotW;
    const baseCy = (row - (rows - 1) / 2) * slotH;
    const rowStagger =
      rows >= 2 && rowCount === bestCols
        ? (row % 2 === 0 ? -1 : 1) * Math.min(maxOffsetX * 0.55, slotW * 0.14)
        : 0;
    const jitterRangeX = Math.min(maxOffsetX * 0.35, 28);
    const jitterRangeY = Math.min(maxOffsetY * 0.65, 18);
    const dx = n === 1 ? 0 : (((s.seed >>> 5) % 201) / 100 - 1) * jitterRangeX;
    const dy = n === 1 ? 0 : (((s.seed >>> 11) % 201) / 100 - 1) * jitterRangeY;
    const cx = baseCx + rowStagger + dx;
    const cy = baseCy + dy;

    return {
      id: s.id,
      x: Math.round(cx - width / 2),
      y: Math.round(cy - height / 2),
      width,
      height,
      angle: s.angle,
      zIndex: index + 1,
    };
  });

  return {
    items,
    bounds: computeGalleryItemsBounds(items, 12),
  };
}
