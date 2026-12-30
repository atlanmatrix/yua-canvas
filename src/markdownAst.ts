import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { remarkBareTaskListItems } from "./markdownTasks";

export type MdastNode = {
  type: string;
  children?: MdastNode[];
  value?: string;
  depth?: number;
  lang?: string | null;
  url?: string;
  alt?: string | null;
  title?: string | null;
  identifier?: string;
  ordered?: boolean | null;
  start?: number | null;
  checked?: boolean | null;
  align?: Array<"left" | "center" | "right" | null> | null;
};

const astProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkBareTaskListItems as any);

export function parseMarkdownAst(source: string): MdastNode {
  const normalized = source.replace(/\r\n?/g, "\n");
  const parsed = astProcessor.parse(normalized);
  return astProcessor.runSync(parsed) as unknown as MdastNode;
}
