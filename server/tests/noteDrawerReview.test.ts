import assert from 'node:assert/strict';
import test from 'node:test';

import { childMarkdown } from '../../shared/markdown.js';

test('drawer ignores same-file references before resetting its preview, including Windows case aliases', () => {
  const path = 'C:\\skills\\demo\\SKILL.md';
  for (const href of ['SKILL.md', './SKILL.md', './skill.MD']) {
    assert.equal(childMarkdown(path, href), null);
  }
  assert.equal(childMarkdown('C:/demo/GUIDE.md', 'guide.md'), null);
  assert.equal(childMarkdown('/demo/GUIDE.md', './GUIDE.md'), null);
  assert.equal(childMarkdown(path, './child/SKILL.md'), 'C:\\skills\\demo\\child\\SKILL.md');
});
