/**
 * `renderTemplateSource` (REQ-LIB-125) — the entry that compiles a template
 * SOURCE STRING with prospec's helpers and built-in partials.
 *
 * This file deliberately lives apart from `template.test.ts`: that file also
 * calls `renderTemplate()`, so which of its tests is the process's first render
 * depends on the run. Here no test calls `renderTemplate()`, so whichever test runs first —
 * alone under `-t` or in file order — is the process's first render and
 * exercises the lazy registration itself (issue #537).
 */
import { describe, it, expect } from 'vitest';
import { readTemplateSource, renderTemplateSource } from '../../../src/lib/template.js';
import { TemplateError } from '../../../src/types/errors.js';
import { renderStationReferenceSlot } from '../../../src/lib/skill-reference-map.js';

const NOTICE_PARTIAL = 'skills/_generated-notice.hbs';

describe('renderTemplateSource registers what it compiles against (REQ-LIB-125)', () => {
  it('expands a built-in partial with no earlier render in the process', () => {
    const notice = readTemplateSource(NOTICE_PARTIAL);
    expect(notice.trim()).not.toBe('');

    const rendered = renderTemplateSource('before\n{{> generated-notice}}after\n', {});

    expect(rendered).toBe(`before\n${notice}after\n`);
  });

  it('reaches a built-in helper with no earlier render in the process', () => {
    expect(renderTemplateSource('{{stationReferences "prospec-tasks" "startup-tasks-format"}}', {}))
      .toBe(renderStationReferenceSlot('prospec-tasks', 'startup-tasks-format'));
  });

  it('renders the same output on every call', () => {
    const source = '{{> generated-notice}}{{name}}';
    const first = renderTemplateSource(source, { name: 'x' });
    expect(renderTemplateSource(source, { name: 'x' })).toBe(first);
  });
});

describe('renderTemplateSource escaping (REQ-LIB-125)', () => {
  const MARKUP = '`<b>` & "q"';

  it('leaves a plain string unescaped when noEscape is omitted', () => {
    expect(renderTemplateSource('{{value}}', { value: MARKUP })).toBe(MARKUP);
  });

  it('HTML-escapes a plain string when noEscape is false', () => {
    const rendered = renderTemplateSource('{{value}}', { value: MARKUP }, { noEscape: false });
    expect(rendered).toBe('&#x60;&lt;b&gt;&#x60; &amp; &quot;q&quot;');
  });

  it('emits a SafeString helper result unescaped when noEscape is false', () => {
    const slot = renderStationReferenceSlot('prospec-tasks', 'startup-tasks-format');
    // The slot is markdown: it must contain what escaping would rewrite, or this proves nothing.
    expect(slot).toContain('`');

    const rendered = renderTemplateSource(
      '{{stationReferences "prospec-tasks" "startup-tasks-format"}}',
      {},
      { noEscape: false },
    );

    expect(rendered).toBe(slot);
  });
});

describe('renderTemplateSource errors (REQ-LIB-125)', () => {
  it('throws the Handlebars error as-is — there is no template path to name', () => {
    let caught: unknown;
    try {
      renderTemplateSource('{{> no-such-partial}}', {});
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(TemplateError);
    expect((caught as Error).message).toContain('no-such-partial');
  });
});
