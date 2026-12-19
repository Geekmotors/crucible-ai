const REDACT_LEVELS = ['none', 'content', 'all'] as const;

type RedactLevel = (typeof REDACT_LEVELS)[number];

export { REDACT_LEVELS };
export type { RedactLevel };
