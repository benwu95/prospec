import fs from 'node:fs';
import path from 'node:path';
import { PrerequisiteError, ScanError } from '../types/errors.js';
import { isContainedPath } from './knowledge-reader.js';

const coreFiles = ['metadata.yaml', 'proposal.md', 'delta-spec.md', 'tasks.md'] as const;
type ArchiveFile = typeof coreFiles[number];
export type ArchiveInputs = Readonly<Partial<Record<ArchiveFile, Buffer>>>;
export type ArchiveRead =
  | { ok: true; inputs: ArchiveInputs }
  | { ok: false; reason: string; metadata?: Buffer };
export type ArchiveInputSet = ReadonlyMap<string, ArchiveRead>;

// Keep raw bytes for the delta fingerprint and pre-transfer comparison. Only a
// genuinely absent entry may be treated as optional by a scale-specific gate.
export function readArchiveInputs(dir: string): ArchiveRead {
  const inputs: Partial<Record<ArchiveFile, Buffer>> = {};
  let file = dir;
  try {
    if (!fs.lstatSync(dir).isDirectory()) return { ok: false, reason: `Unsafe change directory ${dir} — restore a directory` };
    for (const name of coreFiles) {
      file = path.join(dir, name);
      const entry = fs.lstatSync(file, { throwIfNoEntry: false });
      if (!entry) continue;
      if (!entry.isFile()) throw new Error('not a regular file');
      inputs[name] = fs.readFileSync(file);
    }
    return { ok: true, inputs };
  } catch (error) {
    const reason = `Unsafe archive input ${file}: ${error instanceof Error ? error.message : String(error)} — restore a readable regular file`;
    const metadata = inputs['metadata.yaml'];
    return metadata ? { ok: false, reason, metadata } : { ok: false, reason };
  }
}

export function requireArchiveInputs(dir: string): ArchiveInputs {
  const result = readArchiveInputs(dir);
  if (!result.ok) throw new PrerequisiteError(result.reason, 'Check archive inputs and retry');
  return result.inputs;
}

export function readArchiveSet(cwd: string): ArchiveInputSet {
  const root = path.resolve(cwd, '.prospec/changes');
  if (!fs.existsSync(root)) return new Map();
  if (!isContainedPath(root, cwd)) throw new ScanError(root, 'Unsafe changes directory outside the project');
  try {
    return new Map(fs.readdirSync(root).map(name => [name, readArchiveInputs(path.join(root, name))]));
  } catch (error) {
    throw new ScanError(root, error instanceof Error ? error.message : String(error));
  }
}

function sameBytes(a?: Buffer, b?: Buffer): boolean {
  return a && b ? a.equals(b) : a === b;
}

export function sameArchiveInputs(a: ArchiveInputs, b: ArchiveInputs): boolean {
  return coreFiles.every(name => sameBytes(a[name], b[name]));
}

export function archiveInputsUnchanged(dir: string, before: ArchiveInputs): boolean {
  const current = readArchiveInputs(dir);
  return current.ok && sameArchiveInputs(before, current.inputs);
}

export function acceptedInputs(set: ArchiveInputSet, name: string): ArchiveInputs | undefined {
  const entry = set.get(name);
  return entry?.ok ? entry.inputs : undefined;
}

// undefined delegates unrelated paths to the normal filesystem reader. null
// means an unavailable archive input and must never fall back to a disk read.
export function archiveFileAt(set: ArchiveInputSet, relative: string): Buffer | null | undefined {
  const [root, changes, name, file, extra] = relative.split('/');
  if (root !== '.prospec' || changes !== 'changes' || !name) return undefined;
  const inputs = acceptedInputs(set, name);
  if (!inputs) return null;
  if (extra !== undefined || !coreFiles.includes(file as ArchiveFile)) return undefined;
  return inputs[file as ArchiveFile] ?? null;
}

export function archiveSetUnchanged(cwd: string, before: ArchiveInputSet): boolean {
  const now = readArchiveSet(cwd);
  if (before.size !== now.size) return false;
  for (const [name, old] of before) {
    const current = now.get(name);
    if (!current) return false;
    if (old.ok) {
      if (!current.ok || !sameArchiveInputs(current.inputs, old.inputs)) return false;
    } else if (current.ok || current.reason !== old.reason || !sameBytes(current.metadata, old.metadata)) return false;
  }
  return true;
}
