/** Resolve a tracker posting link for navigation only, never for server fetch. */
export function postingLinkHref(cell) {
  const value = cell.trim();
  const target = /^\[[^\r\n\]]+\]\(([^\s]+)\)$/.exec(value)?.[1] ?? value;
  if (!/^https:\/\/[^/?#]/i.test(target) || /[\s\\<>]/.test(target)) return "";
  try {
    const url = new URL(target);
    return url.username || url.password ? "" : url.href;
  } catch {
    return "";
  }
}
