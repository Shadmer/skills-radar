import type { NoteKey } from './contracts/index.js';

const atom = '[a-zA-Z0-9._/@-]+';
const refAtom = '[a-zA-Z0-9._/@:-]+';
const keyPattern = new RegExp(
  `^(?:(?:skill|mcp|harness|hook):${atom}|(?:kit|playbook):${refAtom}|plugin:${atom}:${atom}|plugin-skill:${atom}:${atom}:${atom})$`,
);

export function isNoteKey(key: string): key is NoteKey {
  return key.length <= 160 && !key.includes('..') && keyPattern.test(key);
}
