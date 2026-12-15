import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

import type { RadarConfig } from '../../shared/contracts/index.js';

export async function makeFixture(test: TestContext) {
  const temp = await mkdtemp(join(tmpdir(), 'skills-radar-test-'));
  const root = await realpath(temp);
  test.after(() => rm(root, { recursive: true, force: true }));
  const config = JSON.parse(await readFile(new URL('../../../../radar.config.example.json', import.meta.url), 'utf8')) as RadarConfig;
  const at = (...parts: string[]) => join(root, ...parts);
  config.paths = {
    globalAgentsDir: at('agents'),
    catalogNotesFile: at('agents', 'catalog-notes.json'),
    playbooksFile: at('agents', 'playbooks.json'),
    kitsDir: at('kits'),
    pluginsWorkshopDir: at('workshop'),
    accountReleasesFile: at('workshop', 'account-releases.json'),
  };
  config.harnesses.antigravity.configDir = at('gemini', 'config');
  config.harnesses.antigravity.builtinSkillsDir = at('gemini', 'builtin');
  config.harnesses.codex.homeDir = at('codex');
  config.harnesses.claudeCode.homeDir = at('claude');
  config.harnesses.cursor.homeDir = at('cursor');
  config.projects.roots = [{ id: 'personal', label: 'Personal', path: at('projects'), maxDepth: 2 }];
  config.projects.excludePaths = [at('projects', 'excluded')];
  await mkdir(config.paths.globalAgentsDir);
  const write = async (path: string, value: string | Record<string, unknown>) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, typeof value === 'string' ? value : JSON.stringify(value), 'utf8');
  };
  return { root, config, at, write };
}
