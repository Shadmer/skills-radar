import type { SkillItem } from '../../../shared/contracts/index.js';

// Only names from metadata are matched. Actual paths always come from the scan.
export function matchesName(item: SkillItem, name: string) {
  // Bundled helpers are available for direct use, never as installed dependencies.
  if (item.bundledFor) return false;
  const owner = item.pluginName?.split('@')[0];
  return item.name.toLowerCase() === name
    || Boolean(owner && (owner + ':' + item.name).toLowerCase() === name);
}

export function resolveName(skills: SkillItem[], name: string) {
  const key = name.toLowerCase();
  const matches = skills.filter(item => matchesName(item, key));
  const local = matches.filter(item => item.origin === 'global');
  return local.length ? local : matches;
}

// Index the entire library, including scenarios hidden by the current category, tags or query.
export function scenariosBySkill(skills: SkillItem[]) {
  const index = new Map<string, SkillItem[]>();
  for (const scenario of skills) {
    if (scenario.origin !== 'global' || !scenario.isScenario || scenario.isRadar) continue;
    for (const name of new Set(scenario.skillRefs?.map(ref => ref.toLowerCase()))) {
      const entries = index.get(name) ?? [];
      entries.push(scenario);
      index.set(name, entries);
    }
  }
  return index;
}

export function scenariosUsing(skills: SkillItem[], skill: SkillItem) {
  if (skill.bundledFor) return [];
  const index = scenariosBySkill(skills);
  if (skill.origin === 'global') return index.get(skill.name.toLowerCase())?.filter(item => item.id !== skill.id) ?? [];
  // An unqualified reference resolves to a personal skill before a built-in or plugin copy.
  const result = new Set<SkillItem>();
  for (const [name, scenarios] of index) {
    if (matchesName(skill, name) && resolveName(skills, name).some(match => match.id === skill.id)) {
      for (const scenario of scenarios) result.add(scenario);
    }
  }
  return [...result];
}
