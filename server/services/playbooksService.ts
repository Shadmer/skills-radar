import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { resolveCollectionMcps } from '../../shared/availability.js';
import type { ProjectBinding, ResolvedPlaybook, ScanSnapshot, ScanWarning } from '../../shared/contracts/index.js';
import { scanKitSources } from '../scanners/kitsScanner.js';
import { canScanLibraryFile, type LibraryConfig } from '../security/libraryPaths.js';
import { parseStructured } from '../security/redact.js';
import { fileInfo, pathKey, portablePath, readOptional, warn } from '../utils/fsSafe.js';
import { isRecord } from '../utils/values.js';
import { isPlaybook, parseBindings, parsePrompts } from './playbookValidation.js';

function parsePlaybooks(text: string) {
  const value = parseStructured(text, '.json');
  if (!isRecord(value) || !Array.isArray(value.playbooks)) throw new Error('Invalid playbook file.');
  return { records: value.playbooks, bindings: value.radarBindings };
}

export async function getPlaybooks(config: LibraryConfig, scan: ScanSnapshot) {
  const { playbooksFile, kitsDir } = config.paths;
  const warnings: ScanWarning[] = [];
  const personalKitsCandidate = config.activeLibraryId ? null : join(config.paths.globalAgentsDir, 'kits');
  const catalogInfo = canScanLibraryFile(config, playbooksFile)
    ? await fileInfo(playbooksFile).catch(() => null) : undefined;
  if (catalogInfo === null || (catalogInfo && (!catalogInfo.isFile() || catalogInfo.nlink !== 1))) {
    warn(warnings, 'playbooks', 'Файл сценариев недоступен или является ссылкой.', playbooksFile);
  }
  const [catalog, kitResults, personalKitsDir] = await Promise.all([
    catalogInfo?.isFile() && catalogInfo.nlink === 1
      ? readOptional(playbooksFile, 'playbooks', warnings, parsePlaybooks) : undefined,
    scanKitSources(config, scan.skills, scan.mcpServers, scan.plugins),
    personalKitsCandidate
      ? fileInfo(personalKitsCandidate)
        .then(async info => info?.isDirectory() && pathKey(await realpath(personalKitsCandidate)) === pathKey(personalKitsCandidate)
          ? personalKitsCandidate : null)
        .catch(() => null)
      : Promise.resolve(null),
  ]);
  const ambiguous = new Set<string>();
  if (catalog) {
    const seen = new Set<string>();
    for (const record of catalog.records) {
      if (!isRecord(record) || typeof record.id !== 'string') continue;
      if (!record.id.trim() || record.id !== record.id.trim() || seen.has(record.id)) ambiguous.add(record.id);
      seen.add(record.id);
    }
    if (ambiguous.size) warn(warnings, 'playbooks', 'Неоднозначные идентификаторы сценариев пропущены.', playbooksFile);
  }
  let bindings: ProjectBinding[] | undefined;
  if (!config.activeLibraryId) {
    try {
      bindings = parseBindings(catalog?.bindings);
    } catch {
      warn(warnings, 'playbooks', 'Не удалось прочитать привязки проектов.', playbooksFile);
    }
  }
  const data: ResolvedPlaybook[] = [];
  for (const record of catalog?.records ?? []) {
    if (!isPlaybook(record)) {
      warn(warnings, 'playbooks', 'An invalid playbook entry was skipped.', playbooksFile);
      continue;
    }
    if (ambiguous.has(record.id)) continue;
    const {
      id, title, category, mode, projectRule, summary, steps, promptTemplate, updatedBy, updatedAt, plugins, harnesses, tags,
    } = record;
    const trimmedRule = projectRule?.trim();
    const radarPrompts = record.radarPrompts && parsePrompts(record.radarPrompts);
    data.push({
      id, title, category, entryPath: portablePath(playbooksFile),
      ...(mode !== undefined ? { mode } : {}),
      ...(trimmedRule ? { projectRule: trimmedRule } : {}),
      summary, steps, promptTemplate, updatedBy, updatedAt, plugins, harnesses, tags,
      radarPrompts, radarKitId: typeof record.radarKitId === 'string' ? record.radarKitId : undefined,
      skills: record.skills.map(name => {
        const matches = scan.skills.filter(skill => skill.name.toLowerCase() === name.toLowerCase());
        return {
          name, isAvailable: matches.length > 0,
          origins: matches.map(({ origin, harnessIds, pluginName }) => ({ origin, harnessIds, pluginName })),
          russianCommand: matches.find(skill => skill.russianCommand)?.russianCommand ?? null,
        };
      }),
      mcps: resolveCollectionMcps(record.mcps, scan.mcpServers, scan.plugins),
      placeholders: [...new Set([...promptTemplate.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)]
        .map(match => match[1].trim()).filter(Boolean))],
    });
  }
  return {
    data, kits: kitResults.kits, personalKitsDir, bindings,
    sourcePaths: { playbooksFile, kitsDir }, warnings: [...warnings, ...kitResults.warnings],
  };
}
