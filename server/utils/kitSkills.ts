import { maskTokenText } from '../security/redact.js';
import { parseKitSkillTable } from './markdownTables.js';

// Only an explicit declaration in SKILLS.md counts. Ignore examples and incidental inline code.
export function parseKitSkills(markdown: string) {
  const declared = new Set<string>();
  const lines: string[] = [];
  let fence = '';
  for (const line of markdown.split(/\r?\n/)) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = '';
      continue;
    }
    if (marker) {
      fence = marker;
      lines.push('');
      continue;
    }
    lines.push(line);
    const list = line.match(/^ {0,3}В общей библиотеке доступ(?:ен|ны):?\s+(.+?)(?:\.(?=\s|$)|$)/i)?.[1];
    if (!list) continue;
    const names = list.split(/,|(?<=\s)и(?=\s)/i).map(name => name.trim());
    if (!names.every(name => /^`[a-z0-9][\w.-]*`$/i.test(name))) continue;
    for (const name of names) {
      const id = name.slice(1, -1);
      if (maskTokenText(id) === id) declared.add(id);
    }
  }
  const links = parseKitSkillTable(lines.join('\n')).filter(link => maskTokenText(link.name) === link.name);
  return { links, declared };
}
