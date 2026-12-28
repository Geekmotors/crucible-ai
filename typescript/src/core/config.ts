import { ConcurrencyLimiter } from './concurrency-limiter.js';
import { DEFAULT_CONFIG_NAME } from './config-name.js';
import { CrucibleError } from './errors.js';
import type { CrucibleErrorKind } from './errors.js';
import { CONFIG_FILE_NAMES } from './config-boundary.js';
import type { ConfigBoundary, ConfigFileRead } from './config-boundary.js';
import { FileSystemConfigBoundary } from './file-system-config-boundary.js';
import { JsoncReader } from './jsonc-reader.util.js';
import type { RateLimitSettings, RetrySettings } from './judge-limits.js';
import { DEFAULT_REPORT_SETTINGS } from './report-settings.js';
import { RunOptionsValidator } from './run-options-validator.util.js';
import type { Invocation, RunOptions } from './run-options.js';
import { VERBOSITY_LEVELS } from './verbosity.js';
import type { Verbosity } from './verbosity.js';
import { DEFAULT_JUDGE_KEY_ENV } from '../providers/judge-key.js';
import { providerRegistry, ProviderRegistry } from '../providers/registry.js';
import type { ProviderAdapter, ProviderSettings } from '../providers/types.js';

const JUDGE_FIELDS = [
  'provider',
  'model',
  'meta',
  'baseUrl',
  'apiKeyEnv',
  'retry',
  'rateLimit',
] as const;
const ENDPOINT_FIELDS = ['baseUrl', 'apiKeyEnv'] as const;
const MERGED_FIELDS = ['retry', 'rateLimit'] as const;
const RETRY_FIELDS = ['attempts', 'jitter'] as const;
const RATE_LIMIT_FIELDS = ['maxConcurrency'] as const;
const KNOWN_FIELDS = [
  'provider',
  'model',
  'meta',
  'verbosity',
  'testDefaults',
  'excerptChars',
  'baseUrl',
  'apiKeyEnv',
  'retry',
  'rateLimit',
  'configs',
] as const;
const IGNORED_FIELDS = ['$schema'] as const;
const KEY_LIKE_FIELDS = ['apikey', 'api_key', 'key', 'token', 'secret', 'authorization'] as const;
const WEB_PROTOCOLS = ['http:', 'https:'] as const;
const ENV_VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

type JudgeConfig = {
  readonly provider: ProviderAdapter;
  readonly model: string;
  readonly meta?: Readonly<Record<string, unknown>>;
  readonly retry?: RetrySettings;
  readonly rateLimit?: RateLimitSettings;
  readonly limiter: ConcurrencyLimiter;
};

type CrucibleConfig = JudgeConfig & {
  readonly configs?: ReadonlyMap<string, JudgeConfig>;
  readonly effectiveVerbosity: Verbosity;
  readonly testDefaults: RunOptions;
  readonly excerptChars: number;
  readonly invocation: Invocation;
};

class ConfigStore {
  private static readonly VERBOSITY_VARIABLE = 'CRUCIBLE_VERBOSE';
  private static readonly MODE_VARIABLE = 'CRUCIBLE_MODE';
  private static readonly MEASURE_RUNS_VARIABLE = 'CRUCIBLE_MEASURE_RUNS';
  private static readonly MEASURE_MODE = 'measure';
  private static readonly MEASURE_RUNS = /^[1-9][0-9]{0,3}$/;
  private static readonly MAX_MEASURE_RUNS = 1000;
  private static readonly MAX_ATTEMPTS = 10;

  private cached?: CrucibleConfig;
  private fileName: string = CONFIG_FILE_NAMES[0];
  private readonly validator = new RunOptionsValidator();
  private readonly reader = new JsoncReader();

  constructor(
    private readonly boundary: ConfigBoundary,
    private readonly registry: ProviderRegistry,
  ) {}

  get(): CrucibleConfig {
    this.cached ??= this.load();
    return this.cached;
  }

  judge(name?: string): JudgeConfig {
    const loaded = this.get();
    if (name === undefined || name === DEFAULT_CONFIG_NAME) {
      return loaded;
    }
    const named = loaded.configs?.get(name);
    if (named === undefined) {
      throw this.failure(
        `Unknown config "${name}": ${this.location()} defines ` +
          `${[DEFAULT_CONFIG_NAME, ...this.configNames()].join(', ')}.`,
      );
    }
    return named;
  }

  configNames(): readonly string[] {
    return [...(this.get().configs?.keys() ?? [])];
  }

  private load(): CrucibleConfig {
    const root = this.parseRoot(this.readRaw());
    const where = this.location();
    this.rejectKeyLikeFields(root, where);
    this.rejectUnknownFields(root, [...KNOWN_FIELDS, ...IGNORED_FIELDS], where);
    return Object.freeze({
      ...this.requireJudge(root, where),
      configs: this.requireConfigs(root.configs, root),
      effectiveVerbosity: this.resolveEffectiveVerbosity(root.verbosity),
      testDefaults: this.requireTestDefaults(root.testDefaults),
      excerptChars: this.requireExcerptChars(root.excerptChars),
      invocation: this.readInvocation(),
    });
  }

  private requireJudge(source: Record<string, unknown>, where: string): JudgeConfig {
    return {
      provider: this.registry.create(
        this.requireName(source.provider, 'provider', where),
        this.requireProviderSettings(source, where),
      ),
      model: this.requireName(source.model, 'model', where),
      meta: this.requireMetaShape(source.meta, where),
      ...this.requireLimits(source, where),
    };
  }

  private requireLimits(
    source: Record<string, unknown>,
    where: string,
  ): Pick<JudgeConfig, 'retry' | 'rateLimit' | 'limiter'> {
    const retry = this.requireRetry(source.retry, where);
    const rateLimit = this.requireRateLimit(source.rateLimit, where);
    return { retry, rateLimit, limiter: new ConcurrencyLimiter(rateLimit?.maxConcurrency) };
  }

  private requireRetry(value: unknown, where: string): RetrySettings | undefined {
    if (value === undefined) {
      return undefined;
    }
    const retry = this.requireSettingsObject(value, 'retry', RETRY_FIELDS, where);
    const { attempts, jitter } = retry;
    if (
      attempts !== undefined &&
      !(this.isWholeNumber(attempts) && attempts >= 1 && attempts <= ConfigStore.MAX_ATTEMPTS)
    ) {
      throw this.failure(
        `"retry.attempts" in ${where} must be an integer from 1 to ${ConfigStore.MAX_ATTEMPTS} ` +
          `(1 means a failed judge request is not retried).`,
      );
    }
    if (jitter !== undefined && typeof jitter !== 'boolean') {
      throw this.failure(`"retry.jitter" in ${where} must be true or false.`);
    }
    return retry as RetrySettings;
  }

  private requireRateLimit(value: unknown, where: string): RateLimitSettings | undefined {
    if (value === undefined) {
      return undefined;
    }
    const rateLimit = this.requireSettingsObject(value, 'rateLimit', RATE_LIMIT_FIELDS, where);
    const { maxConcurrency } = rateLimit;
    if (
      maxConcurrency !== undefined &&
      !(this.isWholeNumber(maxConcurrency) && maxConcurrency >= 1)
    ) {
      throw this.failure(
        `"rateLimit.maxConcurrency" in ${where} must be an integer of at least 1.`,
      );
    }
    return rateLimit as RateLimitSettings;
  }

  private requireSettingsObject(
    value: unknown,
    field: string,
    allowed: readonly string[],
    where: string,
  ): Record<string, unknown> {
    if (!this.isPlainObject(value)) {
      throw this.failure(
        `"${field}" in ${where} must be an object with ${allowed.join(', ')} when present.`,
      );
    }
    this.rejectUnknownFields(value, allowed, `"${field}" in ${where}`);
    return value;
  }

  private isWholeNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value);
  }

  private requireConfigs(
    value: unknown,
    root: Record<string, unknown>,
  ): ReadonlyMap<string, JudgeConfig> | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (!this.isPlainObject(value)) {
      throw this.failure(
        `"configs" in ${this.location()} must be an object of named configs when present, ` +
          `e.g. { "strict-content": { "provider": "...", "model": "..." } }.`,
      );
    }
    return new Map(
      Object.entries(value).map(([name, entry]) => [
        name,
        this.requireNamedConfig(name, entry, root),
      ]),
    );
  }

  private inherited(
    entry: Record<string, unknown>,
    root: Record<string, unknown>,
  ): Record<string, unknown> {
    const ownEndpoint = Object.hasOwn(entry, 'provider');
    const inheritable = JUDGE_FIELDS.filter(
      (field) => !(ownEndpoint && (ENDPOINT_FIELDS as readonly string[]).includes(field)),
    );
    const base = Object.fromEntries(
      inheritable.filter((field) => root[field] !== undefined).map((field) => [field, root[field]]),
    );
    const merged = MERGED_FIELDS.filter(
      (field) => this.isPlainObject(root[field]) && this.isPlainObject(entry[field]),
    ).map((field) => [field, { ...(root[field] as object), ...(entry[field] as object) }]);
    return { ...base, ...entry, ...Object.fromEntries(merged) };
  }

  private requireNamedConfig(
    name: string,
    entry: unknown,
    root: Record<string, unknown>,
  ): JudgeConfig {
    if (name.trim().length === 0) {
      throw this.failure(`A config name under "configs" in ${this.location()} must not be empty.`);
    }
    if (name === DEFAULT_CONFIG_NAME) {
      throw this.failure(
        `"configs" in ${this.location()} must not define "${DEFAULT_CONFIG_NAME}": ` +
          `the top-level provider and model are the default config. Rename it.`,
      );
    }
    const where = `config "${name}" in ${this.location()}`;
    if (!this.isPlainObject(entry)) {
      throw this.failure(`The ${where} must be an object with its own "provider" and "model".`);
    }
    this.rejectKeyLikeFields(entry, where);
    this.rejectUnknownFields(entry, JUDGE_FIELDS, where);
    return Object.freeze(this.requireJudge(this.inherited(entry, root), where));
  }

  private readInvocation(): Invocation {
    const mode = this.readSet(ConfigStore.MODE_VARIABLE);
    if (mode !== undefined && mode !== ConfigStore.MEASURE_MODE) {
      throw new CrucibleError(
        'usage',
        `Invalid ${ConfigStore.MODE_VARIABLE} "${mode}". Set it to "${ConfigStore.MEASURE_MODE}" or leave it empty.`,
      );
    }
    const runs = this.readSet(ConfigStore.MEASURE_RUNS_VARIABLE);
    const measureRuns = runs === undefined ? undefined : this.requireMeasureRuns(runs);
    return Object.freeze({
      ...(mode === undefined ? {} : { mode: ConfigStore.MEASURE_MODE }),
      ...(measureRuns === undefined ? {} : { measureRuns }),
    });
  }

  private requireMeasureRuns(value: string): number {
    const runs = ConfigStore.MEASURE_RUNS.test(value) ? Number(value) : Number.NaN;
    if (!(runs <= ConfigStore.MAX_MEASURE_RUNS)) {
      throw new CrucibleError(
        'usage',
        `Invalid ${ConfigStore.MEASURE_RUNS_VARIABLE} "${value}". Set it to a whole number from 1 to ${ConfigStore.MAX_MEASURE_RUNS}.`,
      );
    }
    return runs;
  }

  private readSet(name: string): string | undefined {
    const value = this.boundary.readVariable(name);
    return value === '' ? undefined : value;
  }

  private readRaw(): string {
    const reads = CONFIG_FILE_NAMES.map((name) => ({
      name,
      read: this.boundary.readConfigFile(name),
    }));
    for (const { name, read } of reads) {
      if (!read.found && read.reason === 'unreadable') {
        this.fileName = name;
        throw this.failure(
          `Could not read ${this.location()} (${read.detail ?? 'unknown cause'}).`,
        );
      }
    }
    const found = reads.flatMap(({ name, read }) => (read.found ? [{ name, raw: read.raw }] : []));
    const [json, jsonc] = CONFIG_FILE_NAMES;
    if (found.length === 0) {
      throw this.failure(
        `Could not find ${this.boundary.describeLocation(json)} or ${jsonc}. ` +
          `Run "npx crucible-ai init" to create ${jsonc}, or create either file ` +
          `with at least { "provider": "...", "model": "..." }.`,
      );
    }
    if (found.length > 1) {
      throw this.failure(
        `Found both ${this.boundary.describeLocation(json)} and ${jsonc}. ` +
          `Keep one and delete the other.`,
      );
    }
    const [{ name, raw }] = found;
    this.fileName = name;
    return raw;
  }

  private location(): string {
    return this.boundary.describeLocation(this.fileName);
  }

  private parseRoot(raw: string): Record<string, unknown> {
    const reading = this.reader.read(raw);
    const location = this.location();
    if (!reading.ok) {
      const where = reading.line === undefined ? '' : ` (line ${reading.line})`;
      throw this.failure(
        `${location} is not valid JSON${where}. Fix the syntax; ` +
          `comments and trailing commas are allowed.`,
      );
    }
    if (!this.isPlainObject(reading.value)) {
      throw this.failure(`${location} must contain a single JSON object at the root.`);
    }
    return reading.value;
  }

  private rejectKeyLikeFields(root: Record<string, unknown>, where: string): void {
    const keyLike = new Set<string>(KEY_LIKE_FIELDS);
    const found = Object.keys(root).find((field) => keyLike.has(field.toLowerCase()));
    if (found === undefined) {
      return;
    }
    throw this.failure(
      `${where} must never contain API keys: remove "${found}" and set ` +
        `${this.describeKeyEnvVar(root)} instead.`,
    );
  }

  private describeKeyEnvVar(root: Record<string, unknown>): string {
    const settings = {
      baseUrl: typeof root.baseUrl === 'string' ? root.baseUrl : undefined,
      apiKeyEnv:
        typeof root.apiKeyEnv === 'string' && ENV_VAR_NAME.test(root.apiKeyEnv)
          ? root.apiKeyEnv
          : undefined,
    };
    const envVar =
      typeof root.provider === 'string'
        ? this.registry.tryCreate(root.provider, settings)?.envVar
        : undefined;
    return envVar !== undefined
      ? `the ${envVar} environment variable`
      : `${DEFAULT_JUDGE_KEY_ENV} (or the variable "apiKeyEnv" names) to the key`;
  }

  private requireProviderSettings(root: Record<string, unknown>, where: string): ProviderSettings {
    return {
      baseUrl: this.requireBaseUrl(root.baseUrl, where),
      apiKeyEnv: this.requireApiKeyEnv(root.apiKeyEnv, where),
    };
  }

  private requireBaseUrl(value: unknown, where: string): string | undefined {
    if (value === undefined) {
      return undefined;
    }
    const url = typeof value === 'string' ? this.parsePlainWebUrl(value) : undefined;
    if (url === undefined) {
      throw this.failure(
        `"baseUrl" in ${where} must be an http or https URL without credentials, ` +
          `query or fragment, e.g. "http://localhost:11434/v1".`,
      );
    }
    return url.href.replace(/\/+$/, '');
  }

  private parsePlainWebUrl(value: string): URL | undefined {
    if (/[?#]/.test(value)) {
      return undefined;
    }
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return undefined;
    }
    const plain =
      (WEB_PROTOCOLS as readonly string[]).includes(url.protocol) &&
      url.username === '' &&
      url.password === '';
    return plain ? url : undefined;
  }

  private requireApiKeyEnv(value: unknown, where: string): string | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (typeof value !== 'string' || !ENV_VAR_NAME.test(value)) {
      throw this.failure(
        `"apiKeyEnv" in ${where} must be the name of an environment variable ` +
          `(letters, digits and underscores, not starting with a digit), never the key itself.`,
      );
    }
    return value;
  }

  private rejectUnknownFields(
    root: Record<string, unknown>,
    allowed: readonly string[],
    where: string,
  ): void {
    const known = new Set<string>(allowed);
    const unknown = Object.keys(root).find((field) => !known.has(field));
    if (unknown !== undefined) {
      throw this.failure(
        `Unknown field "${unknown}" in ${where}. Allowed fields: ${allowed.join(', ')}.`,
      );
    }
  }

  private requireName(value: unknown, field: string, where: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw this.failure(`"${field}" in ${where} must be a non-empty string.`);
    }
    return value;
  }

  private requireMetaShape(
    value: unknown,
    where: string,
  ): Readonly<Record<string, unknown>> | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (!this.isPlainObject(value)) {
      throw this.failure(`"meta" in ${where} must be an object when present.`);
    }
    return value;
  }

  private requireTestDefaults(value: unknown): RunOptions {
    if (value === undefined) {
      return Object.freeze({});
    }
    const violation = this.validator.violation(value, `"testDefaults" in ${this.location()}`);
    if (violation !== undefined) {
      throw this.failure(violation);
    }
    return Object.freeze({ ...(value as RunOptions) });
  }

  private requireExcerptChars(value: unknown): number {
    if (value === undefined) {
      return DEFAULT_REPORT_SETTINGS.excerptChars;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      throw this.failure(`"excerptChars" in ${this.location()} must be an integer of at least 1.`);
    }
    return value;
  }

  private resolveEffectiveVerbosity(configured: unknown): Verbosity {
    const fromConfig =
      configured === undefined
        ? 'default'
        : this.requireVerbosity(configured, `"verbosity" in ${this.location()}`, 'config');
    const override = this.readSet(ConfigStore.VERBOSITY_VARIABLE);
    if (override !== undefined) {
      return this.requireVerbosity(
        override,
        `the ${ConfigStore.VERBOSITY_VARIABLE} environment variable`,
        'usage',
      );
    }
    return fromConfig;
  }

  private requireVerbosity(value: unknown, source: string, kind: CrucibleErrorKind): Verbosity {
    if (typeof value === 'string' && (VERBOSITY_LEVELS as readonly string[]).includes(value)) {
      return value as Verbosity;
    }
    throw new CrucibleError(
      kind,
      `Invalid verbosity "${String(value)}" from ${source}. ` +
        `Valid levels: ${VERBOSITY_LEVELS.join(', ')}.`,
    );
  }

  private isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private failure(message: string): CrucibleError {
    return new CrucibleError('config', message);
  }
}

const config = new ConfigStore(new FileSystemConfigBoundary(), providerRegistry);

export { config, ConfigStore };
export type { ConfigBoundary, ConfigFileRead, CrucibleConfig, JudgeConfig, Verbosity };
