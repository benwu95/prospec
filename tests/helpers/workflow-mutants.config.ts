import { defineConfig } from 'vitest/config';
import { grading } from './grading-mutant.js';
import base from '../../vitest.config.js';

const mutations = {
  grading,
  planGuidance: {
    file: 'bundled-templates',
    from: 'Direct entry enforces the same direction and verification gates.',
    to: 'Direct entry skips direction checks.',
  },
  planPause: {
    file: 'bundled-templates',
    from: 'otherwise ff halts here',
    to: 'otherwise ff continues here',
  },
  planHeading: {
    file: 'bundled-templates',
    from: '### Phase 3: Plan Generation (skipped when `scale: quick`)',
    to: '### Phase 3: Plan Generation (skipped when `scale: full`)',
  },
  planRoute: {
    file: 'status-router',
    from: "verifierPending('plan', c.facts.scale, c.facts.lastPlanVerifierResult)",
    to: 'false',
  },
  planWrite: {
    file: 'workflow-admission',
    from: 'verifierPending(status, scale, result)',
    to: "(status !== 'plan' && verifierPending(status, scale, result))",
  },
  tasksGuidance: {
    file: 'bundled-templates',
    from: 'Direct entry requires the verdict and tasks.md.',
    to: 'Direct entry requires only tasks.md.',
  },
  tasksHeading: {
    file: 'bundled-templates',
    from: '### Phase 4: Tasks Generation',
    to: '### Phase 4: Tasks Generation (optional)',
  },
  tasksCompletionGate: {
    file: 'bundled-templates',
    from: '100% of code tasks checked off',
    to: '50% of code tasks checked off',
  },
  tasksRoute: {
    file: 'status-router',
    from: "verifierPending('tasks', c.facts.scale, c.facts.lastTasksVerifierResult)",
    to: 'false',
  },
  tasksWrite: {
    file: 'workflow-admission',
    from: 'verifierPending(status, scale, result)',
    to: "(status !== 'tasks' && verifierPending(status, scale, result))",
  },
  tasksCompletion: {
    file: 'services/change-status.service',
    from: 'progress.progress.checked < progress.progress.total',
    to: 'false',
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
      const target = file.includes('/') ? file : 'lib/' + file;
      if (!id.endsWith('/src/' + target + '.ts')) return;
      const text = source.replaceAll('\r\n', '\n');
      if (text.split(from).length !== 2) throw new Error(`Expected one match in ${file}`);
      const changed = text.replace(from, to);
      if (changed === text) throw new Error('Mutation did not apply');
      process.stderr.write(`Applied workflow mutant ${name}\n`);
      return changed;
    },
  }],
});
