import { useEffect, useState } from "react";
import { User } from "../../shared/icons";
import type { OfficialUser } from "./officialAuth";

/** Resolve an absolute or server-relative URL against a server origin. */
export function resolveOriginUrl(
  origin: string,
  path?: string | null,
): string | null {
  if (!path) return null;
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  const base = origin.replace(/\/+$/, "");
  return base ? `${base}${path.startsWith("/") ? "" : "/"}${path}` : path;
}

/** Extract compact avatar initials (two letters for multi-word names, one codepoint otherwise). */
export function userInitials(name?: string | null): string {
  const trimmed = (name || "").trim();
  if (!trimmed) return "";
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (
      (Array.from(parts[0])[0] ?? "") + (Array.from(parts[1])[0] ?? "")
    ).toUpperCase();
  }
  return (Array.from(parts[0])[0] ?? "").toUpperCase();
}

export function UserAvatar({
  origin,
  user,
  className,
  iconSize = 16,
}: {
  origin: string;
  user: Pick<OfficialUser, "name" | "avatar_url">;
  className?: string;
  iconSize?: number;
}) {
  const src = resolveOriginUrl(origin, user.avatar_url);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [src]);

  if (src && !broken) {
    return (
      <img
        className={["user-avatar-img", className].filter(Boolean).join(" ")}
        src={src}
        alt=""
        onError={() => setBroken(true)}
      />
    );
  }

  const initials = userInitials(user.name);
  if (initials) {
    return (
      <span
        className={["user-avatar-fallback", "user-avatar-initials", className]
          .filter(Boolean)
          .join(" ")}
        aria-hidden="true"
      >
        {initials}
      </span>
    );
  }

  return (
    <span
      className={["user-avatar-fallback", className].filter(Boolean).join(" ")}
      aria-hidden="true"
    >
      <User size={iconSize} />
    </span>
  );
}
