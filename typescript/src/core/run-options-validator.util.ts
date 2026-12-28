import { REDACT_LEVELS } from './redact-level.js';
import { TimeBudget } from './time-budget.util.js';

class RunOptionsValidator {
  private static readonly KNOWN_KEYS: ReadonlySet<string> = new Set([
    'runs',
    'threshold',
    'inferenceTimeout',
    'testTimeout',
    'strict',
    'measure',
    'redact',
    'config',
  ]);

  violation(candidate: unknown, subject: string): string | undefined {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
      return `${subject} must be an object.`;
    }
    const opts = candidate as Record<string, unknown>;
    const unknown = Object.keys(opts).find((key) => !RunOptionsValidator.KNOWN_KEYS.has(key));
    if (unknown !== undefined) {
      return `Unknown option "${unknown}" in ${subject}. Supported options: ${[...RunOptionsValidator.KNOWN_KEYS].join(', ')}.`;
    }
    if (opts.runs !== undefined && !this.isValidRuns(opts.runs)) {
      return `"runs" in ${subject} must be an integer of at least 1; received ${String(opts.runs)}.`;
    }
    if (opts.threshold !== undefined && !this.isValidThreshold(opts.threshold)) {
      return `"threshold" in ${subject} must be a number greater than 0 and at most 1; received ${String(opts.threshold)}.`;
    }
    const badTimeout = ['inferenceTimeout', 'testTimeout'].find(
      (key) => opts[key] !== undefined && !TimeBudget.isValidTimeout(opts[key]),
    );
    if (badTimeout !== undefined) {
      return `"${badTimeout}" in ${subject} must be an integer number of milliseconds from 1 to ${TimeBudget.TIMER_MAX_MS}; received ${String(opts[badTimeout])}.`;
    }
    const badSwitch = ['strict', 'measure'].find(
      (key) => opts[key] !== undefined && typeof opts[key] !== 'boolean',
    );
    if (badSwitch !== undefined) {
      return `"${badSwitch}" in ${subject} must be true or false; received ${String(opts[badSwitch])}.`;
    }
    if (opts.redact !== undefined && !this.isRedactLevel(opts.redact)) {
      return `"redact" in ${subject} must be one of ${REDACT_LEVELS.join(', ')}; received ${String(opts.redact)}.`;
    }
    if (opts.config !== undefined && !this.isConfigName(opts.config)) {
      return `"config" in ${subject} must be the name of a config, a non-empty string.`;
    }
    return undefined;
  }

  private isConfigName(name: unknown): boolean {
    return typeof name === 'string' && name.trim().length > 0;
  }

  private isRedactLevel(level: unknown): boolean {
    return (REDACT_LEVELS as readonly unknown[]).includes(level);
  }

  private isValidRuns(runs: unknown): boolean {
    return typeof runs === 'number' && Number.isInteger(runs) && runs >= 1;
  }

  private isValidThreshold(threshold: unknown): boolean {
    return typeof threshold === 'number' && threshold > 0 && threshold <= 1;
  }
}

export { RunOptionsValidator };
