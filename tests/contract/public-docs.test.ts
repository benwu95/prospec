import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { collectMarkdownLinks } from '../../src/lib/drift-sources.js';
import { withoutFencedBlocks } from '../../src/lib/markdown-fences.js';

// REQ-TEMPLATES-230: the root READMEs are a concise entry; detailed docs live
// under docs/ as English / Traditional Chinese pairs, listed by each
// language's index, and every repo-internal link reads the same on GitHub and
// in a local checkout.
const root = path.resolve(import.meta.dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const ROOT_READMES = ['README.md', 'README.zh-TW.md'];
const README_LINE_CEILING = 200;
const ZH = '.zh-TW.md';

function docsPages(): string[] {
  return (fs.readdirSync(path.join(root, 'docs'), { recursive: true }) as string[])
    .map((p) => `docs/${p.replace(/\\/g, '/')}`)
    .filter((p) => p.endsWith('.md'))
    .sort();
}
const englishPages = () => docsPages().filter((p) => !p.endsWith(ZH));
const twinOf = (page: string) => page.replace(/\.md$/, ZH);

const visibleLines = (text: string) => withoutFencedBlocks(text.split('\n'));
const headingLevels = (text: string) =>
  visibleLines(text).flatMap((l) => /^(#{1,6})\s/.exec(l)?.[1]?.length ?? []);

/** GitHub's heading anchor: lowercase, drop everything but letters, marks, numbers, spaces, `-` and `_`, spaces → `-`. */
function slug(heading: string): string {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N} _-]/gu, '')
    .replace(/ /g, '-');
}
function anchorsOf(rel: string): Set<string> {
  const seen = new Map<string, number>();
  const anchors = new Set<string>();
  for (const line of visibleLines(read(rel))) {
    const text = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)?.[1];
    if (text === undefined) continue;
    const base = slug(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    anchors.add(n === 0 ? base : `${base}-${n}`);
  }
  return anchors;
}

/** True when every segment of `rel` exists with exactly this spelling — a case-insensitive filesystem must not hide a wrong-case link. */
function existsExactCase(rel: string): boolean {
  let dir = root;
  for (const segment of rel.split('/')) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory() || !fs.readdirSync(dir).includes(segment)) return false;
    dir = path.join(dir, segment);
  }
  return true;
}

interface Link { source: string; line: number; target: string }
/** Every `](target)` outside code — including the outer link of a badge image, which the drift engine's pattern does not capture. */
function linksIn(rel: string): Link[] {
  const links: Link[] = [];
  visibleLines(read(rel)).forEach((text, i) => {
    const code = text.replace(/`[^`]*`/g, '');
    for (const m of code.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      links.push({ source: rel, line: i + 1, target: m[1]! });
    }
  });
  return links;
}
const linkedFiles = () => [...ROOT_READMES, 'CONTRIBUTING.md', ...docsPages()];
const REPO_BLOB = /^https?:\/\/github\.com\/benwu95\/prospec\/(?:blob|tree)\//;

describe('public docs structure', () => {
  it.each(ROOT_READMES)('%s stays a concise entry page', (readme) => {
    const lines = (read(readme).match(/\n/g) ?? []).length;
    expect(lines, `${readme} has ${lines} lines`).toBeLessThanOrEqual(README_LINE_CEILING);
  });

  it('docs/ holds at least one English page', () => {
    expect(englishPages().length).toBeGreaterThan(0);
  });

  it('every English docs page has a Traditional Chinese twin with the same heading structure', () => {
    for (const page of englishPages()) {
      const twin = twinOf(page);
      expect(fs.existsSync(path.join(root, twin)), `${page} lacks ${twin}`).toBe(true);
      expect(headingLevels(read(twin)), `${twin} heading levels`).toEqual(headingLevels(read(page)));
    }
  });

  it('every Traditional Chinese docs page has an English original', () => {
    const pages = new Set(docsPages());
    const orphans = docsPages()
      .filter((p) => p.endsWith(ZH))
      .map((p) => [p, p.slice(0, -ZH.length) + '.md'] as const)
      .filter(([, original]) => !pages.has(original))
      .map(([p, original]) => `${p} lacks ${original}`);
    expect(orphans).toEqual([]);
  });

  it.each([
    ['docs/README.md', (p: string) => !p.endsWith(ZH)],
    [`docs/README${ZH}`, (p: string) => p.endsWith(ZH)],
  ])('%s lists every other page in its language', (index, inLanguage) => {
    const listed = new Set(
      linksIn(index)
        .map((l) => l.target.split('#')[0]!)
        .filter((t) => t !== '')
        .map((t) => path.posix.normalize(path.posix.join('docs', t))),
    );
    const expected = docsPages().filter((p) => inLanguage(p) && p !== index);
    expect(expected.filter((p) => !listed.has(p)), `${index} misses`).toEqual([]);
  });
});

describe('public docs links', () => {
  it('every relative link target exists', () => {
    const scanned = new Set(linkedFiles());
    const missing = collectMarkdownLinks(['.'], root).links
      .filter((l) => scanned.has(l.source_path) && !l.exists)
      .map((l) => `${l.source_path}:${l.line} → ${l.raw_target}`);
    expect(missing).toEqual([]);
  });

  it('every repo-internal link is file-relative, exact-case, and its anchor resolves', () => {
    const problems: string[] = [];
    for (const file of linkedFiles()) {
      for (const { source, line, target } of linksIn(file)) {
        const at = `${source}:${line} → ${target}`;
        if (REPO_BLOB.test(target)) { problems.push(`${at} (repo URL; use a relative path)`); continue; }
        if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
        if (target.startsWith('/')) { problems.push(`${at} (root-absolute path)`); continue; }
        const [pathPart, anchor] = target.split('#') as [string, string | undefined];
        const rel = pathPart === '' ? source : path.posix.normalize(path.posix.join(path.posix.dirname(source), decodeURI(pathPart)));
        if (rel.startsWith('..')) continue;
        if (!existsExactCase(rel)) { problems.push(`${at} (no file with this exact path)`); continue; }
        if (anchor !== undefined && rel.endsWith('.md') && !anchorsOf(rel).has(decodeURIComponent(anchor))) {
          problems.push(`${at} (no heading anchor)`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('every landing-page link into the repository targets an existing file', () => {
    const urls = [...read('docs/index.html').matchAll(/https:\/\/github\.com\/benwu95\/prospec\/blob\/main\/([^"'#?\s<]+)/g)];
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.map((m) => m[1]!).filter((rel) => !existsExactCase(rel))).toEqual([]);
  });
});

/** The lines of `rel` from the heading matching `heading` up to the next heading of the same or higher level. */
function sectionOf(rel: string, heading: RegExp): string {
  const lines = read(rel).split('\n');
  const start = lines.findIndex((l) => heading.test(l));
  expect(start, `${rel}: no heading matching ${heading}`).toBeGreaterThanOrEqual(0);
  const level = /^(#+)/.exec(lines[start]!)![1]!.length;
  const end = lines.findIndex((l, i) => i > start && new RegExp(`^#{1,${level}}\\s`).test(l));
  const body = lines.slice(start + 1, end === -1 ? undefined : end).join('\n');
  expect(body.trim(), `${rel}: empty section ${heading}`).not.toBe('');
  return body;
}

// REQ-SETUP-026: every public entry point states the git requirement, in both languages.
describe('public docs git prerequisite', () => {
  it.each([
    ['README.md', /^### Prerequisites$/, ['installed', 'git work tree', 'subdirectory']],
    ['README.zh-TW.md', /^### 前置需求$/, ['已安裝', 'git work tree', '子目錄']],
  ])('%s lists git with both conditions among the prerequisites', (readme, heading, conditions) => {
    const bullets = sectionOf(readme, heading).split('\n').filter((l) => l.startsWith('- '));
    const git = bullets.filter((l) => l.startsWith('- **git**'));
    expect(git, `${readme} git bullet`).toHaveLength(1);
    for (const condition of conditions) expect(git[0], `${readme}: ${condition}`).toContain(condition);
  });

  it.each(['docs/getting-started.md', 'docs/getting-started.zh-TW.md'])(
    '%s runs git init before prospec quickstart in the greenfield walkthrough',
    (page) => {
      const lines = read(page).split('\n');
      const mkdir = lines.indexOf('mkdir my-project && cd my-project');
      expect(mkdir, `${page} greenfield block`).toBeGreaterThanOrEqual(0);
      expect(lines[mkdir + 1]).toMatch(/^git init\s/);
      expect(lines[mkdir + 2]).toMatch(/^prospec quickstart\s/);
    },
  );

  it.each([
    ['docs/guides/upgrading.md', /^## Upgrade to 2\.11\.0$/],
    ['docs/guides/upgrading.zh-TW.md', /^## 升級至 2\.11\.0$/],
  ])('%s names the refusal and the remedy for each cause', (page, heading) => {
    const section = sectionOf(page, heading);
    for (const cause of ['git was not found on PATH', 'is not inside a git work tree', 'git cannot run']) {
      expect(section, `${page}: ${cause}`).toContain(cause);
    }
    const remedy = section.split('\n').filter((l) => l.startsWith('- *… is not inside a git work tree*'));
    expect(remedy, `${page} not-work-tree remedy`).toHaveLength(1);
    expect(remedy[0]).toContain('`git init`');
    expect(section).toContain('`git add`');
    expect(section).toContain('git index');
    expect(section).toContain('`git --version`');
  });

  it.each([
    ['docs/reference/cli-reference.md', /^## CLI Commands$/],
    ['docs/reference/cli-reference.zh-TW.md', /^## CLI 命令$/],
  ])('%s states the requirement before the command list and on quickstart', (page, heading) => {
    const intro = sectionOf(page, heading).split(/^### /m)[0]!;
    expect(intro, `${page} intro`).toContain('git work tree');
    const quickstart = sectionOf(page, /^### (Infrastructure Commands|基礎設施命令)/)
      .split('\n\n')
      .find((block) => block.startsWith('- **`prospec quickstart [options]`**'));
    expect(quickstart, `${page} quickstart breakdown`).toMatch(/git repository/);
  });

  it('the project site says to bootstrap inside a git repository in both languages', () => {
    const html = read('docs/index.html');
    const i18n = read('docs/i18n.js');
    const en = /data-i18n="quickstart\.s2\.p">([^<]*(?:<[^/][^>]*>[^<]*<\/[^>]+>[^<]*)*)<\/p>/.exec(html)?.[1];
    const zh = /'quickstart\.s2\.p': '([^']*)'/.exec(i18n)?.[1];
    expect(en).toContain('git repository');
    expect(zh).toContain('git repository');
  });
});

describe('public docs knowledge-size ratchet', () => {
  it.each([
    ['docs/reference/configuration.md', 'a shared 30-second', 're-run inside a readable git work tree'],
    ['docs/reference/configuration.zh-TW.md', '共用 30 秒', '在可讀取的 git 工作樹內重跑'],
  ])('%s documents the timeout, batch requirement and environment remedy in the ratchet guidance', (page, deadline, remedy) => {
    const paragraphs = read(page).split(/\n\s*\n/);
    const anchor = paragraphs.findIndex((paragraph) => paragraph.includes('| `knowledge.size_ratchet.base` |'));
    expect(anchor).toBeGreaterThanOrEqual(0);
    const nextHeading = paragraphs.findIndex((paragraph, index) => index > anchor && /^#{1,6} /.test(paragraph));
    expect(nextHeading).toBeGreaterThan(anchor);
    const settings = paragraphs.slice(anchor + 1, nextHeading);
    expect(settings.some((paragraph) => paragraph.includes(remedy))).toBe(true);
    expect(settings.filter((paragraph) => paragraph.includes(deadline))).toEqual([
      expect.stringMatching(/`-Z`[^.]*Git 2\.42/),
    ]);
  });
});

describe('public docs artifact path range', () => {
  it.each([
    ['docs/reference/cli-reference.md', /^- \*\*`prospec upgrade \[--cwd <dir>\]`\*\*/, 'reported for deletion'],
    ['docs/reference/cli-reference.zh-TW.md', /^- \*\*`prospec upgrade \[--cwd <dir>\]`\*\*/, '提示刪除'],
  ])('%s states the knowledge.base_path stop and the deletion hint in prospec upgrade', (page, heading, hint) => {
    const lines = read(page).split('\n');
    const start = lines.findIndex((l) => heading.test(l));
    expect(start, `${page} prospec upgrade entry`).toBeGreaterThanOrEqual(0);
    const end = lines.findIndex((l, i) => i > start && /^- \*\*`prospec /.test(l));
    const entry = lines.slice(start, end).join('\n');
    const stop = entry.split('\n').filter((l) => l.includes('`knowledge.base_path`'));
    expect(stop, `${page} knowledge.base_path behavior line`).toHaveLength(1);
    expect(stop[0]).toContain('`{paths.base_dir}/ai-knowledge`');
    expect(stop[0]).toContain('`prospec upgrade`');
    expect(stop[0]).toContain(hint);
  });

  const rowOf = (page: string, field: string) =>
    read(page).split('\n').filter((line) => line.startsWith(`| \`${field}\` |`));

  it.each([
    ['docs/reference/configuration.md', 'single directory name beside `.prospec.yaml`', 'no longer configurable'],
    ['docs/reference/configuration.zh-TW.md', '`.prospec.yaml` 旁的單層目錄名稱', '不可再設定'],
  ])('%s states the base_dir range, the symlink rule and that knowledge.base_path is fixed', (page, baseRange, fixed) => {
    const base = rowOf(page, 'paths.base_dir');
    const knowledge = rowOf(page, 'knowledge.base_path');
    expect(base, `${page} paths.base_dir row`).toHaveLength(1);
    expect(knowledge, `${page} knowledge.base_path row`).toHaveLength(1);
    expect(base[0]).toContain(baseRange);
    for (const dir of ['`{paths.base_dir}/specs`', '`{paths.base_dir}/ai-knowledge`']) expect(base[0]).toContain(dir);
    expect(base[0]).toMatch(/symlink/);
    expect(knowledge[0]).toContain(fixed);
    expect(knowledge[0]).toContain('`{paths.base_dir}/ai-knowledge`');
  });

  it.each([
    ['docs/reference/cli-reference.md', '**Grouping**'],
    ['docs/reference/cli-reference.zh-TW.md', '**分組**'],
  ])('%s attributes auto-draft targets through paths.base_dir only', (page, label) => {
    const line = read(page).split('\n').filter((l) => l.includes(label));
    expect(line, `${page} auto-draft grouping line`).toHaveLength(1);
    expect(line[0]).toContain('`paths.base_dir`');
    expect(line[0]).not.toContain('knowledge.base_path');
  });

  it.each([
    ['docs/guides/upgrading.md', /^## Upgrade to 2\.11\.0$/],
    ['docs/guides/upgrading.zh-TW.md', /^## 升級至 2\.11\.0$/],
  ])('%s names the breaking change and how to move an out-of-range directory', (page, heading) => {
    const lines = sectionOf(page, heading).split('\n');
    const start = lines.findIndex((l) => /^\*\*Breaking(:|：)\*\* `paths\.base_dir` (is now confined|現在限定)/.test(l));
    expect(start, `${page} breaking paragraph`).toBeGreaterThanOrEqual(0);
    const end = lines.findIndex((l, i) => i > start && /^`prospec init`/.test(l));
    expect(end, `${page} end of the path-range block`).toBeGreaterThan(start);
    const block = lines.slice(start, end + 1);
    expect(block[0]).toContain('Config validation failed');
    expect(block[0]).toContain('`{paths.base_dir}/ai-knowledge`');
    const causes = block.filter((l) => l.startsWith('- '));
    expect(causes.map((l) => /`paths\.base_dir`|`knowledge\.base_path`/.exec(l)?.[0])).toEqual(['`paths.base_dir`', '`knowledge.base_path`', '`paths.base_dir`']);
    expect(causes[2]).toMatch(/symlink/);
    for (const dir of ['`{paths.base_dir}/specs`', '`{paths.base_dir}/ai-knowledge`']) expect(causes[2]).toContain(dir);
    const steps = block.filter((l) => /^\d+\. /.test(l));
    expect(steps).toHaveLength(4);
    expect(steps[0]).toContain('`paths.base_dir`');
    expect(steps[1]).toMatch(/symlink/);
    expect(steps[2]).toContain('`knowledge.base_path`');
    expect(steps[2]).toContain('`{paths.base_dir}/ai-knowledge`');
    expect(steps[2]).toContain('`prospec upgrade`');
    expect(steps[3]).toContain('`prospec upgrade`');
  });
});

// REQ-DOCS-003: both CLI references describe the status `context:` line and the routes that print it.
describe('public docs status context line', () => {
  const statusEntry = (page: string): string[] => {
    const lines = read(page).split('\n');
    const start = lines.findIndex((l) => l === '- **`prospec status`**');
    expect(start, `${page} prospec status entry`).toBeGreaterThanOrEqual(0);
    const end = lines.findIndex((l, i) => i > start && /^- \*\*`prospec /.test(l));
    expect(end, `${page} end of the prospec status entry`).toBeGreaterThan(start);
    return lines.slice(start + 1, end).filter((l) => /^\s+- /.test(l));
  };
  /** The bullet whose first inline code span is the output label it documents. */
  const bulletIndex = (bullets: string[], label: string): number => {
    const found = bullets.flatMap((bullet, index) => (/`([^`]+)`/.exec(bullet)?.[1] === label ? [index] : []));
    expect(found, `one bullet documents ${label}`).toHaveLength(1);
    return found[0]!;
  };
  const expectStatements = (bullet: string, statements: RegExp[]): void => {
    for (const statement of statements) expect(bullet, `${statement}`).toMatch(statement);
  };

  it.each([
    [
      'docs/reference/cli-reference.md',
      [/`next` is not null/, /starts from the status output and the change's artifacts/, /a new context is preferred when moving on from another station/, /Absent when `next` is null/, /`--json` carries no field for it/],
    ],
    [
      'docs/reference/cli-reference.zh-TW.md',
      [/`next` 不為 null/, /從 status 輸出與變更的 artifacts 開始/, /從另一站過來時建議在新的 context 進行/, /`next` 為 null[^。]*時不輸出/, /`--json` 沒有對應欄位/],
    ],
  ])('%s describes the context: line between the fallback: and read: bullets', (page, statements) => {
    const bullets = statusEntry(page);
    const context = bulletIndex(bullets, 'context:');
    expect(context).toBeGreaterThan(bulletIndex(bullets, 'fallback:'));
    expect(context).toBeLessThan(bulletIndex(bullets, 'read:'));
    const bullet = bullets[context]!;
    expectStatements(bullet, statements);
    for (const statement of statements) {
      const mutated = bullet.replace(statement, '');
      expect(mutated, `${page}: removing ${statement} must apply`).not.toBe(bullet);
      expect(() => expectStatements(mutated, statements)).toThrow();
    }
  });
});

describe('public docs late-capture grading boundary', () => {
  it.each([
    ['docs/reference/cli-reference.md', [
      /repository-wide/, /affected or uncertain/, /unrelated gaps are advisories/,
      /valid context/, /every requirement in a nonempty set/, /caps S at A without spending a WARN/,
    ]],
    ['docs/reference/cli-reference.zh-TW.md', [
      /整個儲存庫/, /受影響或範圍不明/, /無關的缺口列為 advisory/,
      /有效的 context/, /非空的需求集合已逐項判定/, /最高為 A，且不占 WARN 額度/,
    ]],
  ])('%s pins Verify disclosure and the independent cap', (page, phrases) => {
    const check = (text: string) => {
      const record = text.split(/^- \*\*`prospec verify record /m)[1]?.split(/^(?:- \*\*`prospec |#)/m)[0] ?? '';
      const disclosure = record.split('\n').filter(line => /^ {2}- .*`advisories`/.test(line));
      expect(disclosure).toHaveLength(1);
      for (const term of ['CLI', '`quality_log`', '`verify.md`', '`--warning`']) expect(disclosure[0]).toContain(term);
      for (const phrase of [...phrases, /standard\/full/, /related_modules/, /delta-spec\.md/]) expect(record).toMatch(phrase);
    };
    const text = read(page);
    check(text);
    const moved = text.replace(/^ {2}- .*?`advisories`.*$/m, line => '- **`prospec next`**\n' + line);
    expect(() => check(moved)).toThrow();
    for (const phrase of phrases) expect(() => check(text.replace(phrase, ''))).toThrow();
  });

  const amendBullet = (page: string): string => {
    const lines = read(page).split('\n');
    const start = lines.findIndex((l) => l.startsWith('- **`prospec change story'));
    expect(start, `${page} prospec change story entry`).toBeGreaterThanOrEqual(0);
    const end = lines.findIndex((l, i) => i > start && /^- \*\*`prospec /.test(l));
    expect(end, `${page} end of the prospec change story entry`).toBeGreaterThan(start);
    const found = lines.slice(start + 1, end).filter((l) => /^\s+- `--amend-scenarios`/.test(l));
    expect(found, `${page}: one --amend-scenarios bullet`).toHaveLength(1);
    return found[0]!;
  };
  const expectStatements = (bullet: string, statements: RegExp[]): void => {
    for (const statement of statements) expect(bullet, `${statement}`).toMatch(statement);
  };

  it.each([
    [
      'docs/reference/cli-reference.md',
      [/Verify uses the current revision’s `captured_status` from `tasks` onward/, /`origin` records only whether capture happened at `story`/],
    ],
    [
      'docs/reference/cli-reference.zh-TW.md',
      [/Verify 依目前修訂的 `captured_status` 判斷，從 `tasks` 起算晚補/, /`origin` 只記錄是否在 `story` 擷取/],
    ],
  ])('%s states the timing boundary and what origin records', (page, statements) => {
    const bullet = amendBullet(page);
    expectStatements(bullet, statements);
    for (const statement of statements) {
      const mutated = bullet.replace(statement, '');
      expect(mutated, `${page}: removing ${statement} must apply`).not.toBe(bullet);
      expect(() => expectStatements(mutated, statements)).toThrow();
    }
  });
});
