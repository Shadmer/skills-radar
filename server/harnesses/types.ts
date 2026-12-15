import type { DocumentRef, HarnessId, HarnessMcp, HarnessReport, PluginItem, RadarConfig, ScanWarning, SkillItem } from '../../shared/contracts/index.js';
import type { Redactor } from '../security/redact.js';
import type { pathKey } from '../utils/fsSafe.js';

export type RawHarnessMcp = HarnessMcp & { name: string };

export interface HarnessDetectorContext {
  config: RadarConfig;
  redactor: Redactor;
}

export interface HarnessDetectionResult {
  report: HarnessReport;
  skills: SkillItem[];
  plugins: PluginItem[];
  mcps: RawHarnessMcp[];
  documents: DocumentRef[];
  warnings: ScanWarning[];
  globalSkillRoots: string[];
  trustedProjects: Set<ReturnType<typeof pathKey>>;
}

export interface HarnessDetector {
  readonly id: HarnessId;
  readonly displayName: string;
  detect(ctx: HarnessDetectorContext): Promise<HarnessDetectionResult>;
}

export function detectionResult(id: HarnessId, displayName: string): HarnessDetectionResult {
  return {
    report: {
      id, displayName, status: 'not-found', configPaths: [], isGlobalAgentsLinked: false,
      skillCount: 0, pluginCount: 0, mcpCount: 0, trustedProjectCount: 0,
    },
    skills: [], plugins: [], mcps: [], documents: [], warnings: [], globalSkillRoots: [], trustedProjects: new Set(),
  };
}
