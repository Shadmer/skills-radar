import type { HealthResponse } from './contracts/common.js';

// Increment when a new UI can no longer interpret an older server's catalog.
export const catalogSchema = 3;

export function compatibleCatalog(health: HealthResponse | null, version: string): boolean {
  return health?.app === 'skills-radar' && health.version === version && health.catalogSchema === catalogSchema;
}
