import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { validateBackfillDraft, type BackfillDraftFacts } from './artifact-validators.js';
import { isSafeResourceName, resolveContainedTarget } from './knowledge-reader.js';

export interface BackfillDraft {
  bytes: Buffer;
  facts: BackfillDraftFacts;
}

export function inspectBackfillDraft(cwd: string, name: string): BackfillDraft | null {
  if (!isSafeResourceName(name)) return null;
  const root = path.join(cwd, '.prospec');
  const changes = path.join(root, 'changes');
  const dir = path.join(changes, name);
  const file = path.join(dir, 'backfill-draft.md');
  try {
    if (![root, changes, dir].every(part => lstatSync(part).isDirectory())) return null;
    const entries = readdirSync(dir);
    if (entries.length !== 1 || entries[0] !== 'backfill-draft.md') return null;
    if (!lstatSync(file).isFile() || !resolveContainedTarget(file, cwd, { read: true }).ok) return null;
    const bytes = readFileSync(file);
    const { ok, facts } = validateBackfillDraft(bytes.toString('utf8'));
    return ok ? { bytes, facts } : null;
  } catch {
    return null;
  }
}
