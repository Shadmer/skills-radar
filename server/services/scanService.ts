import type { HarnessId, ScanSnapshot } from '../../shared/contracts/index.js';
import { detectors } from '../harnesses/index.js';
import { detectionResult } from '../harnesses/types.js';
import { rejectNestedScenarios, scanGlobalLibrary } from '../scanners/globalLibraryScanner.js';
import { scanHooks } from '../scanners/hooksScanner.js';
import { buildMcpMatrix } from '../scanners/mcpMatrix.js';
import { scanProjects } from '../scanners/projectsScanner.js';
import type { LibraryConfig } from '../security/libraryPaths.js';
import type { Redactor } from '../security/redact.js';
import { isWithin, warn } from '../utils/fsSafe.js';
import { createRefreshCache } from '../utils/refreshCache.js';
import { emptyCatalog, type NotesService } from './notesService.js';

export function createScanService(config: LibraryConfig, redactor: Redactor, notes?: NotesService) {
  const environment = createRefreshCache(config.cache.scanTtlMs, async () => {
    const started = performance.now();
    const [library, hookScan, ...harnessResults] = await Promise.all([
      scanGlobalLibrary(config).catch(() => ({
        skills: [], documents: [], warnings: [{ source: 'global-library', message: 'Global library could not be scanned.' }],
      })),
      scanHooks(config, redactor).catch(() => ({
        hooks: [], warnings: [{ source: 'hooks', message: 'Hooks could not be scanned.' }],
      })),
      ...detectors.map(detector => detector.detect({ config, redactor }).catch(() => {
        const failed = detectionResult(detector.id, detector.displayName);
        if (config.harnesses[detector.id].enabled) failed.report.status = 'partial';
        warn(failed.warnings, detector.id, 'Harness could not be scanned.');
        return failed;
      })),
    ]);

    for (const skill of library.skills) {
      if (config.demoProject) skill.demoProject = config.demoProject;
      skill.harnessIds = harnessResults
        .filter(result => result.globalSkillRoots.some(root => isWithin(root, skill.filePath)))
        .map(result => result.report.id);
    }
    const resultsWithTotals = harnessResults.map(result => ({
      ...result.report,
      skillCount: result.skills.length + library.skills.filter(skill => skill.harnessIds.includes(result.report.id)).length,
      pluginCount: result.plugins.length,
      mcpCount: new Set(result.mcps.map(mcp => mcp.name.toLowerCase())).size,
      hookCount: hookScan.hooks.filter(hook => hook.source === result.report.id).length,
      trustedProjectCount: result.trustedProjects.size,
    }));
    const skills = [...library.skills, ...harnessResults.flatMap(result => result.skills)]
      .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
    const warnings = [...library.warnings, ...hookScan.warnings, ...harnessResults.flatMap(result => result.warnings)];
    // Resolve links into plugin and built-in skills only after every detector has finished.
    if (skills.length > library.skills.length) rejectNestedScenarios(skills, warnings);
    const plugins = harnessResults.flatMap(result => result.plugins)
      .sort((left, right) => left.displayName.localeCompare(right.displayName) || left.id.localeCompare(right.id));
    const mcpServers = buildMcpMatrix(harnessResults.flatMap(result => result.mcps), resultsWithTotals, plugins);
    const snapshot: Omit<ScanSnapshot, 'notes'> = {
      scannedAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - started),
      warnings,
      harnesses: resultsWithTotals,
      skills,
      plugins,
      mcpServers,
      hooks: hookScan.hooks,
      rulesAndGuides: [...library.documents, ...harnessResults.flatMap(result => result.documents)],
      stats: {
        harnessCount: resultsWithTotals.length,
        installedHarnessCount: resultsWithTotals.filter(report => report.status === 'installed').length,
        skillCount: skills.length,
        globalSkillCount: library.skills.length,
        builtinSkillCount: skills.filter(skill => skill.origin === 'harness-builtin').length,
        pluginCount: plugins.length,
        mcpCount: mcpServers.length,
        hookCount: hookScan.hooks.length,
      },
    };
    return {
      snapshot,
      trusted: new Set(harnessResults.flatMap(result => [...result.trustedProjects])),
    };
  });

  async function getScan({ refresh = false, includeBuiltin = false, includeNotes = true } = {}): Promise<ScanSnapshot> {
    const { snapshot } = await environment(refresh);
    const warnings = [...snapshot.warnings];
    const catalog = includeNotes && notes ? await notes.read().catch(() => {
      warn(warnings, 'notes', 'Notes catalog could not be read.', config.paths.catalogNotesFile);
      return emptyCatalog();
    }) : emptyCatalog();
    if (includeBuiltin) return { ...snapshot, warnings, notes: catalog };

    const skills = snapshot.skills.filter(skill => skill.origin !== 'harness-builtin');
    const hidden = new Map<HarnessId, number>();
    for (const skill of snapshot.skills) {
      if (skill.origin !== 'harness-builtin') continue;
      for (const id of skill.harnessIds) hidden.set(id, (hidden.get(id) ?? 0) + 1);
    }
    const harnesses = snapshot.harnesses.map(report => ({
      ...report, skillCount: report.skillCount - (hidden.get(report.id) ?? 0),
    }));
    return {
      ...snapshot, skills, harnesses, warnings, notes: catalog, stats: { ...snapshot.stats, skillCount: skills.length },
    };
  }

  const projectsCache = createRefreshCache(config.cache.projectsTtlMs, async () => {
    const { trusted } = await environment();
    return scanProjects(config.projects, trusted);
  });
  return {
    getScan,
    getProjects: (refresh = false) => projectsCache(refresh),
    invalidateProjects() {
      // The environment also owns project hooks, harness counters and warnings.
      environment.clear();
      projectsCache.clear();
    },
  };
}

export type ScanService = ReturnType<typeof createScanService>;
