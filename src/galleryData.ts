import type { Card, GalleryImage, Rect } from "./storage";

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

export function computeGallerySpreadLayout(images: GalleryImage[]): {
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
  const cols =
    n <= 1
      ? 1
      : n <= 3
        ? n
        : n === 4
          ? 2
          : n <= 9
            ? 3
            : n <= 16
              ? 4
              : Math.min(6, Math.ceil(Math.sqrt(n * 1.2)));
  const rows = Math.ceil(n / cols);
  const cellW = 310;
  const cellH = 285;
  const longestSide = 260;

  const items: GallerySpreadItem[] = images.map((img, index) => {
    const rawAspect =
      img.width && img.height && img.height > 0 ? img.width / img.height : 4 / 3;
    const aspect = Math.min(1.85, Math.max(0.55, rawAspect));
    const width = aspect >= 1 ? longestSide : Math.round(longestSide * aspect);
    const height = aspect >= 1 ? Math.round(longestSide / aspect) : longestSide;

    const seed = hashSeed(`${img.id}:${index}`);
    const tweak = ((seed % 31) - 15) / 10;
    let angle = Number(
      (SPREAD_ANGLES[index % SPREAD_ANGLES.length] + tweak).toFixed(1),
    );
    if (Math.abs(angle) < 3.5) {
      angle = angle >= 0 ? 4.2 : -4.2;
    }

    const row = Math.floor(index / cols);
    const col = index % cols;
    const rowCount = row === rows - 1 ? n - row * cols : cols;
    const dx = n === 1 ? 0 : ((seed >>> 5) % 33) - 16;
    const dy = n === 1 ? 0 : ((seed >>> 11) % 29) - 14;
    const cx = (col - (rowCount - 1) / 2) * cellW + dx;
    const cy = (row - (rows - 1) / 2) * cellH + dy;

    return {
      id: img.id,
      x: Math.round(cx - width / 2),
      y: Math.round(cy - height / 2),
      width,
      height,
      angle,
      zIndex: index + 1,
    };
  });

  const pad = 32;
  const minX = Math.min(...items.map((item) => item.x)) - pad;
  const minY = Math.min(...items.map((item) => item.y)) - pad;
  const maxX = Math.max(...items.map((item) => item.x + item.width)) + pad;
  const maxY = Math.max(...items.map((item) => item.y + item.height)) + pad;
  return {
    items,
    bounds: {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    },
  };
}
