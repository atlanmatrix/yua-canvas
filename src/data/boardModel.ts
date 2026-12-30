import type { ContactEntry } from "../features/schedule/contactsData";
import type { Connection } from "../features/canvas/connections";
import type { Envelope, LockProfile } from "./encryptionSchema";
import type { MeetingMeta, MeetingTodoLink } from "../features/schedule/meetingMinutes";
import type {
  CardStroke,
  DisplayMode,
  ImageAnchor,
  Stroke,
  TextRun,
  TextStyle,
} from "../features/canvas/presentation";
import type { ScheduleState } from "../features/schedule/scheduleData";
import { TOOL_KINDS, type ToolKind } from "../features/tools/toolSchema";

export type { ImageAnchor };

export type PinColor = "info" | "warn" | "danger" | "normal";

export type GalleryImage = {
  id: string;
  title: string;
  mime?: string;
  blob: Blob;
  width?: number;
  height?: number;
  createdAt?: number;
};

export type Card = {
  inheritedLock?: Envelope;
  lock?: Envelope;
  locked?: boolean;
  id: string;
  pin?: string;
  pinColor?: PinColor;
  kind:
    | "image"
    | "gallery"
    | "file"
    | "todo"
    | "canvas"
    | "mindmap"
    | "mermaid"
    | "flowchart"
    | "vscode"
    | "iterm2"
    | "matter"
    | ToolKind;
  title: string;
  text: string;
  x: number;
  y: number;
  color: string;
  width?: number;
  height?: number;
  displayMode?: DisplayMode;
  customSize?: { width: number; height: number; base?: "large" };
  previewWidth?: number;
  previewHeight?: number;
  contentAspectRatio?: number;
  masked?: boolean;
  remark?: string;
  textStyle?: TextStyle;
  textRuns?: TextRun[];
  textMode?: "wrap" | "scroll";
  markdownMode?: "source" | "wysiwyg";
  linkDisabled?: boolean;
  textAutoHeight?: boolean;
  blob?: Blob;
  mime?: string;
  group?: string;
  tasks?: Task[];
  gallery?: GalleryImage[];
  galleryViewMode?: "stack" | "icon";
  canvas?: Board;
  pdfPage?: number;
  slidePage?: number;
  editableFile?: boolean;
  autoTitle?: boolean;
  strokes?: CardStroke[];
  strokesHidden?: boolean;
  anchors?: ImageAnchor[];
  meeting?: MeetingMeta;
  meetingTodo?: MeetingTodoLink;
  createdAt?: number;
  updatedAt?: number;
};

export const VALID_CARD_KINDS: readonly Card["kind"][] = [
  "image",
  "gallery",
  "file",
  "todo",
  "canvas",
  "mindmap",
  "mermaid",
  "flowchart",
  "vscode",
  "iterm2",
  "matter",
  ...TOOL_KINDS,
];

const VALID_CARD_KIND_SET = new Set<string>(VALID_CARD_KINDS);

export function isValidCardKind(kind: unknown): kind is Card["kind"] {
  return typeof kind === "string" && VALID_CARD_KIND_SET.has(kind);
}

export type Task = { id: string; text: string; done: boolean };
export type Rect = { x: number; y: number; width: number; height: number };

export type Group = {
  id: string;
  pin?: string;
  pinColor?: PinColor;
  name: string;
  color?: string;
  bounds?: Rect;
  parent?: string;
  displayMode?: "flat" | "list";
  activeCard?: string;
  masked?: boolean;
  remark?: string;
  updatedAt?: number;
};

export type View = { x: number; y: number; z: number };
export type Navigation = { path: string[]; views: Record<string, View> };

export type BoardSyncMeta = {
  schema: 2;
  clientId?: string;
  updatedAt?: number;
  tombstones?: Record<string, number>;
};

export type Board = {
  protection?: Envelope;
  lockProfile?: LockProfile;
  version: 1;
  parentCreated?: boolean;
  id?: string;
  schedule?: ScheduleState;
  contacts?: ContactEntry[];
  cards: Card[];
  groups: Group[];
  strokes?: Stroke[];
  strokesHidden?: boolean;
  connections?: Connection[];
  view?: View;
  activePath?: string[];
  sync?: BoardSyncMeta;
};

export const emptyBoard: Board = { version: 1, cards: [], groups: [] };

export type LocalBoardMeta = {
  localVersion: number;
  updatedAt: number;
  lastWriterTabId?: string;
};

export type ServerSyncState = {
  serverId: string;
  owner: string;
  revision: number;
  fingerprint: string;
  manifestHash?: string;
  syncedAt?: string;
  baseBoard?: Board;
  baseManifest?: Record<string, unknown>;
  lastError?: string;
};

export type CachedSyncObject = {
  hash: string;
  entityType: string;
  payload: string;
  updatedAt: number;
};

export type RecoveryEntry = {
  id: string;
  createdAt: number;
  reason: string;
  serverId?: string;
  board: Board;
};

export type RecoverySummary = {
  id: string;
  createdAt: number;
  reason: string;
  serverId?: string;
  cardCount: number;
};

export type CanvasClipboard = {
  token: string;
  fragment: { cards: Card[]; groups: Group[]; connections?: Connection[] };
  offset: number;
};

export const MIN_CANVAS_ZOOM = 0.1;
export const MAX_CANVAS_ZOOM = 4;

export function validView(view: unknown): view is View {
  if (!view || typeof view !== "object") return false;
  const v = view as Partial<View>;
  return (
    [v.x, v.y, v.z].every(Number.isFinite) &&
    Math.abs(v.x!) <= 1e9 &&
    Math.abs(v.y!) <= 1e9 &&
    v.z! >= MIN_CANVAS_ZOOM &&
    v.z! <= MAX_CANVAS_ZOOM
  );
}

// Strictly larger enclosing frames keep parent links acyclic, including equal frames.
export function attachParents(groups: Group[]): Group[] {
  return groups.map((group) => {
    const b = group.bounds;
    const parent = b
      ? groups
          .filter((g) => {
            const p = g.bounds;
            return (
              g.id !== group.id &&
              p &&
              p.width * p.height > b.width * b.height &&
              b.x >= p.x &&
              b.y >= p.y &&
              b.x + b.width <= p.x + p.width &&
              b.y + b.height <= p.y + p.height
            );
          })
          .sort(
            (a, b) =>
              a.bounds!.width * a.bounds!.height -
                b.bounds!.width * b.bounds!.height ||
              Number(b.id === group.parent) - Number(a.id === group.parent) ||
              a.id.localeCompare(b.id),
          )[0]?.id
      : undefined;
    return { ...group, parent };
  });
}

export function groupTreeIds(groups: Group[], root: string): Set<string> {
  const ids = new Set([root]);
  for (let changed = true; changed;) {
    changed = false;
    for (const g of groups)
      if (g.parent && ids.has(g.parent) && !ids.has(g.id)) {
        ids.add(g.id);
        changed = true;
      }
  }
  return ids;
}

export function groupDepth(groups: Group[], id: string): number {
  const seen = new Set<string>();
  let group = groups.find((g) => g.id === id);
  while (group?.parent && !seen.has(group.parent)) {
    seen.add(group.parent);
    group = groups.find((g) => g.id === group!.parent);
  }
  return seen.size;
}
