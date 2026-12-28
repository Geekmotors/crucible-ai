class ProviderHttpError extends Error {
  constructor(
    provider: string,
    readonly status: number,
    readonly retryAfterMs?: number,
  ) {
    super(`Provider "${provider}" responded with HTTP ${status}.`);
    this.name = 'ProviderHttpError';
  }
}

export { ProviderHttpError };
