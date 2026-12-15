// Resolve only Markdown children of the open file. The API still checks every requested file.
export function isChildMarkdown(href: string) {
  return /^(?:\.\/)?(?:[\w-]+\/)*[\w-]+\.md$/i.test(href);
}

export function childMarkdown(path: string, href: string): string | null {
  const relative = href.replace(/^\.\//, '');
  if (!isChildMarkdown(href)) return null;
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (cut < 0) return null;
  const name = path.slice(cut + 1);
  const windows = /^[a-z]:[\\/]/i.test(path);
  if (windows ? name.toLowerCase() === relative.toLowerCase() : name === relative) return null;
  return path.slice(0, cut + 1) + relative.replaceAll('/', path[cut]);
}

// Only separate a complete leading block. Parsing the attributes stays on the server.
export function splitFrontmatter(text: string) {
  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.startsWith('---')) return { yaml: null, body: clean };
  const match = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(clean);
  if (!match || match.index !== 0) return { yaml: null, body: clean };
  return { yaml: match[1], body: clean.slice(match[0].length) };
}
