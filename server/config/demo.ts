import { join } from 'node:path';
import type { LibraryConfig } from '../security/libraryPaths.js';

// Construct from the application directory only. Never merge local settings or use a caller-supplied path.
export function demoConfig(appDir: string): LibraryConfig {
  const example = join(appDir, 'examples', 'starter');
  const library = join(example, 'library');
  const disabled = join(example, 'disabled');
  const inactive = { enabled: false, homeDir: disabled };
  return {
    version: 1,
    demoProject: join(example, 'project'),
    server: { host: '127.0.0.1', port: 4387 },
    paths: {
      globalAgentsDir: library,
      catalogNotesFile: join(disabled, 'catalog-notes.json'),
      playbooksFile: join(disabled, 'playbooks.json'),
      kitsDir: join(library, 'kits-archive'),
      pluginsWorkshopDir: disabled,
      accountReleasesFile: join(disabled, 'account-releases.json'),
    },
    harnesses: {
      antigravity: { enabled: false, configDir: disabled, builtinSkillsDir: disabled },
      codex: inactive, claudeCode: inactive, cursor: inactive,
    },
    projects: { roots: [], agentMarkers: [], excludeDirs: [], excludePaths: [], manualPaths: [] },
    security: {
      maxFileBytes: 65_536,
      allowedTextExtensions: ['.md', '.yaml'],
      blockedFileNames: ['.env', 'credentials.json', 'auth.json', 'secrets.json'],
      blockedExtensions: ['.pem', '.key', '.p12', '.pfx'],
      secretKeyPattern: 'token|secret|password|key|auth|credential',
      redactBlocks: ['env', 'auth', 'headers', 'http_headers', 'credentials'],
    },
    cache: { scanTtlMs: 30_000, projectsTtlMs: 60_000 },
  };
}
