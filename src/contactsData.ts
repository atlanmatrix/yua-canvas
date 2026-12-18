export type ContactEntry = {
  id: string;
  organization?: string;
  name: string;
  englishName?: string;
  title?: string;
  email?: string;
  remark?: string;
  updatedAt?: number;
};

const CONTACT_ALLOWED_KEYS = new Set([
  "id",
  "organization",
  "name",
  "englishName",
  "title",
  "email",
  "remark",
  "updatedAt",
]);

function trimOptional(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

export function validContacts(raw: unknown): boolean {
  if (!Array.isArray(raw) || raw.length > 2000) return false;
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return false;
    }
    const c = entry as Record<string, unknown>;
    if (Object.keys(c).some((k) => !CONTACT_ALLOWED_KEYS.has(k))) return false;
    if (
      typeof c.id !== "string" ||
      !c.id ||
      c.id.length > 120 ||
      seen.has(c.id)
    ) {
      return false;
    }
    seen.add(c.id);
    if (typeof c.name !== "string" || !c.name.trim() || c.name.length > 200) {
      return false;
    }
    for (const field of ["organization", "englishName", "title", "email"] as const) {
      if (
        c[field] !== undefined &&
        (typeof c[field] !== "string" || (c[field] as string).length > 200)
      ) {
        return false;
      }
    }
    if (
      c.remark !== undefined &&
      (typeof c.remark !== "string" || c.remark.length > 2000)
    ) {
      return false;
    }
    if (
      c.updatedAt !== undefined &&
      (typeof c.updatedAt !== "number" ||
        !Number.isFinite(c.updatedAt) ||
        c.updatedAt < 0)
    ) {
      return false;
    }
  }
  return true;
}

export function normalizeContacts(raw: unknown): ContactEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ContactEntry[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const c = entry as Record<string, unknown>;
    const id = typeof c.id === "string" ? c.id.trim() : "";
    const name = typeof c.name === "string" ? c.name.trim() : "";
    if (!id || id.length > 120 || !name || seen.has(id)) continue;
    seen.add(id);
    const organization = trimOptional(c.organization);
    const englishName = trimOptional(c.englishName);
    const title = trimOptional(c.title);
    const email = trimOptional(c.email);
    const remark = trimOptional(c.remark);
    const updatedAt =
      typeof c.updatedAt === "number" &&
      Number.isFinite(c.updatedAt) &&
      c.updatedAt >= 0
        ? c.updatedAt
        : undefined;
    out.push({
      id,
      name: name.slice(0, 200),
      ...(organization ? { organization: organization.slice(0, 200) } : {}),
      ...(englishName ? { englishName: englishName.slice(0, 200) } : {}),
      ...(title ? { title: title.slice(0, 200) } : {}),
      ...(email ? { email: email.slice(0, 200) } : {}),
      ...(remark ? { remark: remark.slice(0, 2000) } : {}),
      ...(updatedAt !== undefined ? { updatedAt } : {}),
    });
  }
  return out;
}

export function formatContactLabel(c: ContactEntry): string {
  const name = c.name.trim();
  const en = c.englishName?.trim();
  return en ? `${name} (${en})` : name;
}

export function matchContact(
  contacts: readonly ContactEntry[],
  input: string,
): ContactEntry | undefined {
  const key = input.trim().toLowerCase();
  if (!key) return undefined;
  return contacts.find((c) => {
    if (c.name.trim().toLowerCase() === key) return true;
    if (c.englishName && c.englishName.trim().toLowerCase() === key) return true;
    if (c.email && c.email.trim().toLowerCase() === key) return true;
    if (formatContactLabel(c).toLowerCase() === key) return true;
    return false;
  });
}

export function createContactFromManualInput(
  input: string,
  makeId: () => string = () =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `ct-${crypto.randomUUID().slice(0, 8)}`
      : `ct-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
): ContactEntry {
  let rest = input.trim();
  let email: string | undefined;
  const emailMatch = /<([^>\s]+@[^>\s]+)>\s*$/.exec(rest);
  if (emailMatch) {
    email = emailMatch[1].trim();
    rest = rest.slice(0, emailMatch.index).trim();
  } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rest)) {
    email = rest;
  }

  let englishName: string | undefined;
  const parenMatch = /^(.+?)\s*[（(]([^()（）]+)[）)]\s*$/.exec(rest);
  if (parenMatch) {
    rest = parenMatch[1].trim();
    const inner = parenMatch[2].trim();
    if (inner) englishName = inner;
  }

  const name = (rest || email || input.trim()).slice(0, 200);
  return {
    id: makeId(),
    name,
    ...(englishName ? { englishName: englishName.slice(0, 200) } : {}),
    ...(email ? { email: email.slice(0, 200) } : {}),
    updatedAt: Date.now(),
  };
}
