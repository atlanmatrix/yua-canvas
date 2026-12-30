// Explicit fences are authoritative. Unfenced prose requires structural evidence.
// Only common document, data, config, and programming languages are registered.
const definitions: Record<string, string[]> = {
  plaintext: ["txt", "text", "log"],
  markdown: ["md", "markdown", "mdown"],
  json: ["json", "jsonc", "ipynb", "geojson", "jsonl", "ndjson"],
  yaml: ["yaml", "yml"],
  xml: ["html", "htm", "xml", "svg", "xhtml", "vue", "svelte"],
  css: ["css", "scss", "less"],
  javascript: ["js", "mjs", "cjs", "javascript", "jsx"],
  typescript: ["ts", "tsx", "mts", "cts", "typescript"],
  python: ["py", "pyw", "pyi", "python"],
  bash: ["sh", "bash", "zsh", "shell", "fish"],
  sql: ["sql"],
  go: ["go", "golang"],
  rust: ["rs", "rust"],
  java: ["java"],
  c: ["c", "h"],
  cpp: ["cpp", "cc", "cxx", "hpp", "hxx"],
  ini: ["ini", "toml", "conf", "properties", "cfg", "env"],
  dockerfile: ["dockerfile", "docker"],
  diff: ["diff", "patch"],
  csv: ["csv", "tsv"],
  mermaid: ["mmd", "mermaid"],
};
const aliases = new Map(
  Object.entries(definitions).flatMap(
    ([language, names]) =>
      [[language, language], ...names.map((name) => [name, language])] as [
        string,
        string,
      ][],
  ),
);
export function normalizeLanguage(name: string) {
  const lower = name.toLowerCase();
  return aliases.get(lower) || lower;
}
export function languageForFile(name: string): string | undefined {
  const base = name.split(/[\\/]/).pop()?.toLowerCase() || "";
  const extension = base.includes(".") ? base.split(".").pop() || "" : "";
  const explicit = aliases.get(extension);
  if (explicit) return explicit;
  if (/^(dockerfile)(\.|$)/.test(base)) return "dockerfile";
  if (
    /^(\.env(?:\..+)?|\.gitignore|\.npmrc|\.editorconfig|\.gitconfig)$/.test(
      base,
    )
  )
    return "ini";
  return aliases.get(base);
}

export const TEXT_FILE_TYPES = Object.entries(definitions).flatMap(
  ([language, names]) =>
    names.map((extension) => ({ extension, language })),
);

export function splitFileName(name: string): {
  stem: string;
  suffix: string;
  extension: string;
} {
  const trimmed = name.trim();
  const start =
    Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1;
  const dot = trimmed.lastIndexOf(".");
  if (dot > start && dot < trimmed.length - 1) {
    const suffix = trimmed.slice(dot);
    return {
      stem: trimmed.slice(0, dot),
      suffix,
      extension: suffix.slice(1).toLowerCase(),
    };
  }
  return { stem: trimmed, suffix: "", extension: "" };
}

export function fileExtension(name: string) {
  return splitFileName(name).extension;
}

export function withFileExtension(name: string, extension: string) {
  const { stem } = splitFileName(name);
  return `${stem || "untitled"}${extension ? "." + extension : ""}`;
}
export type TextFormatDetection = {
  extension: string;
  language: string;
  content: string;
};
function result(extension: string, content: string): TextFormatDetection {
  return { extension, language: normalizeLanguage(extension), content };
}
export function detectTextFormat(
  text: string,
): TextFormatDetection | undefined {
  const code = text.trim();
  const fenced = code.match(
    /^(`{3,}|~{3,})([\w+#.-]+)[^\S\r\n]*\r?\n([\s\S]*?)\r?\n\1$/,
  );
  if (fenced) {
    const language = normalizeLanguage(fenced[2]);
    const extension = definitions[language]?.[0];
    if (extension) return result(extension, fenced[3]);
    return undefined;
  }
  if (/^[{[]/.test(code)) {
    try {
      const value = JSON.parse(code);
      if (value && typeof value === "object") return result("json", text);
    } catch {
      /* Other languages can start with a brace. */
    }
    if (/^\{\s*(?:\/\/[^\n]*\n\s*)?"[^"\n]+"\s*:/.test(code))
      return result("jsonc", text);
  }
  const lines = code.split(/\r?\n/);
  if (
    lines.length > 1 &&
    lines.every((line) => {
      try {
        return /^\s*\{/.test(line) && !!JSON.parse(line);
      } catch {
        return false;
      }
    })
  )
    return result("jsonl", text);
  if (/^#!.*\b(?:bash|sh|zsh|fish)\b/.test(code)) return result("sh", text);
  if (/^#!.*\bpython[\d.]*\b/.test(code)) return result("py", text);
  if (/^#!.*\bnode\b/.test(code)) return result("js", text);
  if (
    /^(?:\s*#.*\n)*(?:FROM\s+\S+|ARG\s+\w+=)/.test(code) &&
    /^(?:RUN|COPY|WORKDIR|CMD|ENTRYPOINT)\s/m.test(code)
  )
    return result("dockerfile", text);
  if (/^diff --git |^@@ [-+]\d/m.test(code)) return result("diff", text);
  if (
    /^\s*(?:async\s+)?def\s+\w+\s*\([^\n]*\)\s*(?:->[^\n]+)?\s*:|^\s*(?:from\s+[\w.]+\s+import\s|import\s+[\w.]+\s*$|if\s+__name__\s*==)/m.test(
      code,
    )
  )
    return result("py", text);
  if (
    /^\s*(?:export\s+)?(?:interface\s+\w+|type\s+\w+(?:<[^>]+>)?\s*=|enum\s+\w+\s*\{)|\b(?:const|let)\s+\w+\s*:\s*(?:string|number|boolean|\w+\[\])/m.test(
      code,
    )
  )
    return result("ts", text);
  if (
    /<(?:[A-Z][\w.]*|div|span|button|main)\b[^>]*[\s\S]*\b(?:className=|onClick=|useState\(|return\s*\()/m.test(
      code,
    )
  )
    return result("jsx", text);
  if (
    /^\s*(?:export\s+)?(?:(?:const|let|var)\s+[\w${[][^\n]*=|(?:async\s+)?function\s+\w+\s*\(|import\s+.+\s+from\s+["']|import\s+["'])|\([^)]*\)\s*=>|\bconsole\.(?:log|error)\(/m.test(
      code,
    )
  )
    return result("js", text);
  if (
    /^(?:[^{}\n]+\{\s*\n?)\s*(?:--?[\w-]+|[\w-]+)\s*:\s*[^{};]+[;}]/m.test(
      code,
    ) &&
    /}/.test(code)
  )
    return result(code.includes("$") ? "scss" : "css", text);
  if (
    /^\s*(?:<!doctype\s+html|<(?:html|head|body|div|section|main|p|button|ul|table)\b)/i.test(
      code,
    ) &&
    /<\/[\w:-]+\s*>/i.test(code)
  )
    return result("html", text);
  if (
    /^\s*(?:<\?xml\b|<svg\b)/.test(code) ||
    /^\s*<([\w:-]+)[^>]*>[\s\S]*<\/\1\s*>\s*$/.test(code)
  )
    return result("xml", text);
  if (
    /^\s*(?:SELECT\b[\s\S]*\bFROM\b|CREATE\s+(?:TABLE|INDEX|VIEW)\b|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b|ALTER\s+TABLE\b)/i.test(
      code,
    )
  )
    return result("sql", text);
  if (/^\s*package\s+\w+/m.test(code) && /\bfunc\s+\w+\s*\(/.test(code))
    return result("go", text);
  if (/^\s*(?:pub\s+)?(?:async\s+)?fn\s+\w+\s*\(|^\s*use\s+\w+::/m.test(code))
    return result("rs", text);
  if (
    /^\s*(?:public\s+)?(?:final\s+)?class\s+\w+|^\s*import\s+java\./m.test(
      code,
    ) &&
    /[{};]/.test(code)
  )
    return result("java", text);
  if (/^\s*#include\s*[<"]|\bint\s+main\s*\(/m.test(code))
    return result(/\bstd::|\bcout\s*<</.test(code) ? "cpp" : "c", text);
  if (
    /^\s*(?:curl|wget|git|npm|npx|pnpm|yarn|pip|pip3|python3?|node|docker|kubectl|sudo|ssh|chmod|mkdir|rm|cp|ls|cd)\s+(?:[-./~\w@][^\n]*)$/m.test(
      code,
    ) &&
    !/^[#>*] /m.test(code)
  )
    return result("sh", text);
  if (/^\s*(?:export\s+)?[A-Z_][A-Z_0-9]*=[^\n]*$/m.test(code))
    return result("env", text);
  if (/^\s*\[[\w.'"-]+\]\s*$/m.test(code) && /^[\w.-]+\s*=\s*.+/m.test(code))
    return result("toml", text);
  if (
    lines.filter((line) => /^\s*[\w.-]+:\s+(?!\/\/).+|^\s*-\s+\w+:/.test(line))
      .length >= 2 &&
    !/[{};]/.test(code)
  )
    return result("yaml", text);
  if (
    /^#{1,6}\s+\S|^\s*```|^>\s+\S|^\|.+\|\s*$|^\s*[-*+]\s+(?:\[[ xX]\]\s+)?\S|^\d+\.\s+\S/m.test(
      code,
    ) ||
    /\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^)]+\)/.test(code)
  )
    return result("md", text);
  if (
    lines.length >= 2 &&
    lines.every(
      (line) => line.split(",").length === lines[0].split(",").length,
    ) &&
    lines[0].split(",").length >= 3
  )
    return result("csv", text);
}
