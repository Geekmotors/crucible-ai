import type { RedactLevel } from './redact-level.js';
import type { RunResult } from './run-result.js';
import type { ErrorRecord, ExtractionRecord, JudgedRecord, VerdictRecord } from './state.js';

class Redactor {
  static readonly HIDDEN = '[redacted]';
  private static readonly HIDDEN_MESSAGE = '[message redacted]';
  private static readonly HIDDEN_THROWN = '[thrown value redacted]';

  results(results: readonly RunResult[], level: RedactLevel): readonly RunResult[] {
    return level === 'none' ? results : results.map((result) => this.result(result, level));
  }

  result(result: RunResult, level: RedactLevel): RunResult {
    if (level === 'none') {
      return result;
    }
    const { context } = result;
    return {
      ...result,
      ...(result.status === 'failed' ? { cause: this.cause(result.cause) } : {}),
      context: {
        ...context,
        verdicts: context.verdicts.map((record) => this.verdict(record, level)),
        extractions: context.extractions.map((record) => this.extraction(record, level)),
      },
    };
  }

  record<T extends VerdictRecord | ExtractionRecord | ErrorRecord>(
    record: T,
    level: RedactLevel,
  ): T {
    if (level === 'none' || !('response' in record)) {
      return record;
    }
    return (
      'description' in record ? this.extraction(record, level) : this.verdict(record, level)
    ) as T;
  }

  sized(text: string): string {
    return `[redacted, ${text.length} chars]`;
  }

  private verdict(record: VerdictRecord, level: RedactLevel): VerdictRecord {
    return { ...record, ...this.judged(record, level) };
  }

  private extraction(record: ExtractionRecord, level: RedactLevel): ExtractionRecord {
    return {
      ...record,
      ...this.judged(record, level),
      value: level === 'all' ? Redactor.HIDDEN : record.value,
    };
  }

  private judged(
    record: JudgedRecord,
    level: RedactLevel,
  ): Pick<JudgedRecord, 'response' | 'facts' | 'reasoning'> {
    return {
      response: this.sized(record.response),
      facts: record.facts.length === 0 ? [] : [`[redacted, ${record.facts.length} fact(s)]`],
      reasoning: level === 'all' ? this.sized(record.reasoning) : record.reasoning,
    };
  }

  private cause(cause: unknown): unknown {
    if (!(cause instanceof Error)) {
      return Redactor.HIDDEN_THROWN;
    }
    const hidden = new Error(Redactor.HIDDEN_MESSAGE);
    hidden.name = cause.name;
    return hidden;
  }
}

export { Redactor };
