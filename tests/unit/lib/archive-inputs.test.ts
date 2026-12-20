import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readArchiveInputs, readArchiveSet, requireArchiveInputs, sameArchiveInputs } from '../../../src/lib/archive-inputs.js';

describe('archive core inputs', () => {
  let cwd: string;
  let dir: string;

  beforeEach(() => {
    cwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-inputs-')));
    dir = path.join(cwd, '.prospec/changes/one');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'metadata.yaml'), 'status: verified');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it('distinguishes missing, empty and byte changes without normalizing invalid UTF-8', () => {
    const file = path.join(dir, 'delta-spec.md');
    const absent = requireArchiveInputs(dir);
    fs.writeFileSync(file, '');
    expect(sameArchiveInputs(absent, requireArchiveInputs(dir))).toBe(false);
    fs.writeFileSync(file, Buffer.from([0xff]));
    const before = requireArchiveInputs(dir);
    expect(sameArchiveInputs(before, requireArchiveInputs(dir))).toBe(true);
    fs.writeFileSync(file, Buffer.from([0xfe]));
    expect(sameArchiveInputs(before, requireArchiveInputs(dir))).toBe(false);
  });

  it.each(['directory', 'relative', 'absolute', 'dangling'])('does not read an invalid %s entry', kind => {
    const file = path.join(dir, 'proposal.md');
    fs.writeFileSync(path.join(dir, 'summary.md'), 'reserved');
    if (kind === 'directory') fs.mkdirSync(file);
    else fs.symlinkSync(kind === 'absolute' ? path.join(dir, 'summary.md') : kind === 'relative' ? 'summary.md' : 'missing', file);
    const read = vi.spyOn(fs, 'readFileSync');
    const result = readArchiveSet(cwd).get('one');
    expect(result).toMatchObject({ ok: false, metadata: Buffer.from('status: verified') });
    expect(read.mock.calls.map(([name]) => name)).not.toContain(file);
    expect(() => requireArchiveInputs(dir)).toThrow(/proposal.md.*regular file/);
  });

  it('never trusts linked metadata or change directories', () => {
    fs.renameSync(path.join(dir, 'metadata.yaml'), path.join(dir, 'data'));
    fs.symlinkSync('data', path.join(dir, 'metadata.yaml'));
    fs.symlinkSync('one', path.join(dir, '../two'));
    const result = readArchiveInputs(dir);
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty('metadata');
    expect(readArchiveSet(cwd).get('two')?.ok).not.toBe(true);
  });
});
