const ruleTitles = new Map([
  ['AGENTS.MD', 'Правила агента'],
  ['CLAUDE.MD', 'Правила Claude Code'],
]);

export function guideTitle(name: string) {
  return ruleTitles.get(name.toUpperCase()) ?? name;
}
