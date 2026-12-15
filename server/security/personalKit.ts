import { join, relative, sep } from 'node:path';

// The scanner and file preview deliberately accept the same small vocabulary.
export const isKitSlug = (slug: string) => /^[\p{L}\d][\p{L}\d_-]*$/u.test(slug);
export const isKitDocument = (name: string) => /^(KIT|README|SKILLS)\.md$/i.test(name);
export const isKitPrompt = (name: string) => /^PROMPT-[\p{L}\d][\p{L}\d _.-]*\.(md|txt)$/iu.test(name);
// Only a single level of named Markdown references is visible, under a real kit marker.
export const isKitReference = (name: string) => !isKitDocument(name) && /^[\p{L}\d][\p{L}\d _.-]*\.md$/iu.test(name);
export const isKitAsset = (name: string) => /\.(?:png|jpe?g|gif|webp|svg|pdf)$/i.test(name);

export function personalKitMarker(root: string, candidate: string) {
  const [slug, ...parts] = relative(root, candidate).split(sep);
  if (!isKitSlug(slug)) return;
  const flat = parts.length === 1 && (isKitDocument(parts[0]) || isKitPrompt(parts[0]));
  const nested = parts.length === 2 && parts[0].toLowerCase() === 'prompts' && isKitPrompt(parts[1]);
  const reference = parts.length === 2 && parts[0].toLowerCase() === 'references' && isKitReference(parts[1]);
  if (flat || nested || reference) return join(root, slug, 'KIT.md');
}

export function personalKitOpenMarker(root: string, candidate: string) {
  const textMarker = personalKitMarker(root, candidate);
  if (textMarker) return textMarker;
  const [slug, ...parts] = relative(root, candidate).split(sep);
  if (!isKitSlug(slug)) return;
  const flatAsset = parts.length === 1 && isKitAsset(parts[0]);
  const nestedAsset = parts.length === 2 && parts[0].toLowerCase() === 'references' && isKitAsset(parts[1]);
  if (flatAsset || nestedAsset) return join(root, slug, 'KIT.md');
}

export function personalKitDirMarker(root: string, candidate: string) {
  const [slug, ...parts] = relative(root, candidate).split(sep);
  if (!isKitSlug(slug)) return;
  if (!parts.length || (parts.length === 1 && ['prompts', 'references'].includes(parts[0].toLowerCase()))) {
    return join(root, slug, 'KIT.md');
  }
}
