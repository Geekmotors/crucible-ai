type RetrySettings = {
  readonly attempts?: number;
  readonly jitter?: boolean;
};

type RateLimitSettings = {
  readonly maxConcurrency?: number;
};

export type { RateLimitSettings, RetrySettings };
