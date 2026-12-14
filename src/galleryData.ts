import type { Card, GalleryImage } from "./storage";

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
