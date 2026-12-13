import { defineConfig } from 'vitest/config';
import base from '../../vitest.config.js';

const mutations = {
  grading: {
    file: 'verify-grade',
    from: "if (failCount > 0) return 'C';",
    to: "if (failCount > 0) return 'A';",
  },
  routing: {
    file: 'status-router',
    from: "when: (c) => gradeBelowBar(c.facts.lastVerifyGrade),\n      code: 'VERIFY_GRADE_BELOW_BAR',\n      next: 'verify',\n      gates: () => [REVERIFY_GATE]",
    to: "when: () => false,\n      code: 'VERIFY_GRADE_BELOW_BAR',\n      next: 'verify',\n      gates: () => [REVERIFY_GATE]",
  },
  consumption: {
    file: 'escalation',
    from: 'grant_id: input.grant.grant_id, attempt_id: input.attempt_id,\n    });',
    to: 'grant_id: input.grant.grant_id, attempt_id: input.attempt_id,\n    });\n    records.push(records[0]);',
  },
};

const name = process.env.WORKFLOW_MUTANT ?? 'original';
if (name !== 'original' && !Object.hasOwn(mutations, name)) throw new Error(`Unknown mutation: ${name}`);

export default defineConfig({
  ...base,
  plugins: [{
    name: 'workflow-mutants',
    enforce: 'pre',
    transform(source, id) {
      if (name === 'original') return;
      const { file, from, to } = mutations[name as keyof typeof mutations];
      if (!id.endsWith('/src/lib/' + file + '.ts')) return;
      const text = source.replaceAll('\r\n', '\n');
      if (text.split(from).length !== 2) throw new Error(`Expected one match in ${file}`);
      const changed = text.replace(from, to);
      if (changed === text) throw new Error('Mutation did not apply');
      process.stderr.write(`Applied workflow mutant ${name}\n`);
      return changed;
    },
  }],
});
