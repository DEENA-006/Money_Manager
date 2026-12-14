/**
 * Derives a clean display name and two-letter initials from an optional
 * user display name and email address without pulling dashboard aggregation code.
 */
export function deriveDisplayNameAndInitials(
  displayName?: string | null,
  email?: string | null
): { name: string | null; initials: string } {
  const cleanName = displayName?.trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    const initials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : cleanName.slice(0, 2).toUpperCase();
    return { name: cleanName, initials };
  }

  const local = email?.split("@")[0]?.trim();
  if (local) {
    const words = local
      .replace(/[._-]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
    const formatted = words.join(" ");
    const initials =
      words.length >= 2
        ? `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
        : formatted.slice(0, 2).toUpperCase();
    return { name: formatted || null, initials: initials || "U" };
  }

  return { name: null, initials: "U" };
}
