type Field = string | null | undefined;

export function normalizeSearch(text: string): string {
  return text.toLowerCase().replace(/ё/g, 'е')
    .replace(/(?<![\p{L}\d])м[сц]п(?![\p{L}\d])/gu, 'mcp')
    .replace(/(?<![\p{L}\d])([23])д(?![\p{L}\d])/gu, '$1d')
    .replace(/[-_./\\\s]+/g, ' ').trim();
}

// Match common forms of a task and the technical terms used in source files.
function matchesWord(word: string, text: string) {
  if (/^(?:игр[аыеу]?|игрой|играх|геймдев|games?|gamedev)$/.test(word)) {
    return /(?:^|[^\p{L}\d])(?:игр(?:[аыеу]|ой|ах|ам|ами|ов\p{L}*)?|геймдев\p{L}*|games?|gamedev)(?![\p{L}\d])/u.test(text);
  }
  if (word === 'rust') return /(?:^|[^\p{L}\d])rust(?![\p{L}\d])/u.test(text);
  if (text.includes(word)) return true;
  if (word === 'годот') return text.includes('godot');
  if (word === 'юнити') return text.includes('unity');
  if (word === 'paragon') return text.includes('парагон');
  if (word === 'парагон') return text.includes('paragon');
  return false;
}

export function matches(query: string, ...fields: Field[]): boolean {
  const words = normalizeSearch(query);
  if (!words) return true;
  const haystack = normalizeSearch(fields.filter(Boolean).join(' '));
  return words.split(' ').every(word => matchesWord(word, haystack));
}

export function matchesMcp(query: string, ...fields: Field[]) {
  return matches(query, 'MCP серверы', ...fields);
}

export function searchRank(query: string, ...names: Field[]): number {
  const words = normalizeSearch(query);
  const keys = names.filter(Boolean).map(name => normalizeSearch(name!));
  if (keys.includes(words)) return 0;
  if (keys.some(key => key.startsWith(words))) return 1;
  return keys.some(key => matches(words, key)) ? 2 : 3;
}
