import { isApplicationKind } from "./appAssociations";
import { isPdfFile } from "./clipboard";
import { isXlsxFile, officeKind } from "./files";
import { parseFlowchart } from "./flowchartData";
import { t as tr } from "./i18n";
import { parseMindMap } from "./mindMapData";
import { isGameKind } from "./relaxGames";
import { parseMatterState } from "./scheduleData";
import { cardLinkLabel } from "./scheduleWorkspace";
import type { Board, Card } from "./storage";
import { isToolKind, TOOL_NAMES } from "./tools";

export type FileTreeCategory =
  | "canvas"
  | "file"
  | "pdf"
  | "docx"
  | "xlsx"
  | "pptx"
  | "meeting"
  | "todo"
  | "image"
  | "gallery"
  | "mindmap"
  | "flowchart"
  | "mermaid"
  | "miniature"
  | "matter"
  | "application"
  | "agent"
  | "tool"
  | "relax"
  | "locked";

export type FileTreeSort = "folders-first" | "name" | "type" | "created";

export type BreadcrumbItem = {
  key: string;
  name: string;
  nodeType: "canvas" | "card";
  canvasPath?: string[];
};

type FileTreeNodeBase = {
  key: string;
  depth: number;
  parentPath: string[];
  name: string;
  category: FileTreeCategory;
  typeLabel: string;
  summary: string;
  createdAt?: number;
  updatedAt?: number;
  breadcrumb: BreadcrumbItem[];
  totalCount: number;
  childCanvasCount: number;
  childItemCount: number;
};

export type FileTreeCanvasNode = FileTreeNodeBase & {
  nodeType: "canvas";
  canvasPath: string[];
  cardId?: string;
  board: Board;
  card?: Card;
  isRoot: boolean;
  children: FileTreeNode[];
};

export type FileTreeCardNode = FileTreeNodeBase & {
  nodeType: "card";
  cardId: string;
  card: Card;
  children: [];
};

export type FileTreeNode = FileTreeCanvasNode | FileTreeCardNode;

export type FileTreeFilterResult = {
  tree: FileTreeCanvasNode;
  autoExpandKeys: Set<string>;
  matchCount: number;
};

export function cardNodeKey(parentPath: string[], cardId: string): string {
  return parentPath.length ? `${parentPath.join("/")}/${cardId}` : cardId;
}

export function canvasKeyForPath(path: string[]): string {
  return path.length === 0
    ? "root"
    : cardNodeKey(path.slice(0, -1), path[path.length - 1]);
}

export function ancestorKeysForPath(path: string[]): string[] {
  const keys: string[] = [];
  for (let i = 0; i < path.length; i++) {
    keys.push(canvasKeyForPath(path.slice(0, i)));
  }
  return keys;
}

export function formatFileSize(bytes?: number): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0)
    return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function cardCategory(card: Card): FileTreeCategory {
  if (card.locked) return "locked";
  if (card.kind === "file") {
    if (card.meeting) return "meeting";
    if (isXlsxFile(card)) return "xlsx";
    const office = officeKind(card);
    if (office === "docx") return "docx";
    if (office === "pptx") return "pptx";
    if (isPdfFile(card)) return "pdf";
    return "file";
  }
  if (isApplicationKind(card.kind)) return "application";
  if (isGameKind(card.kind)) return "relax";
  if (isToolKind(card.kind)) return "tool";
  switch (card.kind) {
    case "canvas":
    case "todo":
    case "image":
    case "gallery":
    case "mindmap":
    case "flowchart":
    case "mermaid":
    case "miniature":
    case "matter":
    case "agent":
      return card.kind;
    default:
      return "file";
  }
}

export function cardTypeLabel(card: Card, category = cardCategory(card)): string {
  if (card.locked) return tr("已锁定");
  switch (category) {
    case "canvas":
      return tr("子画布");
    case "meeting":
      return tr("会议纪要");
    case "pdf":
      return tr("PDF 文档");
    case "docx":
      return tr("Word 文档");
    case "xlsx":
      return tr("Excel 表格");
    case "pptx":
      return tr("PPT 演示文稿");
    case "file":
      return tr("文件");
    case "todo":
      return tr("任务");
    case "image":
      return tr("图片");
    case "gallery":
      return tr("图集");
    case "mindmap":
      return tr("思维导图");
    case "flowchart":
      return tr("流程图");
    case "mermaid":
      return "Mermaid";
    case "miniature":
      return "Miniature";
    case "matter":
      return tr("事项");
    case "application":
      return card.kind === "vscode" ? "VS Code" : tr("命令执行");
    case "agent":
      return "Agent";
    case "tool":
      return isToolKind(card.kind) ? tr(TOOL_NAMES[card.kind]) : tr("工具");
    case "relax":
      return isGameKind(card.kind) ? tr(TOOL_NAMES[card.kind]) : "Relax";
    case "locked":
      return tr("已锁定");
  }
}

export function cardName(card: Card, category: FileTreeCategory): string {
  if (card.locked) return tr("已锁定组件");
  if (card.masked) return tr("已遮罩");
  if (category === "gallery") return card.title.trim() || tr("图集");
  if (category === "meeting") {
    return card.meeting?.topic?.trim() || card.title.trim() || tr("会议纪要");
  }
  return cardLinkLabel(card);
}

function cardSummary(card: Card, category: FileTreeCategory): string {
  if (card.locked) return tr("需密码解锁");
  if (card.masked) return tr("已开启遮罩保护");
  switch (category) {
    case "gallery":
      return tr("{0} 张图片", card.gallery?.length || 0);
    case "todo": {
      const tasks = card.tasks || [];
      const done = tasks.filter((t) => t.done).length;
      return tr("已完成 {0}/{1}", done, tasks.length);
    }
    case "image": {
      const size = formatFileSize(card.blob?.size);
      return size || tr("图片");
    }
    case "pdf":
    case "docx":
    case "xlsx":
    case "pptx":
    case "file":
    case "meeting": {
      const size = formatFileSize(card.blob?.size);
      if (category === "meeting" && card.meeting?.attendees?.length) {
        return tr("{0} 位参会人", card.meeting.attendees.length);
      }
      if (size) return size;
      const line = card.text
        .split("\n")
        .map((l) => l.trim())
        .find(Boolean);
      return line ? (line.length > 48 ? `${line.slice(0, 48)}…` : line) : "";
    }
    case "mindmap": {
      try {
        const data = parseMindMap(card.text);
        let count = 0;
        const walk = (n: { children: typeof data.root.children }) => {
          count++;
          for (const child of n.children) walk(child);
        };
        walk(data.root);
        return tr("{0} 个节点", count);
      } catch {
        return "";
      }
    }
    case "flowchart": {
      try {
        const data = parseFlowchart(card.text);
        return tr("{0} 节点 · {1} 连线", data.nodes.length, data.edges.length);
      } catch {
        return "";
      }
    }
    case "matter": {
      const m = parseMatterState(card.text);
      return [m.date, m.time].filter(Boolean).join(" ");
    }
    case "application":
      return card.text.trim();
    default: {
      const line = card.text
        .split("\n")
        .map((l) => l.trim())
        .find(Boolean);
      return line ? (line.length > 48 ? `${line.slice(0, 48)}…` : line) : "";
    }
  }
}

export function sortTreeChildren(
  children: FileTreeNode[],
  sort: FileTreeSort,
): FileTreeNode[] {
  if (sort === "folders-first") {
    const canvases = children.filter((c) => c.nodeType === "canvas");
    const items = children.filter((c) => c.nodeType !== "canvas");
    return [...canvases, ...items];
  }
  const copy = [...children];
  copy.sort((a, b) => {
    const aFolder = a.nodeType === "canvas" ? 0 : 1;
    const bFolder = b.nodeType === "canvas" ? 0 : 1;
    if (aFolder !== bFolder) return aFolder - bFolder;
    if (sort === "name") {
      return a.name.localeCompare(b.name, undefined, { numeric: true });
    }
    if (sort === "type") {
      const byType = a.typeLabel.localeCompare(b.typeLabel);
      return byType !== 0
        ? byType
        : a.name.localeCompare(b.name, undefined, { numeric: true });
    }
    const at = a.createdAt ?? 0;
    const bt = b.createdAt ?? 0;
    if (at !== bt) return bt - at;
    return a.name.localeCompare(b.name, undefined, { numeric: true });
  });
  return copy;
}

export function buildFileTree(
  root: Board,
  sort: FileTreeSort = "folders-first",
): FileTreeCanvasNode {
  const buildBoardNode = (
    board: Board,
    canvasPath: string[],
    parentPath: string[],
    name: string,
    parentCrumb: BreadcrumbItem[],
    card?: Card,
  ): FileTreeCanvasNode => {
    const key = canvasKeyForPath(canvasPath);
    const breadcrumb: BreadcrumbItem[] = [
      ...parentCrumb,
      { key, name, nodeType: "canvas", canvasPath },
    ];
    const children: FileTreeNode[] = board.cards.map((child) => {
      const childKey = cardNodeKey(canvasPath, child.id);
      if (
        child.kind === "canvas" &&
        child.canvas &&
        !child.locked &&
        !child.masked
      ) {
        return buildBoardNode(
          child.canvas,
          [...canvasPath, child.id],
          canvasPath,
          child.title.trim() || tr("子画布"),
          breadcrumb,
          child,
        );
      }
      const category = cardCategory(child);
      const label = cardName(child, category);
      return {
        key: childKey,
        nodeType: "card",
        cardId: child.id,
        card: child,
        depth: canvasPath.length + 1,
        parentPath: canvasPath,
        name: label,
        category,
        typeLabel: cardTypeLabel(child, category),
        summary: cardSummary(child, category),
        createdAt: child.createdAt,
        updatedAt: child.updatedAt,
        breadcrumb: [
          ...breadcrumb,
          { key: childKey, name: label, nodeType: "card" },
        ],
        totalCount: 1,
        childCanvasCount: 0,
        childItemCount: 0,
        children: [],
      };
    });

    const sorted = sortTreeChildren(children, sort);
    const childCanvasCount = sorted.filter(
      (c) => c.nodeType === "canvas",
    ).length;
    const childItemCount = sorted.length - childCanvasCount;
    const totalCount = sorted.reduce(
      (sum, c) =>
        sum + (c.nodeType === "canvas" ? 1 + c.totalCount : c.totalCount),
      0,
    );

    return {
      key,
      nodeType: "canvas",
      canvasPath,
      parentPath,
      cardId: card?.id,
      board,
      card,
      isRoot: canvasPath.length === 0,
      depth: canvasPath.length,
      name,
      category: "canvas",
      typeLabel: canvasPath.length === 0 ? tr("根画布") : tr("子画布"),
      summary: tr("{0} 个子画布 · {1} 个组件", childCanvasCount, childItemCount),
      createdAt: card?.createdAt,
      updatedAt: card?.updatedAt,
      breadcrumb,
      children: sorted,
      totalCount,
      childCanvasCount,
      childItemCount,
    };
  };

  return buildBoardNode(root, [], [], tr("根画布"), []);
}

function nodeMatchesQuery(node: FileTreeNode, q: string): boolean {
  if (node.name.toLowerCase().includes(q)) return true;
  if (node.typeLabel.toLowerCase().includes(q)) return true;
  const card = node.card;
  if (!card) return false;
  if (card.pin?.toLowerCase().includes(q)) return true;
  if (card.locked || card.masked) return false;
  if (card.remark?.toLowerCase().includes(q)) return true;
  if (card.kind === "todo" && card.tasks?.some((t) => t.text.toLowerCase().includes(q)))
    return true;
  if (card.meeting?.topic?.toLowerCase().includes(q)) return true;
  if (card.meeting?.attendees?.some((a) => a.toLowerCase().includes(q)))
    return true;
  if (card.text && card.text.toLowerCase().includes(q)) return true;
  return false;
}

export function filterFileTree(
  rootNode: FileTreeCanvasNode,
  rawQuery: string,
): FileTreeFilterResult {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return {
      tree: rootNode,
      autoExpandKeys: new Set(),
      matchCount: rootNode.totalCount,
    };
  }
  const autoExpandKeys = new Set<string>(["root"]);
  let matchCount = 0;

  const filterNode = (node: FileTreeNode): FileTreeNode | null => {
    if (node.nodeType === "card") {
      if (nodeMatchesQuery(node, q)) {
        matchCount++;
        return node;
      }
      return null;
    }
    const selfMatches = !node.isRoot && nodeMatchesQuery(node, q);
    const matchedChildren: FileTreeNode[] = [];
    for (const child of node.children) {
      const filtered = filterNode(child);
      if (filtered) matchedChildren.push(filtered);
    }
    if (selfMatches) {
      matchCount++;
      if (matchedChildren.length > 0) autoExpandKeys.add(node.key);
      return {
        ...node,
        children: matchedChildren.length > 0 ? matchedChildren : node.children,
      };
    }
    if (matchedChildren.length > 0) {
      autoExpandKeys.add(node.key);
      return {
        ...node,
        children: matchedChildren,
      };
    }
    if (node.isRoot) {
      return { ...node, children: [] };
    }
    return null;
  };

  const tree = (filterNode(rootNode) as FileTreeCanvasNode) || {
    ...rootNode,
    children: [],
  };
  return { tree, autoExpandKeys, matchCount };
}

export function findTreeNode(
  node: FileTreeNode,
  key: string,
): FileTreeNode | undefined {
  if (node.key === key) return node;
  if (node.nodeType === "canvas") {
    for (const child of node.children) {
      const found = findTreeNode(child, key);
      if (found) return found;
    }
  }
  return undefined;
}

export function collectCanvasKeys(node: FileTreeNode): string[] {
  if (node.nodeType !== "canvas") return [];
  const keys = [node.key];
  for (const child of node.children) {
    keys.push(...collectCanvasKeys(child));
  }
  return keys;
}

export function flattenVisibleTree(
  rootNode: FileTreeCanvasNode,
  expandedKeys: Set<string>,
): FileTreeNode[] {
  const result: FileTreeNode[] = [];
  const visit = (node: FileTreeNode) => {
    result.push(node);
    if (node.nodeType === "canvas" && expandedKeys.has(node.key)) {
      for (const child of node.children) visit(child);
    }
  };
  visit(rootNode);
  return result;
}
