import assert from 'node:assert/strict';
import test from 'node:test';

import { projectDocuments, projectLocation, selectProjects } from '../../shared/projectCatalog.js';
import { scanProjects } from '../scanners/projectsScanner.js';
import { makeFixture } from './fixtures.js';

test('opening a search result selects its exact project even when the two roots contain the same name', async t => {
  const { config, at, write } = await makeFixture(t);
  config.projects.roots.push({ id: 'work', label: 'Work', path: at('work'), maxDepth: 2 });
  await write(at('projects', 'Atlas', 'AGENTS.md'), 'Personal');
  await write(at('projects', 'PlanOnly', '.planning', 'phase', 'task_plan.md'), 'Ignored planning folder');
  await write(at('projects', 'LessonsOnly', 'docs', 'LESSONS.md'), 'Ignored lessons file');
  await write(at('work', 'Atlas', 'AGENTS.md'), 'Team');
  await write(at('work', 'Atlas', 'docs', 'LESSONS.md'), 'Not shown');
  await write(at('work', 'Atlas', '.planning', 'p1', 'task_plan.md'), 'Not shown');
  await write(at('work', 'Atlas', '.agents', 'skills', 'design', 'atlas', 'SKILL.md'), 'Atlas');
  await write(at('work', 'Atlas', '.agents', 'guides', 'SKILL.md'), 'A document outside skills');
  const { data } = await scanProjects(config.projects, new Set());
  assert.deepEqual(data.map(project => project.id), ['personal:Atlas', 'work:Atlas']);
  const filters = { root: '', marker: '' };
  assert.deepEqual(selectProjects(data, 'Atlas', filters).map(project => projectLocation(project)), ['personal', 'work']);
  const [picked] = selectProjects(data, at('work', 'Atlas'), filters);
  const id = picked.id;
  assert.equal(id, 'work:Atlas');
  const manual = { ...picked, rootId: 'manual' };
  assert.equal(projectLocation(manual, 'Вручную'), 'Вручную / work');
  assert.equal(projectLocation({ ...manual, path: 'D:\\Beta\\Atlas' }), 'manual / Beta');
  assert.deepEqual(selectProjects(data, '', filters, id), [picked]);
  assert.deepEqual(selectProjects(data.slice(0, 1), '', filters, id), []);
  const replacement = { ...picked, path: at('relocated', 'Atlas') };
  assert.deepEqual(selectProjects([replacement], '', filters, id, picked.path), []);
  assert.deepEqual(selectProjects(data, '', filters, id, picked.path), [picked]);
  const groups = projectDocuments(picked.viewableFiles);
  assert.deepEqual(groups.map(group => ({ title: group.title, files: group.files.map(file => file.name) })), [
    { title: 'Инструкции', files: ['AGENTS.md'] },
    { title: 'Локальные скиллы и настройки', files: ['.agents/guides/SKILL.md', '.agents/skills/design/atlas/SKILL.md'] },
  ]);
});
