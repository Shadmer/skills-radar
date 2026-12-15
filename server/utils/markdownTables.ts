const codeCell = /`([^`]+)`(?!`)/;

export function parseMarkdownTables(markdown: string): string[][] {
  const lines = markdown.split(/\r?\n/);
  const rows: string[][] = [];
  let columns = 0;
  let previous: string[] = [];
  for (const line of lines) {
    if (!line.trim().startsWith('|')) {
      columns = 0;
      previous = [];
      continue;
    }
    const cells = line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
    if (cells.every(cell => /^:?-{3,}:?$/.test(cell))) {
      columns = previous.length === cells.length ? cells.length : 0;
    } else if (columns && cells.length === columns) {
      rows.push(cells);
    }
    previous = cells;
  }
  return rows;
}

export function parseKitSkillTable(markdown: string) {
  return parseMarkdownTables(markdown).flatMap(([skill, link, summary]) => {
    const name = skill.match(codeCell)?.[1];
    const url = link?.match(/\]\((https?:\/\/[^\s)]+)\)/)?.[1];
    return name && url ? [{ name, url, summary: summary ?? '' }] : [];
  });
}
