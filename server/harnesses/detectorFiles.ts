import { homedir } from 'node:os';
import { basename, join, relative } from 'node:path';

import { maskTokenText, parseStructured, type Redactor } from '../security/redact.js';
import { fileInfo, isWithin, pathKey, readOptional, warn } from '../utils/fsSafe.js';
import { asRecord, isRecord, strings } from '../utils/values.js';
import type { HarnessDetectionResult } from './types.js';

export async function probeDirectory(result: HarnessDetectionResult, dir: string): Promise<boolean> {
  try {
    return Boolean((await fileInfo(dir))?.isDirectory());
  } catch {
    warn(result.warnings, result.report.id, 'Harness directory is not accessible.', dir);
    return false;
  }
}

export async function readRules(result: HarnessDetectionResult, file: string, globalAgentsDir: string) {
  const id = result.report.id;
  const rules = await readOptional(file, id, result.warnings, text => text);
  if (rules === undefined) return;
  result.documents.push({ name: basename(file), path: file, harnessId: id });
  const windows = process.platform === 'win32';
  const fold = (value: string) => (windows ? value.toLowerCase() : value);
  const ruleFiles = ['AGENTS.md', 'CLAUDE.md'];
  const targets = ruleFiles.map(name => fold(pathKey(join(globalAgentsDir, name)).replaceAll('\\', '/')));
  const home = homedir();
  if (isWithin(home, globalAgentsDir)) {
    const rel = relative(pathKey(home), pathKey(globalAgentsDir)).replaceAll('\\', '/');
    const prefix = rel ? `~/${rel}` : '~';
    for (const name of ruleFiles) targets.push(fold(`${prefix}/${name}`));
  }
  const normalized = fold(rules.replaceAll('\\', '/'));
  result.report.isGlobalAgentsLinked = targets.some(target => normalized.includes(target));
}

export async function readHarnessConfig<T>(
  result: HarnessDetectionResult,
  file: string,
  extension: string,
  project: (value: Record<string, unknown>) => T,
  required = false,
  recordConfigPath = true,
) {
  if (recordConfigPath) {
    try {
      if ((await fileInfo(file))?.isFile()) result.report.configPaths.push(file);
    } catch {
      warn(result.warnings, result.report.id, 'Configuration file is not accessible.', file);
      return undefined;
    }
  }
  return readOptional(file, result.report.id, result.warnings, text => {
    const config = parseStructured(text, extension);
    if (!isRecord(config)) throw new Error('Expected a configuration object.');
    return project(config);
  }, required);
}

export function sanitizeManifest(data: unknown, redactor: Redactor) {
  return asRecord(redactor.redactValue(data).value);
}

export function sanitizePrompt(value: unknown): string | string[] | null {
  if (typeof value === 'string') return maskTokenText(value);
  return Array.isArray(value) ? strings(value).map(maskTokenText) : null;
}
