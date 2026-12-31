import type { Card } from "../../data";

export type TextFormat = {
  encoding: "utf-8" | "utf-16le" | "utf-16be";
  bom: boolean;
  newline: "\n" | "\r\n" | "\r";
};

export type FileEditorPatch = Partial<
  Pick<
    Card,
    | "blob"
    | "mime"
    | "title"
    | "editableFile"
    | "autoTitle"
    | "textMode"
    | "markdownMode"
    | "contentAspectRatio"
  >
> & {
  plainText?: string;
};

export async function decodeTextFile(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? "utf-16le"
      : bytes[0] === 254 && bytes[1] === 255
        ? "utf-16be"
        : "utf-8";
  const bom =
    encoding !== "utf-8" ||
    (bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191);
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  const newline = (text.match(/\r\n|\r|\n/)?.[0] ||
    "\n") as TextFormat["newline"];
  return {
    text: text.replace(/\r\n?/g, "\n"),
    format: { encoding, bom, newline } as TextFormat,
  };
}

export function encodeTextFile(
  text: string,
  format: TextFormat,
  mime: string,
): Blob {
  const normalized = text
    .replace(/\r\n?/g, "\n")
    .replaceAll("\n", format.newline);
  if (format.encoding === "utf-8")
    return new Blob(
      [
        ...(format.bom ? [new Uint8Array([239, 187, 191])] : []),
        new TextEncoder().encode(normalized),
      ],
      { type: mime },
    );
  const bytes = new Uint8Array(normalized.length * 2 + (format.bom ? 2 : 0));
  const little = format.encoding === "utf-16le";
  if (format.bom) bytes.set(little ? [255, 254] : [254, 255]);
  const data = new DataView(bytes.buffer);
  for (let i = 0; i < normalized.length; i++)
    data.setUint16(
      i * 2 + (format.bom ? 2 : 0),
      normalized.charCodeAt(i),
      little,
    );
  return new Blob([bytes], { type: mime });
}
