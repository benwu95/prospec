import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ProspecConfig } from '../types/config.js';

type ManifestReader = (file: string) => Buffer | undefined;

function readManifest(cwd: string, file: string, read?: ManifestReader): string | undefined {
  if (read) return read(file)?.toString('utf8');
  try {
    const filename = path.resolve(cwd, file);
    if (fs.statSync(filename).isFile()) return fs.readFileSync(filename, 'utf8');
  } catch {
    return undefined;
  }
}

/**
 * Check if package.json in cwd declares a non-empty test script.
 */
export function hasPackageJsonTestScript(cwd: string, read?: ManifestReader): boolean {
  const raw = readManifest(cwd, 'package.json', read);
  if (raw === undefined) return false;
  try {
    const pkg: unknown = JSON.parse(raw);
    if (typeof pkg !== 'object' || pkg === null) return false;
    const scripts = (pkg as { scripts?: unknown }).scripts;
    if (typeof scripts !== 'object' || scripts === null) return false;
    const test = (scripts as { test?: unknown }).test;
    return typeof test === 'string' && test.trim().length > 0;
  } catch {
    return false;
  }
}

/**
 * Check if a Makefile contains a test target.
 */
function hasMakefileTestTarget(cwd: string, read?: ManifestReader): boolean {
  return ['Makefile', 'makefile'].some(file => /^test\s*:/m.test(readManifest(cwd, file, read) ?? ''));
}

/**
 * Dynamically detect standard test commands across various programming ecosystems.
 */
export function detectTestCommand(cwd: string, read?: ManifestReader): string | null {
  function fileExists(file: string): boolean {
    if (read) return read(file) !== undefined;
    try {
      return fs.statSync(path.resolve(cwd, file)).isFile();
    } catch {
      return false;
    }
  }

  // 1. Rust ecosystem
  if (fileExists('Cargo.toml')) {
    return 'cargo test';
  }

  // 2. Python ecosystem
  if (fileExists('poetry.lock')) {
    return 'poetry run pytest';
  }
  if (fileExists('pdm.lock')) {
    return 'pdm run pytest';
  }
  if (fileExists('uv.lock')) {
    return 'uv run pytest';
  }
  if (
    fileExists('pytest.ini') ||
    fileExists('pyproject.toml') ||
    fileExists('setup.py') ||
    fileExists('requirements.txt')
  ) {
    return 'pytest';
  }

  // 3. Go ecosystem
  if (fileExists('go.mod')) {
    return 'go test ./...';
  }

  // 4. Node.js / JavaScript / TypeScript ecosystem
  if (hasPackageJsonTestScript(cwd, read)) {
    if (fileExists('pnpm-lock.yaml')) return 'pnpm test';
    if (fileExists('yarn.lock')) return 'yarn test';
    if (fileExists('bun.lockb') || fileExists('bun.lock')) return 'bun test';
    return 'npm test';
  }

  // 5. Generic Makefile
  if (hasMakefileTestTarget(cwd, read)) {
    return 'make test';
  }

  return null;
}

/**
 * Canonical test command resolution for projects:
 * 1. Declared `tech_stack.test_command` in .prospec.yaml takes highest precedence.
 * 2. Package manager fallback if `package.json` test script is present.
 * 3. Dynamic multi-language detection across ecosystem manifests.
 */
export function resolveProjectTestCommand(
  config: ProspecConfig,
  cwd: string,
  read?: ManifestReader,
): string | null {
  const declared = config.tech_stack?.test_command?.trim();
  if (declared !== undefined && declared.length > 0) return declared;

  const pm = config.tech_stack?.package_manager?.trim();
  if (pm !== undefined && pm.length > 0 && hasPackageJsonTestScript(cwd, read)) {
    return `${pm} test`;
  }

  return detectTestCommand(cwd, read);
}
