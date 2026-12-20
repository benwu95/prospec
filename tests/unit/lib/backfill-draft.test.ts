import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { vol } from 'memfs';
import { inspectBackfillDraft } from '../../../src/lib/backfill-draft.js';

vi.mock('node:fs', async () => {
  const { fs } = await import('memfs');
  return { ...fs, default: fs, readFileSync: vi.fn(fs.readFileSync) };
});

const dir = '/repo/.prospec/changes/draft';
const file = dir + '/backfill-draft.md';
const body = '**Feature:** foo\r\n**Story:** US-1\r\n[NEEDS CLARIFICATION]';
const inspect = () => inspectBackfillDraft('/repo', 'draft');

beforeEach(() => {
  vol.reset();
  vol.fromJSON({ [file]: body });
});

it('preserves source bytes and exposes pending markers for review', () => {
  expect(inspect()).toMatchObject({ bytes: Buffer.from(body), facts: { ncMarkers: [{ line: 3 }] } });
});

it.each(['..', '../changes/draft', 'draft/', '.draft', 'missing'])('refuses %s', name => {
  expect(inspectBackfillDraft('/repo', name)).toBeNull();
});

it.each(['metadata.yaml', 'proposal.md', '.hidden'])('refuses a sibling %s', name => {
  vol.writeFileSync(dir + '/' + name, '');
  expect(inspect()).toBeNull();
});

it('requires a readable regular draft with route headers', () => {
  vol.writeFileSync(file, '**Story:** US-1');
  expect(inspect()).toBeNull();
  vol.unlinkSync(file);
  expect(inspect()).toBeNull();
  vol.mkdirSync(file);
  expect(inspect()).toBeNull();
});

it.each(['/repo/.prospec', '/repo/.prospec/changes', dir, file])('rejects a symbolic link at %s', target => {
  vol.renameSync(target, '/repo/source');
  vol.symlinkSync('/repo/source', target);
  expect(inspect()).toBeNull();
});

it('treats a read failure as ineligible', () => {
  vi.mocked(readFileSync).mockImplementationOnce(() => { throw new Error('denied'); });
  expect(inspect()).toBeNull();
});
