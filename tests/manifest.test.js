import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AREAS, TOPICS, visibleTopics } from '../cs/topics.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validIso = (s) => ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

test('ids are unique kebab-case (areas and topics)', () => {
  for (const list of [AREAS, TOPICS]) {
    const ids = list.map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  }
});

test('every area has its icon and accent colours', () => {
  for (const a of AREAS) {
    assert.ok(existsSync(ROOT + a.icon.replace(/^\//, '')), `${a.icon} exists`);
    for (const c of [a.accent, a.ink, a.inkDark]) assert.match(c, /^#[0-9a-f]{6}$/i);
  }
});

test('topics reference real areas and have valid fields', () => {
  const areaIds = new Set(AREAS.map((a) => a.id));
  for (const t of TOPICS) {
    assert.ok(areaIds.has(t.area), `${t.id}: area ${t.area}`);
    assert.ok(['published', 'draft', 'soon'].includes(t.status), `${t.id}: status`);
    assert.ok(t.title && t.summary, `${t.id}: title + summary`);
    assert.ok(Array.isArray(t.aliases) && Array.isArray(t.labs) && Array.isArray(t.sources));
  }
});

test('non-placeholder topics: page exists, sources present, dates valid', () => {
  for (const t of TOPICS.filter((x) => x.status !== 'soon')) {
    assert.equal(t.path, `/cs/${t.area}/${t.id}/`, `${t.id}: path follows /cs/<area>/<id>/`);
    const file = `${ROOT}${t.path.slice(1)}index.html`;
    assert.ok(existsSync(file), `${file} exists`);
    assert.ok(t.sources.length > 0, `${t.id}: has sources`);
    assert.ok(validIso(t.added), `${t.id}: added is ISO`);
    if (t.status === 'published') assert.ok(validIso(t.reviewed), `${t.id}: published topics need a reviewed date`);
    if (t.reviewed !== null) assert.ok(validIso(t.reviewed), `${t.id}: reviewed is ISO`);
    const html = readFileSync(file, 'utf8');
    assert.match(html, new RegExp(`data-topic="${t.id}"`), `${t.id}: page declares data-topic`);
    assert.match(html, /<ol class="sources"/, `${t.id}: page has a Sources list`);
    for (const [, ref] of html.matchAll(/<cs-cite ref="([^"]+)"/g)) {
      assert.match(html, new RegExp(`id="src-${ref}"`), `${t.id}: citation ${ref} has a source entry`);
    }
    for (const lab of t.labs) assert.match(html, new RegExp(`<cs-lab[^>]*id="${lab}-lab"`), `${t.id}: lab ${lab} on page`);
  }
});

test('placeholders have no page and no dates', () => {
  for (const t of TOPICS.filter((x) => x.status === 'soon')) {
    assert.equal(t.path, null);
    assert.equal(t.added, null);
    assert.equal(t.reviewed, null);
  }
});

test('draft topics are hidden unless drafts mode is on', () => {
  const drafts = TOPICS.filter((t) => t.status === 'draft').map((t) => t.id);
  for (const id of drafts) {
    assert.ok(!visibleTopics().some((t) => t.id === id));
    assert.ok(visibleTopics({ drafts: true }).some((t) => t.id === id));
  }
});
