/** URL safety: only allow `http(s)`, `tel`, `mailto`, relative `/`. No `javascript:`, `data:`, `vbscript:`, `file:`. */
export function isSafeUrl(url: string): boolean {
  const u = (url || "").trim();
  if (!u) return false;
  if (u.startsWith("/") && !u.startsWith("//")) return true;
  const lower = u.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:") || lower.startsWith("data:") || lower.startsWith("file:")) return false;
  try {
    const parsed = new URL(u);
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "tel:" || parsed.protocol === "mailto:";
  } catch { return false; }
}

export function safeRedirect(url: string | null | undefined, fallback = "/dashboard"): string {
  if (!url) return fallback;
  // prevent open redirect: only same-origin relative `/path`
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  return fallback;
}

export function sanitizeText(text: string): string { return text.replace(/<[^>]*>/g, "").trim(); }
