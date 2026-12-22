import {
  zip,
  unzip,
  strToU8,
  strFromU8,
  type Zippable,
  type Unzipped,
} from "fflate";
import { type Board, importBoard } from "./storage";
import { type Fragment, selectedFragment } from "./fragments";
import { cardDownload, textDownloadName } from "./downloads";
import { cardRect } from "./geometry";
import { isToolKind } from "./tools";
import { cardsFromFiles, fileMime } from "./files";

export const METADATA = "yua-canvas.metadata.json";
export const isZip = (file: File) =>
  /\.zip$/i.test(file.name) ||
  (!/\.(xlsx|docx|pptx)$/i.test(file.name) &&
    ["application/zip", "application/x-zip-compressed"].includes(file.type));
export function archiveSelection(
  board: Board,
  selection: string[],
  group?: string,
): Fragment {
  const fragment = selectedFragment(board, selection, group);
  const ids = new Set(fragment.groups.map((g) => g.id));
  for (const card of fragment.cards) {
    let id = card.group;
    while (id && !ids.has(id)) {
      ids.add(id);
      id = board.groups.find((g) => g.id === id)?.parent;
    }
  }
  return { ...fragment, groups: board.groups.filter((g) => ids.has(g.id)) };
}
function safeName(name: string) {
  const value =
    name
      .replace(/\\/g, "/")
      .split("/")
      .pop()
      ?.replace(/[\u0000-\u001f]/g, "_") || "file";
  return value === "." || value === ".." ? "file" : value;
}
export async function createArchive(fragment: Fragment): Promise<Blob> {
  fragment = await (await import("./encryption")).sealBoard(fragment);
  const entries: Zippable = Object.create(null);
  const used = new Set([METADATA.toLowerCase()]);
  const pack = async (source: Fragment, prefix = ""): Promise<any> => {
    const cards = await Promise.all(
      source.cards.map(async (card) => {
        if (card.kind === "canvas" && card.canvas) {
          let directory = prefix + safeName(card.title || "子画布"),
            index = 2;
          while (used.has(directory.toLowerCase()))
            directory =
              prefix + safeName(card.title || "子画布") + ` (${index++})`;
          used.add(directory.toLowerCase());
          return {
            masked: card.masked,
            remark: card.remark,
            id: card.id,
            kind: card.kind,
            name: card.title,
            x: card.x,
            y: card.y,
            width: card.width,
            height: card.height,
            color: card.color,
            pin: card.pin,
            pinColor: card.pinColor,
            group: card.group,
            createdAt: card.createdAt,
            canvas: {
              ...(await pack(card.canvas, directory + "/")),
              version: 1,
              id: card.canvas.id,
              parentCreated: card.canvas.parentCreated,
            },
          };
        }
        if (card.kind === "gallery") {
          let directory = prefix + safeName(card.title || "图库"),
            dirIndex = 2;
          while (used.has(directory.toLowerCase()))
            directory =
              prefix + safeName(card.title || "图库") + ` (${dirIndex++})`;
          used.add(directory.toLowerCase());
          const galleryMeta = await Promise.all(
            (card.gallery || []).map(async (item, idx) => {
              const rawName = safeName(item.title || `image-${idx + 1}.png`),
                dot = rawName.lastIndexOf("."),
                stem = dot > 0 ? rawName.slice(0, dot) : rawName,
                suffix = dot > 0 ? rawName.slice(dot) : "";
              let imgPath = `${directory}/${rawName}`,
                dupIndex = 2;
              while (used.has(imgPath.toLowerCase()))
                imgPath = `${directory}/${stem} (${dupIndex++})${suffix}`;
              used.add(imgPath.toLowerCase());
              entries[imgPath] = new Uint8Array(await item.blob.arrayBuffer());
              return {
                id: item.id,
                title: item.title,
                mime: item.mime,
                ...(item.width !== undefined ? { width: item.width } : {}),
                ...(item.height !== undefined ? { height: item.height } : {}),
                ...(item.createdAt !== undefined
                  ? { createdAt: item.createdAt }
                  : {}),
                blobType: item.blob.type,
                blobName: item.blob instanceof File ? item.blob.name : undefined,
                blobLastModified:
                  item.blob instanceof File
                    ? item.blob.lastModified
                    : undefined,
                file: imgPath,
              };
            }),
          );
          return {
            lock: card.lock,
            locked: card.locked,
            id: card.id,
            kind: card.kind,
            displayMode: card.displayMode,
            customSize: card.customSize,
            previewWidth: card.previewWidth,
            previewHeight: card.previewHeight,
            contentAspectRatio: card.contentAspectRatio,
            masked: card.masked,
            remark: card.remark,
            name: card.title,
            x: card.x,
            y: card.y,
            width: card.width,
            height: card.height,
            color: card.color,
            group: card.group,
            pin: card.pin,
            pinColor: card.pinColor,
            createdAt: card.createdAt,
            strokes: card.strokes,
            strokesHidden: card.strokesHidden,
            galleryViewMode: card.galleryViewMode,
            gallery: galleryMeta,
          };
        }
        const downloaded = cardDownload(card);
        const original =
          card.kind === "todo"
            ? textDownloadName().replace(/\.txt$/, ".todo.json")
            : downloaded.name;
        const name = safeName(original),
          dot = name.lastIndexOf("."),
          stem = dot > 0 ? name.slice(0, dot) : name,
          suffix = dot > 0 ? name.slice(dot) : "";
        let path = prefix + name,
          index = 2;
        while (
          used.has(path.toLowerCase()) ||
          path.toLowerCase().endsWith(`/${METADATA}`)
        )
          path = `${prefix}${stem} (${index++})${suffix}`;
        used.add(path.toLowerCase());
        entries[path] =
          card.kind === "todo"
            ? strToU8(
                JSON.stringify(
                  {
                    tasks:
                      card.tasks?.map(({ text, done }) => ({ text, done })) ||
                      [],
                  },
                  null,
                  2,
                ),
              )
            : card.kind === "miniature"
              ? strToU8(card.text)
              : new Uint8Array(await downloaded.blob.arrayBuffer());
        let coverFile: string | undefined;
        if (card.kind === "miniature" && card.blob) {
          const extension = card.blob.type === "image/webp" ? "webp" : "png";
          coverFile = `${prefix}${stem}.cover.${extension}`;
          let coverIndex = 2;
          while (used.has(coverFile.toLowerCase()))
            coverFile = `${prefix}${stem}.cover (${coverIndex++}).${extension}`;
          used.add(coverFile.toLowerCase());
          entries[coverFile] = new Uint8Array(await card.blob.arrayBuffer());
        }
        return {
          lock: card.lock,
          locked: card.locked,
          id: card.id,
          kind: card.kind,
          file: path,
          coverFile,
          displayMode: card.displayMode,
          customSize: card.customSize,
          previewWidth: card.previewWidth,
          previewHeight: card.previewHeight,
          contentAspectRatio: card.contentAspectRatio,
          masked: card.masked,
          remark: card.remark,
          textStyle: card.textStyle,
          textRuns: card.textRuns,
          miniatureView: card.miniatureView,
          pdfPage: card.pdfPage,
          slidePage: card.slidePage,
          editableFile: card.editableFile,
          autoTitle: card.autoTitle,
          strokes: card.strokes,
          strokesHidden: card.strokesHidden,
          anchors: card.anchors,
          name: card.title,
          x: card.x,
          y: card.y,
          width: card.width,
          height: card.height,
          textMode: card.textMode,
          markdownMode: card.markdownMode,
          linkDisabled: card.linkDisabled,
          textAutoHeight: card.textAutoHeight,
          color: card.color,
          group: card.group,
          mime: card.mime,
          blobType: card.blob?.type,
          blobName: card.blob instanceof File ? card.blob.name : undefined,
          blobLastModified:
            card.blob instanceof File ? card.blob.lastModified : undefined,
          pin: card.pin,
          pinColor: card.pinColor,
          meeting: card.meeting,
          meetingTodo: card.meetingTodo,
          createdAt: card.createdAt,
          taskIds: card.tasks?.map((t) => t.id),
        };
      }),
    );
    return {
      cards,
      strokes: "strokes" in source ? source.strokes : undefined,
      strokesHidden:
        "strokesHidden" in source ? source.strokesHidden : undefined,
      groups: source.groups,
      connections: source.connections || [],
    };
  };
  const packed = await pack(fragment);
  const contacts =
    "contacts" in fragment && Array.isArray(fragment.contacts)
      ? fragment.contacts
      : undefined;
  entries[METADATA] = strToU8(
    JSON.stringify(
      {
        format: "yua-canvas",
        version: 1,
        ...(fragment.schedule ? { schedule: fragment.schedule } : {}),
        ...(contacts?.length ? { contacts } : {}),
        ...packed,
      },
      null,
      2,
    ),
  );
  const bytes = await new Promise<Uint8Array>((resolve, reject) =>
    zip(entries, { level: 6 }, (error, data) =>
      error ? reject(error) : resolve(data),
    ),
  );
  return new Blob([new Uint8Array(bytes)], { type: "application/zip" });
}
export async function readArchive(
  file: File,
  point: { x: number; y: number },
): Promise<Fragment & { hasMetadata: boolean }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const unzipped = await new Promise<Unzipped>((resolve, reject) =>
    unzip(bytes, (error, data) =>
      error ? reject(Error("ZIP 文件无效或已损坏")) : resolve(data),
    ),
  );
  const entries = new Map(
    Object.entries(unzipped).filter(
      ([path]) =>
        !path.endsWith("/") &&
        !path.startsWith("__MACOSX/") &&
        !path.endsWith(".DS_Store"),
    ),
  );
  const metadata = [...entries.keys()].filter(
    (path) => path === METADATA || path.endsWith(`/${METADATA}`),
  );
  const used = new Set<string>();
  let board: Board = { version: 1, cards: [], groups: [], connections: [] };
  if (metadata.length) {
    if (metadata.length !== 1) throw Error("ZIP 中包含多个画布元数据文件");
    const path = metadata[0],
      prefix = path.slice(0, -METADATA.length);
    let data;
    try {
      data = JSON.parse(strFromU8(entries.get(path)!));
    } catch {
      throw Error("画布元数据无效");
    }
    if (
      !data ||
      data.format !== "yua-canvas" ||
      data.version !== 1 ||
      !Array.isArray(data.cards)
    )
      throw Error("不支持的画布元数据");
    used.add(path);
    const restoreCards = (metadata: any[]): any[] =>
      metadata.map((meta: Record<string, any>) => {
        if (!meta || typeof meta !== "object") throw Error("画布元数据无效");
        if (meta.kind === "canvas") {
          if (!meta.canvas || !Array.isArray(meta.canvas.cards))
            throw Error("子画布元数据无效");
          return {
            ...meta,
            text: "",
            title: typeof meta.name === "string" ? meta.name : "子画布",
            canvas: { ...meta.canvas, cards: restoreCards(meta.canvas.cards) },
          };
        }
        if (meta.kind === "gallery") {
          if (meta.gallery !== undefined && !Array.isArray(meta.gallery))
            throw Error("图库元数据无效");
          const gallery = ((meta.gallery as Record<string, any>[]) || []).map(
            (item) => {
              if (!item || typeof item.file !== "string")
                throw Error("ZIP 中缺少元数据引用的文件");
              const itemPath = prefix + item.file;
              if (!entries.get(itemPath))
                throw Error("ZIP 中缺少元数据引用的文件");
              used.add(itemPath);
              return {
                ...item,
                blob: undefined,
                archiveFile: itemPath,
              };
            },
          );
          return {
            ...meta,
            text: "",
            title: typeof meta.name === "string" ? meta.name : "图库",
            gallery,
          };
        }
        const filePath = prefix + meta.file,
          content = entries.get(filePath);
        if (typeof meta.file !== "string" || !content)
          throw Error("ZIP 中缺少元数据引用的文件");
        used.add(filePath);
        let coverPath: string | undefined;
        if (meta.kind === "miniature" && meta.coverFile !== undefined) {
          if (
            typeof meta.coverFile !== "string" ||
            !entries.has(prefix + meta.coverFile)
          )
            throw Error("ZIP 中缺少场景封面");
          coverPath = prefix + meta.coverFile;
          used.add(coverPath);
        }
        let text = "",
          tasks;
        if (
          !meta.locked &&
          (meta.kind === "text" ||
            meta.kind === "miniature" ||
            meta.kind === "mermaid" ||
            meta.kind === "flowchart" ||
            meta.kind === "mindmap" ||
            meta.kind === "vscode" ||
            meta.kind === "iterm2" ||
            meta.kind === "agent" ||
            meta.kind === "schedule" ||
            meta.kind === "calendar" ||
            meta.kind === "matter" ||
            isToolKind(meta.kind))
        )
          text = strFromU8(content);
        if (meta.kind === "todo") {
          let todo;
          try {
            todo = JSON.parse(strFromU8(content));
          } catch {
            throw Error("ZIP 中的任务数据无效");
          }
          if (
            !todo ||
            !Array.isArray(todo.tasks) ||
            !Array.isArray(meta.taskIds) ||
            todo.tasks.length !== meta.taskIds.length
          )
            throw Error("ZIP 中的任务数据无效");
          tasks = todo.tasks.map(
            (task: Record<string, unknown>, i: number) => ({
              ...task,
              id: meta.taskIds[i],
            }),
          );
        }
        return {
          ...meta,
          title:
            typeof meta.name === "string" ? meta.name : safeName(meta.file),
          text,
          tasks,
          blob: undefined,
          archiveFile: meta.kind === "miniature" ? coverPath : filePath,
          mime: meta.locked
            ? undefined
            : typeof meta.mime === "string"
              ? meta.mime
              : meta.blobType !== undefined || meta.kind === "miniature"
                ? undefined
                : fileMime(meta.file),
        };
      });
    const cards = restoreCards(data.cards);
    board = await importBoard(
      JSON.stringify({
        version: 1,
        ...(data.schedule !== undefined ? { schedule: data.schedule } : {}),
        ...(data.contacts !== undefined ? { contacts: data.contacts } : {}),
        cards,
        groups: data.groups,
        strokes: data.strokes,
        strokesHidden: data.strokesHidden,
        connections: data.connections,
      }),
      (path, mime) => {
        const content = entries.get(path);
        return content
          ? new Blob([new Uint8Array(content)], { type: mime })
          : undefined;
      },
    );
  }
  const files = [...entries]
    .filter(([path]) => !used.has(path))
    .map(
      ([path, content]) =>
        new File([new Uint8Array(content)], safeName(path), {
          type: fileMime(path),
        }),
    );
  const extra = await cardsFromFiles(
    files,
    board.cards.length
      ? {
          x: Math.max(...board.cards.map((c) => c.x + cardRect(c).width)) + 30,
          y: point.y,
        }
      : point,
  );
  if (
    !board.cards.length &&
    !board.groups.length &&
    !board.strokes?.length &&
    !board.schedule?.items.length &&
    !extra.length
  )
    throw Error("ZIP 中没有可导入的元素");
  return {
    ...board,
    cards: [...board.cards, ...extra],
    hasMetadata: metadata.length > 0,
  };
}
