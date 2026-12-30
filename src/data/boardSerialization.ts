import { isApplicationKind, validApplicationText } from "../features/tools/appAssociations";
import { locateBoard, migrateGroups } from "./canvasHierarchy";
import { pruneConnections, validEndpoint, type Connection } from "../features/canvas/connections";
import {
  normalizeContacts,
  validContacts,
} from "../features/schedule/contactsData";
import {
  hasProtected,
  validEnvelope,
  validLockProfile,
  type Envelope,
  type LockProfile,
} from "./encryptionSchema";
import { parseFlowchart } from "../features/flowchart/flowchartData";
import {
  validMeetingMeta,
  validMeetingTodoLink,
  type MeetingMeta,
  type MeetingTodoLink,
} from "../features/schedule/meetingMinutes";
import { parseMindMap } from "../features/editors/mindMapData";
import {
  validCardStrokes,
  validImageAnchors,
  validPresentation,
  validStrokes,
  type CardStroke,
  type DisplayMode,
  type ImageAnchor,
  type TextRun,
  type TextStyle,
} from "../features/canvas/presentation";
import { protectPreviewCaches } from "./previewDisk";
import {
  isCalendarKind,
  mergeScheduleStates,
  normalizeScheduleState,
  parseScheduleState,
  validMatterText,
  validScheduleState,
  validScheduleText,
  type ScheduleState,
} from "../features/schedule/scheduleData";
import { isToolKind, validToolText, type ToolKind } from "../features/tools/tools";
import {
  convertLegacyTextCard,
  migrateLegacySchedule,
} from "./boardMigrations";
import {
  isValidCardKind,
  validView,
  type Board,
  type BoardSyncMeta,
  type Card,
  type GalleryImage,
  type Group,
  type PinColor,
  type Rect,
  type Task,
  type View,
} from "./boardModel";

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
export async function serializeBoardRaw(
  board: Board,
  transformBoard?: (b: Board) => Promise<Board>,
): Promise<object> {
  if (transformBoard) board = await transformBoard(board);
  return {
    ...board,
    cards: await Promise.all(
      board.cards.map(async (card) => ({
        ...card,
        blobType: card.blob?.type,
        blobName: card.blob instanceof File ? card.blob.name : undefined,
        blobLastModified:
          card.blob instanceof File ? card.blob.lastModified : undefined,
        canvas:
          card.kind === "canvas" && card.canvas
            ? await serializeBoardRaw(card.canvas, transformBoard)
            : undefined,
        gallery:
          card.kind === "gallery" && card.gallery
            ? await Promise.all(
                card.gallery.map(async (item) => ({
                  id: item.id,
                  title: item.title,
                  mime: item.mime,
                  ...(item.width !== undefined ? { width: item.width } : {}),
                  ...(item.height !== undefined ? { height: item.height } : {}),
                  ...(item.createdAt !== undefined
                    ? { createdAt: item.createdAt }
                    : {}),
                  blobType: item.blob.type,
                  blobName:
                    item.blob instanceof File ? item.blob.name : undefined,
                  blobLastModified:
                    item.blob instanceof File
                      ? item.blob.lastModified
                      : undefined,
                  blob: await blobToDataUrl(item.blob),
                })),
              )
            : undefined,
        blob: card.blob ? await blobToDataUrl(card.blob) : undefined,
      })),
    ),
  };
}

export async function importBoard(
  raw: string,
  attachment?: (path: string, mime: string) => Blob | undefined,
  depth = 0,
  boardIds = new Set<string>(),
): Promise<Board> {
  if (depth > 128) throw Error("画布嵌套过深");
  const data = JSON.parse(raw);
  if (data.lockProfile !== undefined && !validLockProfile(data.lockProfile))
    throw Error("加密主密码配置无效");
  if (
    data.version !== 1 ||
    !Array.isArray(data.cards) ||
    !Array.isArray(data.groups)
  )
    throw new Error("不是有效的 Yua 画布文件");
  if (
    data.id !== undefined &&
    (typeof data.id !== "string" ||
      !data.id ||
      data.id.length > 200 ||
      boardIds.has(data.id))
  )
    throw Error("画布标识无效");
  if (
    data.parentCreated !== undefined &&
    typeof data.parentCreated !== "boolean"
  )
    throw Error("父画布状态无效");
  if (data.schedule !== undefined && !validScheduleState(data.schedule))
    throw Error("日程数据无效");
  if (
    data.contacts !== undefined &&
    (depth > 0 || !validContacts(data.contacts))
  )
    throw Error("通讯录数据无效");
  const normalizedContacts =
    depth === 0 && data.contacts !== undefined
      ? normalizeContacts(data.contacts)
      : undefined;
  const normalizedSchedule =
    data.schedule !== undefined
      ? normalizeScheduleState(data.schedule)
      : undefined;
  const legacySchedules: ScheduleState[] = [];
  const droppedLegacyIds = new Set<string>();
  const rawView = validView(data.view)
    ? { x: data.view.x, y: data.view.y, z: data.view.z }
    : undefined;
  const rawActivePath =
    depth === 0 &&
    Array.isArray(data.activePath) &&
    data.activePath.length > 0 &&
    data.activePath.length <= 128 &&
    data.activePath.every(
      (id: unknown) =>
        typeof id === "string" && id.length > 0 && id.length <= 200,
    )
      ? (data.activePath as string[])
      : undefined;
  const boardId: string | undefined =
    data.id || (depth ? crypto.randomUUID() : undefined);
  if (boardId) boardIds.add(boardId);
  const ids = new Set<string>();
  const groups: Group[] = data.groups.map((g: Group) => {
    if (!validPresentation(g, true)) throw Error("分组显示设置无效");
    if (typeof g.id !== "string" || typeof g.name !== "string" || ids.has(g.id))
      throw new Error("分组数据无效");
    ids.add(g.id);
    if (
      g.color !== undefined &&
      (typeof g.color !== "string" || !/^#[0-9a-f]{6}$/i.test(g.color))
    )
      throw Error("分组颜色无效");
    if (
      g.bounds &&
      (!g.bounds ||
        ![g.bounds.x, g.bounds.y, g.bounds.width, g.bounds.height].every(
          (v) => Number.isFinite(v) && Math.abs(v) <= 1e7,
        ) ||
        g.bounds.width < 160 ||
        g.bounds.height < 120)
    )
      throw new Error("分组尺寸无效");
    return {
      id: g.id,
      ...(validPin(g.pin) !== undefined ? { pin: validPin(g.pin) } : {}),
      pinColor: validPinColor(g.pinColor),
      displayMode: g.displayMode,
      activeCard: g.activeCard,
      masked: g.masked,
      remark: g.remark,
      name: g.name,
      color: g.color,
      parent: typeof g.parent === "string" ? g.parent : undefined,
      bounds: g.bounds
        ? {
            x: g.bounds.x,
            y: g.bounds.y,
            width: g.bounds.width,
            height: g.bounds.height,
          }
        : undefined,
      ...(typeof g.updatedAt === "number" &&
      Number.isFinite(g.updatedAt) &&
      g.updatedAt >= 0
        ? { updatedAt: g.updatedAt }
        : {}),
    };
  });
  ids.clear();
  const cards: Card[] = (
    await Promise.all(
      data.cards.map(
        async (c: Record<string, unknown>): Promise<Card | null> => {
          if (!c || typeof c !== "object") throw new Error("卡片数据无效");
          const isLegacyCal = isCalendarKind(c.kind as string);
          const isLegacyText = c.kind === "text";
          const isObsoleteKind =
            !isLegacyCal &&
            !isLegacyText &&
            typeof c.kind === "string" &&
            c.kind.length > 0 &&
            !isValidCardKind(c.kind);
          if (
            typeof c.id !== "string" ||
            !c.id ||
            ids.has(c.id) ||
            (!isLegacyCal &&
              !isLegacyText &&
              !isObsoleteKind &&
              !isValidCardKind(c.kind))
          )
            throw new Error("卡片数据无效");
          if (isObsoleteKind) {
            ids.add(c.id);
            droppedLegacyIds.add(c.id);
            return null;
          }
          if (
            typeof c.title !== "string" ||
            typeof c.text !== "string" ||
            !Number.isFinite(c.x) ||
            !Number.isFinite(c.y) ||
            Math.abs(c.x as number) > 1e7 ||
            Math.abs(c.y as number) > 1e7
          )
            throw new Error("卡片数据无效");
          if (
            c.createdAt !== undefined &&
            (typeof c.createdAt !== "number" ||
              !Number.isFinite(c.createdAt) ||
              c.createdAt <= 0)
          )
            throw Error("卡片创建时间无效");
          if (c.kind === "mindmap") parseMindMap(c.text);
          if (c.kind === "flowchart") parseFlowchart(c.text);
          if (!validPresentation(c)) throw Error("组件显示设置无效");
          if (isLegacyCal) {
            if (!validScheduleText(c.text)) throw Error("日程数据无效");
            ids.add(c.id);
            droppedLegacyIds.add(c.id);
            legacySchedules.push(parseScheduleState(c.text));
            return null;
          }
          if (c.lock !== undefined || c.locked !== undefined) {
            if (
              !validEnvelope(c.lock) ||
              c.locked !== true ||
              (c.kind !== "file" && c.kind !== "text") ||
              c.text !== "" ||
              c.title !== "已锁定组件" ||
              c.canvas !== undefined ||
              c.tasks !== undefined ||
              c.gallery !== undefined ||
              c.galleryViewMode !== undefined ||
              c.anchors !== undefined ||
              c.remark !== undefined ||
              c.pin !== undefined ||
              c.mime !== undefined ||
              c.textStyle !== undefined ||
              c.linkDisabled !== undefined ||
              c.meeting !== undefined ||
              c.meetingTodo !== undefined ||
              c.createdAt !== undefined
            )
              throw Error("加密组件数据无效");
          }
          if (
            isToolKind(c.kind as string) &&
            !validToolText(c.kind as ToolKind, c.text)
          )
            throw Error("工具配置无效");
          if (c.kind === "matter" && !validMatterText(c.text))
            throw Error("事项数据无效");
          if (
            c.meeting !== undefined &&
            (c.kind !== "file" || !validMeetingMeta(c.meeting))
          )
            throw Error("会议纪要元数据无效");
          if (
            c.meetingTodo !== undefined &&
            (c.kind !== "todo" || !validMeetingTodoLink(c.meetingTodo))
          )
            throw Error("会议待办关联数据无效");
          ids.add(c.id);
      if (
        isApplicationKind(c.kind as string) &&
        !validApplicationText(c.kind as "vscode" | "iterm2", c.text)
      )
        throw Error("应用关联配置无效");
      if (
        c.pdfPage !== undefined &&
        (c.kind !== "file" ||
          !Number.isSafeInteger(c.pdfPage) ||
          (c.pdfPage as number) < 1)
      )
        throw Error("PDF 页码无效");
      if (
        c.slidePage !== undefined &&
        (c.kind !== "file" ||
          !Number.isSafeInteger(c.slidePage) ||
          (c.slidePage as number) < 1)
      )
        throw Error("幻灯片页码无效");
      if (
        c.editableFile !== undefined &&
        (c.kind !== "file" || typeof c.editableFile !== "boolean")
      )
        throw Error("文件编辑设置无效");
      if (
        c.autoTitle !== undefined &&
        (c.kind !== "file" || typeof c.autoTitle !== "boolean")
      )
        throw Error("文件标题设置无效");
      if (
        c.strokesHidden !== undefined &&
        typeof c.strokesHidden !== "boolean"
      )
        throw Error("画笔显示设置无效");
      if (!validCardStrokes(c.strokes)) throw Error("画笔数据无效");
      if (!validImageAnchors(c.anchors, c.kind)) throw Error("锚点数据无效");
      if (c.mime !== undefined && typeof c.mime !== "string")
        throw Error("附件 MIME 类型无效");
      if (c.blobType !== undefined && typeof c.blobType !== "string")
        throw Error("附件类型无效");
      if (
        (c.width !== undefined &&
          (!Number.isFinite(c.width) ||
            (c.width as number) <= 0 ||
            (c.width as number) > 1e7)) ||
        (c.height !== undefined &&
          (!Number.isFinite(c.height) ||
            (c.height as number) <= 0 ||
            (c.height as number) > 1e7))
      )
        throw new Error("元素尺寸无效");
      if (
        (c.textMode !== undefined &&
          !["wrap", "scroll"].includes(c.textMode as string)) ||
        (c.markdownMode !== undefined &&
          !["source", "wysiwyg"].includes(c.markdownMode as string)) ||
        (c.linkDisabled !== undefined &&
          (!isLegacyText || typeof c.linkDisabled !== "boolean")) ||
        (c.textAutoHeight !== undefined &&
          typeof c.textAutoHeight !== "boolean")
      )
        throw Error("文本显示设置无效");
      if (
        c.galleryViewMode !== undefined &&
        (c.kind !== "gallery" ||
          !["stack", "icon"].includes(c.galleryViewMode as string))
      )
        throw Error("图库显示模式无效");
      const decodeAttachmentBlob = (item: Record<string, unknown>): Blob | undefined => {
        if (item.mime !== undefined && typeof item.mime !== "string")
          throw Error("附件 MIME 类型无效");
        if (item.blobType !== undefined && typeof item.blobType !== "string")
          throw Error("附件类型无效");
        let resolved: Blob | undefined =
          attachment && typeof item.archiveFile === "string"
            ? attachment(
                item.archiveFile,
                typeof item.mime === "string"
                  ? item.mime
                  : "application/octet-stream",
              )
            : undefined;
        if (item.blob !== undefined) {
          if (
            typeof item.blob !== "string" ||
            !/^data:[^,]*;base64,/.test(item.blob)
          )
            throw new Error("附件数据无效");
          const [header, body] = item.blob.split(",");
          const bytes = Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0));
          resolved = new Blob([bytes], {
            type:
              typeof item.blobType === "string"
                ? item.blobType
                : header.slice(5, -7),
          });
        }
        if (
          resolved &&
          typeof item.blobType === "string" &&
          resolved.type !== item.blobType
        )
          resolved = resolved.slice(0, resolved.size, item.blobType);
        if (item.blobName !== undefined || item.blobLastModified !== undefined) {
          if (
            !resolved ||
            typeof item.blobName !== "string" ||
            typeof item.blobLastModified !== "number" ||
            !Number.isFinite(item.blobLastModified)
          )
            throw Error("附件文件元数据无效");
          resolved = new File([resolved], item.blobName, {
            type: resolved.type,
            lastModified: item.blobLastModified,
          });
        }
        return resolved;
      };
      let blob: Blob | undefined =
        attachment &&
        (c.kind === "file" ||
          c.kind === "image" ||
          c.locked === true) &&
        typeof c.archiveFile === "string"
          ? attachment(
              c.archiveFile,
              typeof c.mime === "string" ? c.mime : "application/octet-stream",
            )
          : undefined;
      if (c.blob !== undefined) {
        if (typeof c.blob !== "string" || !/^data:[^,]*;base64,/.test(c.blob))
          throw new Error("附件数据无效");
        const [header, body] = c.blob.split(",");
        const bytes = Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0));
        blob = new Blob([bytes], {
          type:
            typeof c.blobType === "string" ? c.blobType : header.slice(5, -7),
        });
      }
      if (blob && typeof c.blobType === "string" && blob.type !== c.blobType)
        blob = blob.slice(0, blob.size, c.blobType);
      if (c.blobName !== undefined || c.blobLastModified !== undefined) {
        if (
          !blob ||
          typeof c.blobName !== "string" ||
          typeof c.blobLastModified !== "number" ||
          !Number.isFinite(c.blobLastModified)
        )
          throw Error("附件文件元数据无效");
        blob = new File([blob], c.blobName, {
          type: blob.type,
          lastModified: c.blobLastModified,
        });
      }
      if ((c.kind === "image" || c.kind === "file") && !blob)
        throw new Error("缺少附件");
      if (c.locked && (!blob || blob.size < 16)) throw Error("缺少加密内容");
      let gallery: GalleryImage[] | undefined;
      if (c.kind === "gallery") {
        if (c.gallery !== undefined && !Array.isArray(c.gallery))
          throw new Error("图库数据无效");
        const galleryIds = new Set<string>();
        gallery = ((c.gallery as Record<string, unknown>[]) || []).map(
          (item) => {
            if (
              !item ||
              typeof item !== "object" ||
              typeof item.id !== "string" ||
              !item.id ||
              galleryIds.has(item.id) ||
              typeof item.title !== "string"
            )
              throw new Error("图库图片数据无效");
            if (
              (item.width !== undefined &&
                (typeof item.width !== "number" ||
                  !Number.isFinite(item.width) ||
                  item.width <= 0 ||
                  item.width > 1e7)) ||
              (item.height !== undefined &&
                (typeof item.height !== "number" ||
                  !Number.isFinite(item.height) ||
                  item.height <= 0 ||
                  item.height > 1e7))
            )
              throw new Error("图库图片数据无效");
            if (
              item.createdAt !== undefined &&
              (typeof item.createdAt !== "number" ||
                !Number.isFinite(item.createdAt) ||
                item.createdAt <= 0)
            )
              throw new Error("图库图片数据无效");
            galleryIds.add(item.id);
            const itemBlob = decodeAttachmentBlob(item);
            if (!itemBlob) throw new Error("图库缺少图片附件");
            return {
              id: item.id,
              title: item.title,
              mime:
                typeof item.mime === "string"
                  ? item.mime
                  : item.blobType === undefined
                    ? itemBlob.type
                    : undefined,
              blob: itemBlob,
              ...(item.width !== undefined
                ? { width: item.width as number }
                : {}),
              ...(item.height !== undefined
                ? { height: item.height as number }
                : {}),
              ...(item.createdAt !== undefined
                ? { createdAt: item.createdAt as number }
                : {}),
            };
          },
        );
      }
      let tasks: Task[] | undefined;
      if (c.kind === "todo") {
        if (!Array.isArray(c.tasks)) throw new Error("任务数据无效");
        const taskIds = new Set<string>();
        tasks = c.tasks.map((t) => {
          if (
            !t ||
            typeof t.id !== "string" ||
            taskIds.has(t.id) ||
            typeof t.text !== "string" ||
            typeof t.done !== "boolean"
          )
            throw new Error("任务数据无效");
          taskIds.add(t.id);
          return { id: t.id, text: t.text, done: t.done };
        });
      }
      const anchors: ImageAnchor[] | undefined =
        c.kind === "image" && Array.isArray(c.anchors) && c.anchors.length
          ? (c.anchors as ImageAnchor[]).map((a) => ({
              id: a.id,
              x: a.x,
              y: a.y,
            }))
          : undefined;
      if (c.kind === "canvas" && (!c.canvas || typeof c.canvas !== "object"))
        throw Error("子画布数据无效");
      const canvas =
        c.kind === "canvas"
          ? await importBoard(
              JSON.stringify(c.canvas),
              attachment,
              depth + 1,
              boardIds,
            )
          : undefined;
      const sanitizedGroup =
        typeof c.group === "string" && groups.some((g) => g.id === c.group)
          ? c.group
          : undefined;
      const sanitizedColor =
        typeof c.color === "string" && /^#[0-9a-f]{6}$/i.test(c.color)
          ? c.color
          : "#fffdf5";
      const sanitizedPin = validPin(c.pin);
      const sanitizedPinColor = validPinColor(c.pinColor);
      const sanitizedUpdatedAt =
        !c.locked &&
        typeof c.updatedAt === "number" &&
        Number.isFinite(c.updatedAt) &&
        c.updatedAt >= 0
          ? c.updatedAt
          : undefined;
      if (isLegacyText || c.locked === true) {
        return convertLegacyTextCard(
          {
            ...c,
            color: sanitizedColor,
            group: sanitizedGroup,
            pin: sanitizedPin,
            pinColor: sanitizedPinColor,
            updatedAt: sanitizedUpdatedAt,
          },
          blob,
        );
      }
      return {
        displayMode: c.displayMode as Card["displayMode"],
        customSize: c.customSize as Card["customSize"],
        previewWidth: c.previewWidth as number | undefined,
        previewHeight: c.previewHeight as number | undefined,
        contentAspectRatio: c.contentAspectRatio as number | undefined,
        masked: c.masked as boolean | undefined,
        remark: c.remark as string | undefined,
        textStyle: c.textStyle as Card["textStyle"],
        textRuns: c.textRuns as Card["textRuns"],
        canvas,
        tasks,
        ...(gallery ? { gallery } : {}),
        ...(c.galleryViewMode
          ? { galleryViewMode: c.galleryViewMode as Card["galleryViewMode"] }
          : {}),
        ...(anchors ? { anchors } : {}),
        textMode: c.textMode as Card["textMode"],
        markdownMode: c.markdownMode as Card["markdownMode"],
        width: c.width as number | undefined,
        height: c.height as number | undefined,
        id: c.id,
        ...(typeof c.createdAt === "number" ? { createdAt: c.createdAt } : {}),
        ...(sanitizedUpdatedAt !== undefined
          ? { updatedAt: sanitizedUpdatedAt }
          : {}),
        ...(sanitizedPin !== undefined ? { pin: sanitizedPin } : {}),
        pinColor: sanitizedPinColor,
        kind: c.kind as Card["kind"],
        pdfPage: c.pdfPage as number | undefined,
        slidePage: c.slidePage as number | undefined,
        editableFile: c.editableFile as boolean | undefined,
        ...(c.autoTitle !== undefined
          ? { autoTitle: c.autoTitle as boolean }
          : {}),
        ...(c.strokes !== undefined ? { strokes: c.strokes as CardStroke[] } : {}),
        ...(c.strokesHidden !== undefined
          ? { strokesHidden: c.strokesHidden as boolean }
          : {}),
        ...(c.meeting !== undefined ? { meeting: c.meeting as MeetingMeta } : {}),
        ...(c.meetingTodo !== undefined
          ? { meetingTodo: c.meetingTodo as MeetingTodoLink }
          : {}),
        title: c.title,
        text: c.text,
        x: c.x as number,
        y: c.y as number,
        color: sanitizedColor,
        group: sanitizedGroup,
        mime:
          typeof c.mime === "string"
            ? c.mime
            : c.blobType === undefined
              ? blob?.type
              : undefined,
          blob,
        };
      }),
    )
  ).filter((c): c is Card => c !== null);
  if (data.connections !== undefined && !Array.isArray(data.connections))
    throw new Error("连线数据无效");
  const connectionIds = new Set<string>();
  const connections: Connection[] = (data.connections || [])
    .filter(
      (c: Connection) =>
        !c ||
        !c.from ||
        !c.to ||
        (!droppedLegacyIds.has(c.from.card) &&
          !droppedLegacyIds.has(c.to.card)),
    )
    .map((c: Connection) => {
      if (
        !c ||
        typeof c.id !== "string" ||
        connectionIds.has(c.id) ||
        !validEndpoint(c.from, cards) ||
        !validEndpoint(c.to, cards) ||
        c.from.card === c.to.card ||
        (c.routing !== undefined &&
          c.routing !== "curve" &&
          c.routing !== "elbow") ||
        (c.arrowheads !== undefined &&
          c.arrowheads !== "none" &&
          c.arrowheads !== "end" &&
          c.arrowheads !== "both") ||
        (c.selectionEffect !== undefined &&
          c.selectionEffect !== "highlight" &&
          c.selectionEffect !== "flow") ||
        (c.alwaysFlow !== undefined && typeof c.alwaysFlow !== "boolean") ||
        (c.label !== undefined &&
          (typeof c.label !== "string" || c.label.length > 1000)) ||
        (c.labelPosition !== undefined &&
          (typeof c.labelPosition !== "number" ||
            !Number.isFinite(c.labelPosition) ||
            c.labelPosition < 0 ||
            c.labelPosition > 1))
      )
        throw new Error("连线数据无效");
      connectionIds.add(c.id);
      return {
        id: c.id,
        label: c.label,
        ...(c.labelPosition !== undefined
          ? { labelPosition: c.labelPosition }
          : {}),
        routing: c.routing,
        arrowheads: c.arrowheads,
        ...(c.selectionEffect !== undefined
          ? { selectionEffect: c.selectionEffect }
          : {}),
        ...(c.alwaysFlow ? { alwaysFlow: true } : {}),
        from: {
          card: c.from.card,
          side: c.from.side,
          ...(c.from.task !== undefined ? { task: c.from.task } : {}),
          ...(c.from.anchor !== undefined ? { anchor: c.from.anchor } : {}),
        },
        to: {
          card: c.to.card,
          side: c.to.side,
          ...(c.to.task !== undefined ? { task: c.to.task } : {}),
          ...(c.to.anchor !== undefined ? { anchor: c.to.anchor } : {}),
        },
        ...(typeof c.updatedAt === "number" &&
        Number.isFinite(c.updatedAt) &&
        c.updatedAt >= 0
          ? { updatedAt: c.updatedAt }
          : {}),
      };
    });
  if (
    data.strokesHidden !== undefined &&
    typeof data.strokesHidden !== "boolean"
  )
    throw Error("画笔显示设置无效");
  if (!validStrokes(data.strokes)) throw Error("画笔数据无效");
  const sync = validSyncMeta(data.sync);
  if (data.lockProfile || hasProtected({ cards })) await protectPreviewCaches();
  const mergedSchedule = mergeScheduleStates([
    ...(normalizedSchedule ? [normalizedSchedule] : []),
    ...legacySchedules,
  ]);
  const sanitizedGroups = droppedLegacyIds.size
    ? groups.map((g) =>
        g.activeCard && droppedLegacyIds.has(g.activeCard)
          ? { ...g, activeCard: undefined }
          : g,
      )
    : groups;
  const result = migrateGroups({
    ...(data.lockProfile
      ? { lockProfile: data.lockProfile as LockProfile }
      : {}),
    ...(data.strokes !== undefined ? { strokes: data.strokes } : {}),
    ...(data.strokesHidden !== undefined
      ? { strokesHidden: data.strokesHidden }
      : {}),
    version: 1,
    id: boardId,
    ...(data.parentCreated !== undefined
      ? { parentCreated: data.parentCreated }
      : {}),
    ...(mergedSchedule ? { schedule: mergedSchedule } : {}),
    ...(normalizedContacts && normalizedContacts.length > 0
      ? { contacts: normalizedContacts }
      : {}),
    cards,
    groups: sanitizedGroups,
    ...(data.connections !== undefined ? { connections } : {}),
    ...(rawView ? { view: rawView } : {}),
    ...(sync ? { sync } : {}),
  });
  if (rawActivePath) {
    const resolvedPath = locateBoard(result, rawActivePath).path;
    if (resolvedPath.length > 0) result.activePath = resolvedPath;
  }
  return depth === 0 ? migrateLegacySchedule(result) : result;
}

function validSyncMeta(value: unknown): BoardSyncMeta | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("画布同步元数据无效");
  const raw = value as Record<string, unknown>;
  const meta: BoardSyncMeta = { schema: 2 };
  if (typeof raw.clientId === "string" && raw.clientId.length <= 128) {
    meta.clientId = raw.clientId;
  }
  if (
    typeof raw.updatedAt === "number" &&
    Number.isFinite(raw.updatedAt) &&
    raw.updatedAt >= 0
  ) {
    meta.updatedAt = raw.updatedAt;
  }
  if (raw.tombstones !== undefined) {
    if (
      !raw.tombstones ||
      typeof raw.tombstones !== "object" ||
      Array.isArray(raw.tombstones)
    )
      throw Error("画布同步删除记录无效");
    const tombstones: Record<string, number> = Object.create(null);
    const entries = Object.entries(raw.tombstones as Record<string, unknown>);
    if (entries.length > 5000) throw Error("画布同步删除记录过多");
    for (const [k, v] of entries) {
      if (
        typeof k === "string" &&
        k.length > 0 &&
        k.length <= 256 &&
        typeof v === "number" &&
        Number.isFinite(v) &&
        v >= 0
      ) {
        tombstones[k] = v;
      }
    }
    if (Object.keys(tombstones).length) meta.tombstones = tombstones;
  }
  return meta;
}

function validPinColor(value: unknown): PinColor | undefined {
  return value === "info" ||
    value === "warn" ||
    value === "danger" ||
    value === "normal"
    ? value
    : undefined;
}
function validPin(value: unknown): string | undefined {
  if (value === undefined) return;
  if (typeof value !== "string" || !value.trim() || value.length > 100)
    throw Error("Pin 名称无效");
  return value.trim();
}
