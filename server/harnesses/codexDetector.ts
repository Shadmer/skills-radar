import { realpath } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

import type { PluginGroup, PluginItem } from '../../shared/contracts/index.js';
import { readAccountReleases } from '../scanners/accountReleases.js';
import { projectMcps } from '../scanners/mcpMatrix.js';
import { scanSkillTree } from '../scanners/globalLibraryScanner.js';
import { REDACTED, maskTokenText, parseStructured } from '../security/redact.js';
import { pluginTags } from '../utils/catalogTags.js';
import { isWithin, listEntries, pathKey, readOptional } from '../utils/fsSafe.js';
import { asRecord, booleanOrNull, nonEmptyString } from '../utils/values.js';
import { probeDirectory, readHarnessConfig, readRules, sanitizeManifest, sanitizePrompt } from './detectorFiles.js';
import { detectionResult, type HarnessDetector } from './types.js';

const manifestFile = '.codex-plugin/plugin.json';
const versionOrder = new Intl.Collator('en', { numeric: true });

function groupFor(marketplace: string, slug: string, hasApp: boolean): PluginGroup {
  if (marketplace === 'openai-bundled') return 'bundled';
  if (marketplace === 'openai-primary-runtime') return 'runtime';
  if (marketplace === 'created-by-me-remote') return hasApp || slug.startsWith('dev-') ? 'app-backed' : 'authored';
  return 'curated';
}

function compareVersions(a: string, b: string): number {
  const [left, leftSuffix] = a.split('-');
  const [right, rightSuffix] = b.split('-');
  return versionOrder.compare(right, left)
    || Number(Boolean(leftSuffix)) - Number(Boolean(rightSuffix))
    || versionOrder.compare(b, a);
}

async function declaredPath(root: string, value: unknown, fallback: string) {
  const candidate = resolve(root, nonEmptyString(value) ?? fallback);
  if (!isWithin(root, candidate)) return undefined;
  try {
    const path = await realpath(candidate);
    return isWithin(root, path) ? path : undefined;
  } catch {
    return undefined;
  }
}

export const codexDetector: HarnessDetector = {
  id: 'codex',
  displayName: 'Codex',

  async detect({ config, redactor }) {
    const { id, displayName } = codexDetector;
    const result = detectionResult(id, displayName);
    const { enabled, homeDir } = config.harnesses.codex;
    if (!enabled) return result;
    if (!await probeDirectory(result, homeDir)) {
      if (result.warnings.length) result.report.status = 'partial';
      return result;
    }
    result.report.status = 'partial';

    await readRules(result, join(homeDir, 'AGENTS.md'), config.paths.globalAgentsDir);
    if (result.report.isGlobalAgentsLinked) result.globalSkillRoots.push(join(config.paths.globalAgentsDir, 'skills'));
    const configFile = join(homeDir, 'config.toml');
    const configData = await readHarnessConfig(result, configFile, '.toml', raw => {
      const trusted = Object.entries(asRecord(raw.projects))
        .map(([path, value]) => [path.replace(/^\\\\\?\\([a-z]:[\\/])/i, '$1'), value] as const)
        .filter(([path, value]) => isAbsolute(path) && asRecord(value).trust_level === 'trusted')
        .map(([path]) => pathKey(path));
      const flags = new Map(Object.entries(asRecord(raw.plugins))
        .filter(([key]) => /^[\w.-]+@[\w.-]+$/.test(key) && maskTokenText(key) === key)
        .map(([key, value]) => [key, booleanOrNull(asRecord(value).enabled)]));
      return { trusted, flags, mcps: projectMcps(raw.mcp_servers, redactor, id, undefined, configFile) };
    }, true);
    if (configData) {
      result.report.status = 'installed';
      result.trustedProjects = new Set(configData.trusted);
      result.mcps.push(...configData.mcps);
    }

    const cache = join(homeDir, 'plugins', 'cache');
    const releases = await readAccountReleases(config.paths.accountReleasesFile, result.warnings);
    const labels = new Map([...releases.values()].flatMap(release =>
      release.label ? [[release.label.toLowerCase(), release] as const] : []));
    const seen = new Set<string>();
    const metadata = (value: unknown) => value === REDACTED ? undefined : nonEmptyString(value);
    for (const market of (await listEntries(cache, result.warnings, id)).filter(entry => entry.isDirectory())) {
      const marketPath = join(cache, market.name);
      for (const plugin of (await listEntries(marketPath, result.warnings, id)).filter(entry => entry.isDirectory())) {
        const slug = plugin.name;
        const versionsPath = join(marketPath, slug);
        const versions = (await listEntries(versionsPath, result.warnings, id)).filter(entry => entry.isDirectory())
          .map(entry => entry.name).sort(compareVersions);
        for (const version of versions) {
          const versionPath = join(versionsPath, version);
          const manifestPath = await declaredPath(versionPath, manifestFile, manifestFile);
          if (!manifestPath) continue;
          const manifest = await readOptional(manifestPath, id, result.warnings,
            text => sanitizeManifest(parseStructured(text, '.json'), redactor), true);
          if (!manifest) continue;
          const pluginInterface = asRecord(manifest.interface);
          const configKey = `${slug}@${market.name}`;
          const noteKey = `plugin:${id}:${configKey}` as const;
          const skillPath = await declaredPath(versionPath, manifest.skills, 'skills');
          const skills = skillPath ? await scanSkillTree(skillPath, id, result.warnings, {
            origin: 'harness-plugin', harnessIds: [id], pluginName: configKey, category: null,
          }, 4) : [];
          const displayName = metadata(pluginInterface.displayName) ?? metadata(manifest.displayName) ?? metadata(manifest.name);
          const release = releases.get(slug) ?? (displayName ? labels.get(displayName.toLowerCase()) : undefined);
          const group = groupFor(market.name, slug, Boolean(manifest.apps));
          const entry = {
            id: noteKey,
            noteKey,
            slug, harnessId: id, marketplace: market.name, group, tags: pluginTags(group, manifest, skills),
            displayName: displayName ?? release?.label ?? slug,
            version: metadata(manifest.version) ?? version,
            isEnabled: configData?.flags.get(configKey) ?? null,
            shortDescription: metadata(pluginInterface.shortDescription) ?? metadata(manifest.description) ?? '',
            defaultPrompt: sanitizePrompt(pluginInterface.defaultPrompt), skillNames: skills.map(skill => skill.name),
            manifestPath, dirPath: versionPath, ...(release ? { workshopRelease: release.workshopRelease } : {}),
          } satisfies PluginItem;
          result.skills.push(...skills);
          result.plugins.push(entry);
          seen.add(configKey);
          const mcpPath = await declaredPath(versionPath, manifest.mcpServers, '.mcp.json');
          if (mcpPath) {
            const pluginMcps = await readHarnessConfig(result, mcpPath, '.json',
              data => projectMcps(data.mcpServers ?? data.mcp_servers, redactor, id, configKey, mcpPath), false, false);
            result.mcps.push(...(pluginMcps ?? []).map(mcp => entry.isEnabled === false
              ? { ...mcp, isEnabled: false } : mcp));
          }
          break;
        }
      }
    }

    for (const [key, enabled] of configData?.flags ?? []) {
      if (seen.has(key)) continue;
      const [slug, marketplace] = key.split('@');
      const release = releases.get(slug);
      const group = groupFor(marketplace, slug, false);
      const noteKey = `plugin:${id}:${key}` as const;
      result.plugins.push({
        id: noteKey, slug, marketplace, displayName: release?.label ?? slug,
        noteKey, harnessId: id, group, tags: pluginTags(group, {}, []),
        version: null, isEnabled: enabled, shortDescription: '', defaultPrompt: null,
        skillNames: [], manifestPath: null, dirPath: null, ...(release ? { workshopRelease: release.workshopRelease } : {}),
      });
    }
    return result;
  },
};
