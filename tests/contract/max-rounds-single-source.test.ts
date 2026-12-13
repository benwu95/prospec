import { describe, it, expect } from 'vitest';
import { Command } from 'commander';
import {
  CircuitBreakerConfigSchema,
  REVIEW_ROUNDS_MIN,
  REVIEW_ROUNDS_MAX,
} from '../../src/types/cascade.js';
import { registerReviewCommand } from '../../src/cli/commands/review-merge.js';

/**
 * The `1..5` review-rounds ceiling must have exactly ONE source of truth
 * (REVIEW_ROUNDS_MIN/MAX in types/cascade). This couples the schema, the CLI
 * parser and help text. The skill-format contract compares shipped sections.
 */
describe('max-rounds ceiling single source (REQ-CLI-043, REQ-LIB-063)', () => {
  it('CircuitBreakerConfigSchema enforces exactly [REVIEW_ROUNDS_MIN, REVIEW_ROUNDS_MAX]', () => {
    expect(() =>
      CircuitBreakerConfigSchema.parse({ maxReviewRounds: REVIEW_ROUNDS_MIN - 1 }),
    ).toThrow();
    expect(() =>
      CircuitBreakerConfigSchema.parse({ maxReviewRounds: REVIEW_ROUNDS_MAX + 1 }),
    ).toThrow();
    expect(
      CircuitBreakerConfigSchema.parse({ maxReviewRounds: REVIEW_ROUNDS_MAX }).maxReviewRounds,
    ).toBe(REVIEW_ROUNDS_MAX);
    expect(
      CircuitBreakerConfigSchema.parse({ maxReviewRounds: REVIEW_ROUNDS_MIN }).maxReviewRounds,
    ).toBe(REVIEW_ROUNDS_MIN);
  });

  it('CLI --max-rounds help text states the bound from the constant', () => {
    const program = new Command();
    registerReviewCommand(program);
    const review = program.commands.find((c) => c.name() === 'review');
    const merge = review?.commands.find((c) => c.name() === 'merge');
    const opt = merge?.options.find((o) => o.long === '--max-rounds');
    expect(opt, '--max-rounds option must be registered').toBeDefined();
    expect(opt!.description).toContain(`(${REVIEW_ROUNDS_MIN}-${REVIEW_ROUNDS_MAX})`);
  });
});
