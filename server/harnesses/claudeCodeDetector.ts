import { join } from 'node:path';

import { scanSkillTree } from '../scanners/globalLibraryScanner.js';
import { projectMcps } from '../scanners/mcpMatrix.js';
import { probeDirectory, readHarnessConfig, readRules } from './detectorFiles.js';
import { detectionResult, type HarnessDetector } from './types.js';

export const claudeCodeDetector: HarnessDetector = {
  id: 'claudeCode',
  displayName: 'Claude Code',

  async detect({ config, redactor }) {
    const { id, displayName } = claudeCodeDetector;
    const result = detectionResult(id, displayName);
    const { enabled, homeDir } = config.harnesses.claudeCode;
    if (!enabled) return result;
    if (!await probeDirectory(result, homeDir)) {
      if (result.warnings.length) result.report.status = 'partial';
      return result;
    }
    await readRules(result, join(homeDir, 'CLAUDE.md'), config.paths.globalAgentsDir);
    if (result.report.isGlobalAgentsLinked) result.globalSkillRoots.push(join(config.paths.globalAgentsDir, 'skills'));
    const settingsPath = join(homeDir, 'settings.json');
    const settings = await readHarnessConfig(result, settingsPath, '.json',
      data => projectMcps(data.mcpServers, redactor, id, undefined, settingsPath));
    result.mcps = settings ?? [];
    const skillsDir = join(homeDir, 'skills');
    if (await probeDirectory(result, skillsDir)) {
      result.report.configPaths.push(skillsDir);
      result.skills = await scanSkillTree(skillsDir, id, result.warnings, {
        origin: 'harness-builtin', harnessIds: [id], pluginName: null, category: null,
      }, 3);
    }
    result.report.status = result.report.configPaths.length || result.documents.length ? 'installed' : 'partial';
    return result;
  },
};
