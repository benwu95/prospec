/**
 * Contract: tests reach Handlebars only through `lib/template.ts` (REQ-TESTS-180).
 *
 * `lib/template.ts` registers its built-in partials lazily, on the first render.
 * A test that imported `handlebars` and compiled a template source itself
 * therefore passed only when an earlier test in the same file had already
 * rendered — run alone under `-t` it failed with "The partial … could not be
 * found" (issue #537). `renderTemplateSource` registers before it compiles, and
 * this contract keeps the shared instance out of `tests/` so the shape cannot
 * come back.
 *
 * The detector is AST-based and keyed on a string literal that is a package
 * specifier for `handlebars` — not on the spelling `Handlebars.compile`, and not
 * on how the loader is spelled: a renamed import, a `registerPartial` on the
 * shared instance and a `createRequire(…)('handlebars')` are all the same order
 * dependency. It is a static check: a file path into `node_modules` or a
 * specifier assembled at run time is out of its reach. Every detector below has a
 * control that feeds it the shape it exists to catch — a negative assertion
 * whose detector has never fired is indistinguishable from no assertion (PB-001).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const TESTS = path.join(REPO_ROOT, 'tests');

/**
 * Files that may name the module, because the instance they use is their own:
 * `Handlebars.create()` shares no partial or helper registry with
 * `lib/template.ts`, so nothing another test rendered can leak in. Each entry
 * is held to `create` alone on its binding (see `sharedInstanceUses`).
 */
const ISOLATED_INSTANCE_FILES = ['tests/unit/services/knowledge-update.service.test.ts'];

/**
 * A package specifier for `handlebars`: the bare name or a subpath of it. Every
 * such specifier is refused without asking which instance it resolves to —
 * `handlebars/runtime`, for one, is an instance of its own. A regex literal on
 * purpose: this file has to spell the name to detect it, and must not itself
 * hold a string literal that names the package.
 */
const HANDLEBARS_SPECIFIER = /^handlebars(?:\/|$)/;

type NamingLiteral = ts.StringLiteral | ts.NoSubstitutionTemplateLiteral;

function isNamingLiteral(node: ts.Node): node is NamingLiteral {
  return (
    (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
    HANDLEBARS_SPECIFIER.test(node.text)
  );
}

/**
 * `expect(…).toContain('handlebars')` and its chained forms (`.not`, `.resolves`):
 * a value an assertion compares. The one place the name may appear as a string,
 * because a matcher loads nothing.
 */
function isMatcherArgument(literal: NamingLiteral): boolean {
  const call = literal.parent;
  if (!ts.isCallExpression(call) || !call.arguments.some((argument) => argument === literal)) return false;
  let target: ts.Expression = call.expression;
  if (!ts.isPropertyAccessExpression(target)) return false;
  while (ts.isPropertyAccessExpression(target)) target = target.expression;
  return ts.isCallExpression(target) && ts.isIdentifier(target.expression) && target.expression.text === 'expect';
}

/** `import(…)`, `require(…)` and every `vi.*(…)` module call (`importActual`, `mock`, `doMock`, …). */
function isModuleCall(node: ts.CallExpression): boolean {
  const callee = node.expression;
  if (callee.kind === ts.SyntaxKind.ImportKeyword) return true;
  if (ts.isIdentifier(callee)) return callee.text === 'require';
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === 'vi'
  );
}

/**
 * The load a naming literal is the specifier of, when its position is one this
 * file can classify. `undefined` is not "harmless": the literal still counts as
 * a use (`handlebarsUses`), it just cannot be followed to a binding.
 */
function loadOf(literal: NamingLiteral): ts.Node | undefined {
  const parent = literal.parent;
  if ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) && parent.moduleSpecifier === literal) {
    return parent;
  }
  if (ts.isExternalModuleReference(parent) && ts.isImportEqualsDeclaration(parent.parent)) return parent.parent;
  if (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)) return parent.parent;
  if (ts.isCallExpression(parent) && parent.arguments[0] === literal && isModuleCall(parent)) return parent;
  return undefined;
}

function parse(source: string): ts.SourceFile {
  return ts.createSourceFile('probe.ts', source, ts.ScriptTarget.Latest, true);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

/**
 * Every string literal in `source` that names the `handlebars` package, as
 * `line: text`. Keyed on the literal, not on the call around it: a loader can be
 * spelled any way (`createRequire(import.meta.url)(…)`, a `require` held under
 * another name, a specifier parked in a variable first), so anything narrower
 * than "the name appears as a string" has a spelling that slips past it.
 */
function namingLiterals(file: ts.SourceFile): NamingLiteral[] {
  const literals: NamingLiteral[] = [];
  walk(file, (node) => {
    if (isNamingLiteral(node) && !isMatcherArgument(node)) literals.push(node);
  });
  return literals;
}

function handlebarsUses(source: string): string[] {
  const file = parse(source);
  return namingLiterals(file).map((literal) => {
    const line = file.getLineAndCharacterOfPosition(literal.getStart(file)).line + 1;
    return `${line}: ${literal.parent.getText(file).split('\n')[0]}`;
  });
}

/** Strip the wrappers that sit between a module call and the declaration holding its value. */
function unwrapped(node: ts.Node): ts.Node {
  let current = node;
  while (
    ts.isAwaitExpression(current.parent) ||
    ts.isParenthesizedExpression(current.parent) ||
    ts.isAsExpression(current.parent) ||
    ts.isNonNullExpression(current.parent)
  ) {
    current = current.parent;
  }
  return current;
}

function boundNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : boundNames(element.name),
  );
}

/**
 * How an isolated-instance file touches the module's runtime value: the
 * `.create()` accesses it is allowed, and everything else it does with the
 * binding. A binding is whatever a runtime load is assigned to — an import
 * clause, or a (destructured) `const` — plus every `const alias = binding`.
 * Anything but `binding.create` reaches the shared instance: `.compile`,
 * `.registerPartial`, passing the binding on, or using a load without binding it.
 */
function sharedInstanceUses(source: string): { creates: number; violations: string[] } {
  const file = parse(source);
  const names = new Set<string>();
  const declarations = new Set<ts.Node>();
  const violations: string[] = [];
  const at = (node: ts.Node) =>
    `${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}: ${node.getText(file).split('\n')[0]}`;

  for (const literal of namingLiterals(file)) {
    const node = loadOf(literal);
    if (node === undefined) {
      violations.push(at(literal.parent)); // a load this file cannot follow to a binding
      continue;
    }
    if (ts.isImportTypeNode(node)) continue; // a type position loads nothing
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (clause?.name) names.add(clause.name.text);
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) names.add(bindings.name.text);
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) names.add(element.name.text);
      }
      continue;
    }
    if (ts.isImportEqualsDeclaration(node)) {
      names.add(node.name.text);
      continue;
    }
    const holder = unwrapped(node).parent;
    if (ts.isCallExpression(node) && ts.isVariableDeclaration(holder)) {
      for (const name of boundNames(holder.name)) names.add(name);
      declarations.add(holder.name);
      continue;
    }
    violations.push(at(node)); // a re-export, or a load used without being bound
  }

  // `const alias = binding` — to a fixpoint, so an alias of an alias is followed too.
  for (let grew = true; grew; ) {
    grew = false;
    walk(file, (node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        ts.isIdentifier(node.initializer) &&
        names.has(node.initializer.text) &&
        !names.has(node.name.text)
      ) {
        names.add(node.name.text);
        grew = true;
      }
    });
  }

  let creates = 0;
  walk(file, (node) => {
    if (!ts.isIdentifier(node) || !names.has(node.text)) return;
    const parent = node.parent;
    // Where the name is introduced, or is itself a property / member name, it is not a use.
    if (ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isImportSpecifier(parent)) return;
    if (ts.isImportEqualsDeclaration(parent)) return;
    if (ts.isBindingElement(parent)) {
      let pattern: ts.Node = parent;
      while (ts.isBindingElement(pattern) || ts.isObjectBindingPattern(pattern) || ts.isArrayBindingPattern(pattern)) {
        if (declarations.has(pattern)) return;
        pattern = pattern.parent;
      }
    }
    if (ts.isVariableDeclaration(parent)) {
      if (parent.name === node) return; // declared here
      // `const alias = binding` was followed above. A PATTERN on the left is not an
      // alias: `const { compile } = binding` takes a property off the shared instance.
      if (parent.initializer === node && ts.isIdentifier(parent.name)) return;
    }
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) return;
    if (ts.isPropertyAssignment(parent) && parent.name === node) return;
    if (ts.isPropertyAccessExpression(parent) && parent.expression === node && parent.name.text === 'create') {
      creates += 1;
      return;
    }
    violations.push(at(parent));
  });

  return { creates, violations };
}

function tsFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : tsFiles(abs);
    return entry.isFile() && /\.[cm]?tsx?$/.test(entry.name) ? [abs] : [];
  });
}

const relative = (abs: string) => path.relative(REPO_ROOT, abs).replace(/\\/g, '/');
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf-8');

describe('tests reach Handlebars only through lib/template (REQ-TESTS-180)', () => {
  const files = tsFiles(TESTS).map(relative).sort();
  // Parsing every test file takes ~1s, and several times that under coverage
  // instrumentation on a loaded runner — past vitest's 5s default.
  const SCAN_TIMEOUT_MS = 60_000;

  it('scans the test tree, this file included', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files).toContain('tests/contract/template-entry-single-source.test.ts');
    expect(files).toContain('tests/contract/scoped-test-guidance.test.ts');
  });

  it('only the registered isolated-instance files name the handlebars module', () => {
    const naming = files.filter((file) => handlebarsUses(read(file)).length > 0);
    const registered = [...ISOLATED_INSTANCE_FILES].sort();
    expect({
      // A test file that names the module without being registered — render through
      // `renderTemplateSource` from `src/lib/template.ts` instead.
      unregistered: naming.filter((file) => !registered.includes(file)),
      // A registered file that no longer names it — drop it from the registry.
      stale: registered.filter((file) => !naming.includes(file)),
    }).toEqual({ unregistered: [], stale: [] });
  }, SCAN_TIMEOUT_MS);

  it.each(ISOLATED_INSTANCE_FILES)('%s touches its handlebars binding through create() alone', (file) => {
    const { creates, violations } = sharedInstanceUses(read(file));
    expect(violations).toEqual([]);
    // Registered for its isolated instance: without a `create()` the entry has no reason to exist.
    expect(creates).toBeGreaterThan(0);
  });
});

describe('the handlebars-module detector fires on every way to name it (REQ-TESTS-180)', () => {
  it.each([
    ['a default import', "import Handlebars from 'handlebars';"],
    ['a namespace import', "import * as hb from 'handlebars';"],
    ['a type-only import', "import type { HelperDelegate } from 'handlebars';"],
    ['a side-effect import', "import 'handlebars';"],
    ['a re-export', "export { default } from 'handlebars';"],
    ['an import-equals require', "import hb = require('handlebars');"],
    ['a dynamic import', "const hb = await import('handlebars');"],
    ['a require call', "const hb = require('handlebars');"],
    ['vi.importActual', "const { default: hb } = await vi.importActual<Shape>('handlebars');"],
    ['vi.mock with a factory', "vi.mock('handlebars', async (importOriginal) => importOriginal());"],
    ['vi.doMock', "vi.doMock('handlebars');"],
    ['vi.importMock', "const hb = await vi.importMock('handlebars');"],
    ['an import type', "type H = typeof import('handlebars');"],
    ['a template-literal specifier', 'const hb = await import(`handlebars`);'],
    ['the cjs build subpath', "import hb from 'handlebars/dist/cjs/handlebars.js';"],
    ['the lib subpath', "const hb = require('handlebars/lib/index.js');"],
    ['createRequire called in place', "const hb = createRequire(import.meta.url)('handlebars');"],
    ['a require held under another name', "const load = createRequire(import.meta.url);\nconst hb = load('handlebars');"],
    ['the specifier held in a variable', "const lib = 'handlebars';\nconst hb = await import(lib);"],
    ['the name handed to any other call', "vi.fn().mockReturnValue('handlebars');"],
    ['a matcher-shaped call that is not on expect', "loader.toContain('handlebars');"],
  ])('reports %s', (_shape, source) => {
    expect(handlebarsUses(source)).toHaveLength(1);
  });

  it.each([
    ['a matcher argument', "expect(loaded).toContain('handlebars');"],
    ['a negated matcher argument', "expect(result.heavy).not.toContain('handlebars');"],
    ['a name in prose', '// Handlebars renders an unset variable as the empty string'],
    ['a longer string that mentions the name', "const line = 'handlebars templates (58 .hbs files)';"],
    ['another package sharing the prefix', "import x from 'handlebars-helpers';"],
    ['the entry itself', "import { renderTemplateSource } from '../../src/lib/template.js';"],
  ])('stays silent on %s', (_shape, source) => {
    expect(handlebarsUses(source)).toEqual([]);
  });
});

describe('the create()-only check sees past destructuring and aliases (REQ-TESTS-180)', () => {
  const LOAD = "const { default: Handlebars } = await vi.importActual<Shape>('handlebars');";

  it('accepts an isolated instance, and compiling on that instance', () => {
    const result = sharedInstanceUses(`${LOAD}\nconst hb = Handlebars.create();\nhb.compile('x')({});`);
    expect(result).toEqual({ creates: 1, violations: [] });
  });

  it.each([
    ['compile on the shared binding', `${LOAD}\nHandlebars.compile('x')({});`],
    ['registerPartial on the shared binding', `${LOAD}\nHandlebars.registerPartial('p', 'x');`],
    ['compile through an alias', `${LOAD}\nconst H = Handlebars;\nH.compile('x');`],
    ['compile through an alias of an alias', `${LOAD}\nconst H = Handlebars;\nconst G = H;\nG.compile('x');`],
    ['the binding passed on', `${LOAD}\nuse(Handlebars);`],
    ['element access on the binding', `${LOAD}\nHandlebars['compile']('x');`],
    ['a static default import', "import Handlebars from 'handlebars';\nHandlebars.compile('x');"],
    ['a namespace binding', "const ns = await import('handlebars');\nns.default.compile('x');"],
    ['a load used without a binding', "(await vi.importActual<Shape>('handlebars')).default.compile('x');"],
    ['a re-export', "export { default } from 'handlebars';"],
    ['a property destructured off the binding', `${LOAD}\nconst { compile } = Handlebars;\ncompile('x');`],
    ['a renamed destructured property', `${LOAD}\nconst { registerPartial: reg } = Handlebars;\nreg('p', 'x');`],
    ['a property destructured off an alias', `${LOAD}\nconst H = Handlebars;\nconst { compile } = H;\ncompile('x');`],
    ['a load the detector cannot classify', "const hb = createRequire(import.meta.url)('handlebars');\nhb.create();"],
  ])('rejects %s', (_shape, source) => {
    expect(sharedInstanceUses(source).violations).not.toEqual([]);
  });

  it('does not mistake a same-named property for the binding', () => {
    const result = sharedInstanceUses(`${LOAD}\nconst hb = Handlebars.create();\nconst o = { Handlebars: 1 };\no.Handlebars;`);
    expect(result).toEqual({ creates: 1, violations: [] });
  });
});
