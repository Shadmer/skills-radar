import { join } from 'node:path';

import { projectMcps } from '../scanners/mcpMatrix.js';
import { probeDirectory, readHarnessConfig } from './detectorFiles.js';
import { detectionResult, type HarnessDetector } from './types.js';

export const cursorDetector: HarnessDetector = {
  id: 'cursor',
  displayName: 'Cursor',

  async detect({ config, redactor }) {
    const { id, displayName } = cursorDetector;
    const result = detectionResult(id, displayName);
    const { enabled, homeDir } = config.harnesses.cursor;
    if (!enabled) return result;
    if (!await probeDirectory(result, homeDir)) {
      if (result.warnings.length) result.report.status = 'partial';
      return result;
    }

    const rulesDir = join(homeDir, 'rules');
    const hasRules = await probeDirectory(result, rulesDir);
    if (hasRules) result.report.configPaths.push(rulesDir);
    const mcpPath = join(homeDir, 'mcp.json');
    const mcps = await readHarnessConfig(result, mcpPath, '.json',
      data => projectMcps(data.mcpServers, redactor, id, undefined, mcpPath));

    result.mcps = mcps ?? [];
    result.report.status = hasRules || mcps ? 'installed' : 'partial';
    return result;
  },
};
