import { isAbsolute, join } from 'node:path';

import { projectMcps } from '../scanners/mcpMatrix.js';
import { scanSkillTree } from '../scanners/globalLibraryScanner.js';
import { REDACTED, parseStructured } from '../security/redact.js';
import { pluginTags } from '../utils/catalogTags.js';
import { isWithin, listEntries, readOptional } from '../utils/fsSafe.js';
import { asRecord, nonEmptyString } from '../utils/values.js';
import { probeDirectory, readHarnessConfig, readRules, sanitizeManifest, sanitizePrompt } from './detectorFiles.js';
import { detectionResult, type HarnessDetector } from './types.js';

export const antigravityDetector: HarnessDetector = {
  id: 'antigravity',
  displayName: 'Antigravity',

  async detect({ config, redactor }) {
    const { id, displayName } = antigravityDetector;
    const result = detectionResult(id, displayName);
    const { enabled, configDir, builtinSkillsDir } = config.harnesses.antigravity;
    if (!enabled) return result;
    const [hasConfig, hasBuiltin] = await Promise.all([
      probeDirectory(result, configDir),
      probeDirectory(result, builtinSkillsDir),
    ]);
    if (!hasConfig && !hasBuiltin) {
      if (result.warnings.length) result.report.status = 'partial';
      return result;
    }
    result.report.status = 'partial';

    if (hasConfig) {
      await readRules(result, join(configDir, 'AGENTS.md'), config.paths.globalAgentsDir);
      const skillsRoot = join(config.paths.globalAgentsDir, 'skills');
      const roots = await readHarnessConfig(result, join(configDir, 'skills.json'), '.json', data => {
        if (!Array.isArray(data.entries)) throw new Error('Invalid skill entries.');
        return data.entries.flatMap(entry => {
          const path = nonEmptyString(asRecord(entry).path);
          return path && isAbsolute(path) && isWithin(skillsRoot, path) && !/[*?]/.test(path) ? [path] : [];
        });
      }, true);
      result.globalSkillRoots = roots ?? [];
      const mcpConfigPath = join(configDir, 'mcp_config.json');
      const mcps = await readHarnessConfig(result, mcpConfigPath, '.json',
        data => projectMcps(data.mcpServers, redactor, id, undefined, mcpConfigPath), true);
      result.mcps.push(...(mcps ?? []));
      if (roots && mcps) result.report.status = 'installed';

      const pluginsPath = join(configDir, 'plugins');
      for (const entry of (await listEntries(pluginsPath, result.warnings, id)).filter(entry => entry.isDirectory())) {
        const path = join(pluginsPath, entry.name);
        const slug = entry.name;
        const manifestPath = join(path, 'plugin.json');
        const manifest = await readOptional(manifestPath, id, result.warnings,
          text => sanitizeManifest(parseStructured(text, '.json'), redactor), true);
        if (!manifest) continue;
        const skills = await scanSkillTree(join(path, 'skills'), id, result.warnings, {
          origin: 'harness-plugin', harnessIds: [id], pluginName: slug, category: null,
        }, 3);
        result.skills.push(...skills);
        const noteKey = `plugin:${id}:${slug}` as const;
        const metadata = (value: unknown) => value === REDACTED ? undefined : nonEmptyString(value);
        result.plugins.push({
          id: noteKey, noteKey, slug, displayName: metadata(manifest.displayName) ?? metadata(manifest.name) ?? slug,
          harnessId: id, marketplace: null, group: 'antigravity-plugin', version: metadata(manifest.version) ?? null,
          tags: pluginTags('antigravity-plugin', manifest, skills),
          isEnabled: typeof manifest.enabled === 'boolean' ? manifest.enabled : null,
          shortDescription: metadata(manifest.description) ?? '', defaultPrompt: sanitizePrompt(manifest.defaultPrompt),
          skillNames: skills.map(skill => skill.name), manifestPath, dirPath: path,
        });
        const pluginMcpPath = join(path, 'mcp_config.json');
        const pluginMcps = await readHarnessConfig(result, pluginMcpPath, '.json',
          data => projectMcps(data.mcpServers, redactor, id, slug, pluginMcpPath), false, false);
        result.mcps.push(...(pluginMcps ?? []));
      }
    }

    if (hasBuiltin) {
      const skills = await scanSkillTree(builtinSkillsDir, id, result.warnings, {
        origin: 'harness-builtin', harnessIds: [id], pluginName: null, category: null,
      }, 3);
      result.skills.push(...skills);
    }
    return result;
  },
};
