const CITE_RE = /\[\s*sources?:\s*([a-z0-9][a-z0-9,\s-]*)\]/gi;

export function extractCitations(text: string): string[] {
  const ids = new Set<string>();
  for (const match of text.matchAll(CITE_RE)) {
    for (const id of match[1].split(",")) {
      const clean = id.trim().toLowerCase();
      if (clean) ids.add(clean);
    }
  }
  return [...ids];
}

export function stripCitations(text: string): string {
  return text
    .replace(CITE_RE, "")
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
