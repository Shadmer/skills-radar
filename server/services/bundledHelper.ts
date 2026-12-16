import { join } from 'node:path';
import type { InboxInfo, SkillItem } from '../../shared/contracts/index.js';
import { helperNames, localPath } from '../../shared/helperPrompt.js';
import { isSafeAbsolute } from '../security/pathGuard.js';
import { maskTokenText } from '../security/redact.js';
import { fileInfo, readOptional } from '../utils/fsSafe.js';
import { skillLabels, skillMetadata } from '../utils/frontmatter.js';

async function resource<T>(file: string, parse: (text: string) => T) {
  if ((await fileInfo(file).catch(() => undefined))?.nlink !== 1) return;
  return readOptional(file, 'bundled', [], parse);
}

// Only return metadata from the two fixed resources. Never add the app directory to /api/file or /api/open.
export async function bundledHelpers(appDir: string, root: string, inboxStatus: InboxInfo['status']) {
  const result: SkillItem[] = [];
  if (!isSafeAbsolute(root) || !localPath(root) || maskTokenText(root) !== root) return result;
  for (const name of helperNames) {
    const dir = join(appDir, 'resources', 'skills', name);
    const filePath = join(dir, 'SKILL.md');
    if (!isSafeAbsolute(filePath) || !localPath(filePath) || maskTokenText(filePath) !== filePath) continue;
    const labelPath = join(dir, 'agents', 'openai.yaml');
    const [metadata, labels, complete] = await Promise.all([
      resource(filePath, text => skillMetadata(text, '')),
      resource(labelPath, skillLabels),
      name !== 'kit-curator' || resource(join(dir, 'references', 'format.md'), text => !!text.trim()),
    ]);
    if (!complete || metadata?.name !== name || !metadata.isRadar || !labels?.displayName) continue;
    result.push({
      id: 'skill:bundled/' + name, noteKey: `skill:bundled/${name}`, name, filePath, origin: 'global',
      displayName: labels.displayName, shortDescription: labels.shortDescription,
      description: metadata.description, tags: metadata.tags, isRadar: true,
      bundledFor: { root, inboxStatus }, category: null, harnessIds: [], pluginName: null,
      russianCommand: null, commandHint: null, isLocalFork: false, sourceNote: null,
    });
  }
  return result;
}
