import type { ScanWarning, WorkshopRelease } from '../../shared/contracts/index.js';
import { maskTokenText, parseStructured } from '../security/redact.js';
import { readOptional } from '../utils/fsSafe.js';
import { asRecord, nonEmptyString } from '../utils/values.js';

interface ReleaseRecord {
  label?: string;
  workshopRelease: WorkshopRelease;
}

export async function readAccountReleases(path: string, warnings: ScanWarning[]) {
  const entries = await readOptional(path, 'account-releases', warnings, text => asRecord(parseStructured(text, '.json')));
  const bySlug = new Map<string, ReleaseRecord>();
  function add(data: unknown, isApp: boolean) {
    if (!Array.isArray(data)) return;
    for (const value of data) {
      const entry = asRecord(value);
      const pluginId = nonEmptyString(entry.plugin_id);
      const releaseId = nonEmptyString(entry.release_id);
      const slug = nonEmptyString(entry.slug);
      const label = nonEmptyString(entry.label);
      const source = nonEmptyString(entry.source);
      const packagePath = nonEmptyString(entry.package);
      const workshopRelease = {
        ...(pluginId ? { pluginId: maskTokenText(pluginId) } : {}),
        ...(releaseId ? { releaseId: maskTokenText(releaseId) } : {}),
        ...(source ? { source: maskTokenText(source) } : {}),
        ...(packagePath ? { package: maskTokenText(packagePath) } : {}),
      };
      const record = { label: label && maskTokenText(label), workshopRelease };
      if (slug) bySlug.set(slug, record);
      if (pluginId) bySlug.set(isApp ? 'dev-' + pluginId.replace(/^plugin(?:_asdk_app)?_/, '') : pluginId, record);
    }
  }
  add(entries?.plugins, false);
  add(entries?.app_backed_inventory, true);
  return bySlug;
}
