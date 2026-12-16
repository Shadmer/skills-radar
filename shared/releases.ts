const repository = 'Shadmer/skills-radar';
export const latestReleaseApi = `https://api.github.com/repos/${repository}/releases/latest`;
export const releasesUrl = `https://github.com/${repository}/releases`;

function parts(value: string) {
  if (!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(value)) throw new Error('Invalid version');
  const numbers = value.split('.').map(Number);
  if (!numbers.every(Number.isSafeInteger)) throw new Error('Invalid version');
  return numbers;
}

// Trust only a stable tag. Links always point to our repository, even for an unexpected API response.
export function availableUpdate(current: string, release: unknown): string | null {
  if (!release || typeof release !== 'object'
    || !('draft' in release) || release.draft !== false
    || !('prerelease' in release) || release.prerelease !== false
    || !('tag_name' in release) || typeof release.tag_name !== 'string') {
    throw new Error('Expected a stable GitHub release');
  }
  const tag = release.tag_name;
  const latest = parts(tag.replace(/^v/, ''));
  const installed = parts(current);
  for (const [index, value] of latest.entries()) {
    if (value !== installed[index]) return value > installed[index] ? tag : null;
  }
  return null;
}
