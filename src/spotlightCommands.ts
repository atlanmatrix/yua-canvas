import type { FileTreeCategory } from "./fileTreeData";
import { t as tr } from "./i18n";
import {
  fuzzyMatchLine,
  type MatchRange,
  type SpotlightItem,
} from "./spotlightSearch";
import { languageForFile } from "./textFormats";

export type SpotlightCommandMode = "tool" | "filter";

export type SpotlightCommandIconKind =
  | "calendar"
  | "calc"
  | "conversion"
  | "weather"
  | FileTreeCategory
  | "vscode"
  | "iterm2";

export type SpotlightCommandDef = {
  name: string;
  aliases: string[];
  mode: SpotlightCommandMode;
  icon: SpotlightCommandIconKind;
  label: string;
  paramsHint: string;
  argPlaceholder: string;
  description: string;
  examples: string[];
  matchesItem?: (item: SpotlightItem) => boolean;
};

export type SpotlightCommandMatch = {
  command: SpotlightCommandDef;
  score: number;
  nameMatches: MatchRange[];
  labelMatches: MatchRange[];
};

export type ParsedSlashInput =
  | { phase: "command-picker"; leadingSpace: string; rawToken: string }
  | {
      phase: "command-active";
      leadingSpace: string;
      rawToken: string;
      command: SpotlightCommandDef;
      arg: string;
      rawArg: string;
    }
  | {
      phase: "command-unknown";
      leadingSpace: string;
      rawToken: string;
      arg: string;
    };

export type InlineCompletion = {
  text: string;
  mode: "suffix" | "hint" | "arg";
  spaced: boolean;
};

const FILE_CATEGORIES = new Set<FileTreeCategory>([
  "file",
  "pdf",
  "docx",
  "xlsx",
  "pptx",
]);

export const SPOTLIGHT_COMMANDS: readonly SpotlightCommandDef[] = [
  // Tools
  {
    name: "calendar",
    aliases: ["cal", "sch", "schedule"],
    mode: "tool",
    icon: "calendar",
    label: "日程",
    paramsHint: "[today | YYYY-MM | 出差 | 请假 | 调休 | 加班 | 报销 | 关键词]",
    argPlaceholder: "today | 2026-12 出差 | 报销",
    description: "查看日程，或按月份统计出差、请假、调休、加班天数与报销状态金额。",
    examples: ["/calendar today", "/cal 出差", "/cal 报销", "/cal this week"],
  },
  {
    name: "calc",
    aliases: ["c", "calculator", "math"],
    mode: "tool",
    icon: "calc",
    label: "计算器",
    paramsHint: "<数学表达式，如 (12 + 8) * 3 | sqrt(16)>",
    argPlaceholder: "(12 + 8) * 3",
    description: "使用计算器直接计算数学表达式，也支持单位与汇率换算。",
    examples: ["/calc (12 + 8) * 3", "/c sqrt(144) + 8", "/calc pi * 2"],
  },
  {
    name: "convert",
    aliases: ["conv", "fx", "rate", "unit", "currency"],
    mode: "tool",
    icon: "conversion",
    label: "单位换算",
    paramsHint: "<数值 源单位 to 目标单位，如 100 CNY to USD | 10 km to m>",
    argPlaceholder: "100 CNY to USD",
    description: "进行汇率、距离和温度单位转换。",
    examples: ["/fx 100 CNY to USD", "/conv 10 km to m", "/conv 30 C to F"],
  },
  {
    name: "weather",
    aliases: ["w", "wea", "wt"],
    mode: "tool",
    icon: "weather",
    label: "天气",
    paramsHint: "<城市名 / 拼音 / 缩写，如 北京 | Tokyo | nyc>",
    argPlaceholder: "北京 / Tokyo / nyc",
    description: "查询指定城市的实时天气与未来预报。",
    examples: ["/weather 北京", "/w Tokyo", "/w nyc"],
  },
  // Scoped Component Search
  {
    name: "file",
    aliases: ["f", "txt", "md", "note", "notes"],
    mode: "filter",
    icon: "file",
    label: "文件",
    paramsHint: "[关键词] · 仅检索文件与文档组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索文本、Markdown、PDF 及 Office 等文件组件。",
    examples: ["/file", "/f 计划", "/md 方案"],
    matchesItem: (item) => FILE_CATEGORIES.has(item.category),
  },
  {
    name: "todo",
    aliases: ["td", "task", "tasks"],
    mode: "filter",
    icon: "todo",
    label: "任务",
    paramsHint: "[关键词] · 仅检索任务待办组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索待办清单组件及其任务项内容。",
    examples: ["/todo", "/td 发布", "/task 清单"],
    matchesItem: (item) => item.category === "todo",
  },
  {
    name: "meeting",
    aliases: ["mt", "meet", "minutes"],
    mode: "filter",
    icon: "meeting",
    label: "会议纪要",
    paramsHint: "[关键词] · 仅检索会议纪要组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索会议纪要组件的主题、参会人与正文内容。",
    examples: ["/meeting", "/mt 周会", "/minutes 里程碑"],
    matchesItem: (item) => item.category === "meeting",
  },
  {
    name: "matter",
    aliases: ["mat", "event"],
    mode: "filter",
    icon: "matter",
    label: "事项",
    paramsHint: "[关键词] · 仅检索事项卡片组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索画布上的事项卡片组件。",
    examples: ["/matter", "/mat 评审"],
    matchesItem: (item) => item.category === "matter",
  },
  {
    name: "canvas",
    aliases: ["cv", "sub", "board"],
    mode: "filter",
    icon: "canvas",
    label: "子画布",
    paramsHint: "[关键词] · 仅检索子画布",
    argPlaceholder: "关键词（可选）",
    description: "仅检索工作区中的子画布组件。",
    examples: ["/canvas", "/cv 工作区"],
    matchesItem: (item) => item.category === "canvas",
  },
  {
    name: "image",
    aliases: ["img", "pic", "photo"],
    mode: "filter",
    icon: "image",
    label: "图片",
    paramsHint: "[关键词] · 仅检索图片组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索画布中的图片组件。",
    examples: ["/image", "/img 截图"],
    matchesItem: (item) => item.category === "image",
  },
  {
    name: "gallery",
    aliases: ["gal"],
    mode: "filter",
    icon: "gallery",
    label: "图集",
    paramsHint: "[关键词] · 仅检索图集组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索图集组件及其中图片名称。",
    examples: ["/gallery", "/gal 参考"],
    matchesItem: (item) => item.category === "gallery",
  },
  {
    name: "mindmap",
    aliases: ["mm", "mind"],
    mode: "filter",
    icon: "mindmap",
    label: "思维导图",
    paramsHint: "[关键词] · 仅检索思维导图组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索思维导图组件及其节点文字。",
    examples: ["/mindmap", "/mm 脑图"],
    matchesItem: (item) => item.category === "mindmap",
  },
  {
    name: "flowchart",
    aliases: ["fc", "flow"],
    mode: "filter",
    icon: "flowchart",
    label: "流程图",
    paramsHint: "[关键词] · 仅检索流程图组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索流程图组件及其节点与连线标签。",
    examples: ["/flowchart", "/fc 发布"],
    matchesItem: (item) => item.category === "flowchart",
  },
  {
    name: "mermaid",
    aliases: ["mmd", "diagram"],
    mode: "filter",
    icon: "mermaid",
    label: "Mermaid",
    paramsHint: "[关键词] · 仅检索 Mermaid 图表",
    argPlaceholder: "关键词（可选）",
    description: "仅检索 Mermaid 图表组件及 .mmd/.mermaid 文件。",
    examples: ["/mermaid", "/mmd 时序"],
    matchesItem: (item) =>
      item.category === "mermaid" ||
      (item.category === "file" &&
        languageForFile(item.card.title) === "mermaid"),
  },
  {
    name: "app",
    aliases: ["apps"],
    mode: "filter",
    icon: "application",
    label: "本地应用",
    paramsHint: "[关键词] · 仅检索 VS Code 与命令执行组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索本地应用关联组件（VS Code / 命令执行）。",
    examples: ["/app", "/apps 部署"],
    matchesItem: (item) => item.category === "application",
  },
  {
    name: "vscode",
    aliases: ["vsc", "code"],
    mode: "filter",
    icon: "vscode",
    label: "VS Code",
    paramsHint: "[关键词] · 仅检索 VS Code 项目组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索 VS Code 本地项目入口组件。",
    examples: ["/vscode", "/vsc project"],
    matchesItem: (item) => item.card.kind === "vscode",
  },
  {
    name: "iterm",
    aliases: ["iterm2", "cmd", "sh", "term"],
    mode: "filter",
    icon: "iterm2",
    label: "命令执行",
    paramsHint: "[关键词] · 仅检索命令执行组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索终端命令执行组件。",
    examples: ["/iterm", "/cmd deploy"],
    matchesItem: (item) => item.card.kind === "iterm2",
  },
  {
    name: "pdf",
    aliases: [],
    mode: "filter",
    icon: "pdf",
    label: "PDF 文档",
    paramsHint: "[关键词] · 仅检索 PDF 文档",
    argPlaceholder: "关键词（可选）",
    description: "仅检索 PDF 文档组件。",
    examples: ["/pdf", "/pdf 报告"],
    matchesItem: (item) => item.category === "pdf",
  },
  {
    name: "docx",
    aliases: ["doc", "word"],
    mode: "filter",
    icon: "docx",
    label: "Word 文档",
    paramsHint: "[关键词] · 仅检索 Word 文档",
    argPlaceholder: "关键词（可选）",
    description: "仅检索 Word 文档组件。",
    examples: ["/docx", "/word 合同"],
    matchesItem: (item) => item.category === "docx",
  },
  {
    name: "xlsx",
    aliases: ["xls", "excel", "sheet"],
    mode: "filter",
    icon: "xlsx",
    label: "Excel 表格",
    paramsHint: "[关键词] · 仅检索 Excel 表格",
    argPlaceholder: "关键词（可选）",
    description: "仅检索 Excel 表格组件。",
    examples: ["/xlsx", "/excel 名单"],
    matchesItem: (item) => item.category === "xlsx",
  },
  {
    name: "pptx",
    aliases: ["ppt", "slides"],
    mode: "filter",
    icon: "pptx",
    label: "PPT 演示文稿",
    paramsHint: "[关键词] · 仅检索 PPT 演示文稿",
    argPlaceholder: "关键词（可选）",
    description: "仅检索 PPT 演示文稿组件。",
    examples: ["/pptx", "/ppt 汇报"],
    matchesItem: (item) => item.category === "pptx",
  },
  {
    name: "miniature",
    aliases: ["mini", "3d"],
    mode: "filter",
    icon: "miniature",
    label: "Miniature",
    paramsHint: "[关键词] · 仅检索 Miniature 组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索 Miniature 3D 微缩场景组件。",
    examples: ["/miniature", "/mini"],
    matchesItem: (item) => item.category === "miniature",
  },
  {
    name: "agent",
    aliases: ["ai", "bot", "ag"],
    mode: "filter",
    icon: "agent",
    label: "Agent",
    paramsHint: "[关键词] · 仅检索 Agent 组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索 Agent 智能体组件。",
    examples: ["/agent", "/ai 助手"],
    matchesItem: (item) => item.category === "agent",
  },
  {
    name: "tool",
    aliases: ["tl", "tools"],
    mode: "filter",
    icon: "tool",
    label: "工具组件",
    paramsHint: "[关键词] · 仅检索画布上的计算器 / 天气卡片",
    argPlaceholder: "关键词（可选）",
    description: "仅检索画布中已添加的工具类组件卡片。",
    examples: ["/tool", "/tl 北京"],
    matchesItem: (item) => item.category === "tool",
  },
  {
    name: "relax",
    aliases: ["game", "rx"],
    mode: "filter",
    icon: "relax",
    label: "休闲游戏",
    paramsHint: "[关键词] · 仅检索休闲游戏组件",
    argPlaceholder: "关键词（可选）",
    description: "仅检索扫雷、贪吃蛇、2048 等休闲游戏组件。",
    examples: ["/relax", "/game"],
    matchesItem: (item) => item.category === "relax",
  },
];

function resolveSlashCommand(rawToken: string): SpotlightCommandDef | null {
  const token = rawToken.toLowerCase();
  if (!token) return null;

  for (const cmd of SPOTLIGHT_COMMANDS) {
    if (cmd.name === token) return cmd;
  }
  for (const cmd of SPOTLIGHT_COMMANDS) {
    if (cmd.aliases.includes(token)) return cmd;
  }
  if (token.length >= 2) {
    const prefixHits = SPOTLIGHT_COMMANDS.filter((cmd) =>
      cmd.name.startsWith(token),
    );
    if (prefixHits.length === 1) return prefixHits[0];
  }
  return null;
}

export function parseSlashInput(query: string): ParsedSlashInput | null {
  const match = query.match(/^(\s*)\/(.*)$/);
  if (!match) return null;
  const leadingSpace = match[1];
  const rest = match[2];

  const wsMatch = rest.match(/^(\S+)(\s+[\s\S]*)?$/);
  if (!wsMatch) {
    // Empty token right after `/`
    return { phase: "command-picker", leadingSpace, rawToken: "" };
  }

  const rawToken = wsMatch[1];
  // Treat filesystem-style paths like `/Users/alice/project` as regular searches
  if (rawToken.includes("/")) return null;

  if (wsMatch[2] === undefined) {
    return { phase: "command-picker", leadingSpace, rawToken };
  }

  const rawArg = wsMatch[2].slice(1);
  const arg = rawArg.trim();
  const command = resolveSlashCommand(rawToken);
  if (command) {
    return {
      phase: "command-active",
      leadingSpace,
      rawToken,
      command,
      arg,
      rawArg,
    };
  }
  return {
    phase: "command-unknown",
    leadingSpace,
    rawToken,
    arg,
  };
}

export function matchSlashCommands(rawToken: string): SpotlightCommandMatch[] {
  const token = rawToken.trim().toLowerCase();
  if (!token) {
    return SPOTLIGHT_COMMANDS.map((command) => ({
      command,
      score: 0,
      nameMatches: [],
      labelMatches: [],
    }));
  }

  const matches: { match: SpotlightCommandMatch; index: number }[] = [];

  for (let index = 0; index < SPOTLIGHT_COMMANDS.length; index++) {
    const command = SPOTLIGHT_COMMANDS[index];
    let bestScore = -1;
    let nameMatches: MatchRange[] = [];
    let labelMatches: MatchRange[] = [];

    const consider = (
      score: number,
      nextName: MatchRange[],
      nextLabel: MatchRange[],
    ) => {
      if (score > bestScore) {
        bestScore = score;
        nameMatches = nextName;
        labelMatches = nextLabel;
      }
    };

    if (command.name === token) {
      consider(1000, [[0, command.name.length]], []);
    } else if (command.aliases.includes(token)) {
      const nameRanges: MatchRange[] = command.name.startsWith(token)
        ? [[0, token.length]]
        : (fuzzyMatchLine(command.name, token, false)?.ranges ?? []);
      consider(900, nameRanges, []);
    }

    if (command.name.startsWith(token) && command.name !== token) {
      consider(700 - (command.name.length - token.length), [[0, token.length]], []);
    }

    for (const alias of command.aliases) {
      if (alias.startsWith(token) && alias !== token) {
        const nameRanges: MatchRange[] = command.name.startsWith(token)
          ? [[0, token.length]]
          : (fuzzyMatchLine(command.name, token, false)?.ranges ?? []);
        consider(600 - (alias.length - token.length), nameRanges, []);
      }
    }

    const nameFuzzy = fuzzyMatchLine(command.name, token, false);
    if (nameFuzzy) {
      consider(400 + nameFuzzy.score, nameFuzzy.ranges, []);
    }

    for (const alias of command.aliases) {
      const aliasFuzzy = fuzzyMatchLine(alias, token, false);
      if (aliasFuzzy) {
        const nameRanges: MatchRange[] = command.name.startsWith(token)
          ? [[0, token.length]]
          : (fuzzyMatchLine(command.name, token, false)?.ranges ?? []);
        consider(300 + aliasFuzzy.score, nameRanges, []);
      }
    }

    const labelText = tr(command.label);
    const labelFuzzy = fuzzyMatchLine(labelText, token, false);
    if (labelFuzzy) {
      consider(150 + labelFuzzy.score, [], labelFuzzy.ranges);
    }

    if (bestScore >= 0) {
      matches.push({
        match: { command, score: bestScore, nameMatches, labelMatches },
        index,
      });
    }
  }

  matches.sort((a, b) => b.match.score - a.match.score || a.index - b.index);
  return matches.map((m) => m.match);
}

export function computeInlineCompletion(
  query: string,
  slashState: ParsedSlashInput | null,
  activeCommand: SpotlightCommandDef | null,
): InlineCompletion | null {
  if (slashState?.phase === "command-picker" && activeCommand) {
    const lowerToken = slashState.rawToken.toLowerCase();
    if (!lowerToken) {
      return { text: activeCommand.name, mode: "suffix", spaced: false };
    }
    if (activeCommand.name.startsWith(lowerToken)) {
      if (lowerToken.length < activeCommand.name.length) {
        return {
          text: activeCommand.name.slice(lowerToken.length),
          mode: "suffix",
          spaced: false,
        };
      }
      return {
        text: tr(activeCommand.argPlaceholder),
        mode: "arg",
        spaced: true,
      };
    }
    return {
      text: `→ /${activeCommand.name}`,
      mode: "hint",
      spaced: true,
    };
  }

  if (slashState?.phase === "command-active" && !slashState.arg) {
    return {
      text: tr(slashState.command.argPlaceholder),
      mode: "arg",
      spaced: !/\s$/.test(query),
    };
  }

  return null;
}
