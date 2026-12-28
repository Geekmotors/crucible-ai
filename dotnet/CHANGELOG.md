# Changelog

All notable changes to the .NET packages `Geekmotors.Crucible` and `Geekmotors.Crucible.Xunit` are listed here. Both
packages share one version and are released together; `Geekmotors.Crucible.Xunit` depends on exactly the same version
of `Geekmotors.Crucible`. The project follows [Semantic Versioning](https://semver.org); before 1.0, a minor version
may contain breaking changes, and they are marked **Breaking** below. The TypeScript package `crucible-ai` has its own
[changelog](https://github.com/Geekmotors/crucible-ai/blob/main/typescript/CHANGELOG.md).

## Unreleased

### Added

- Named configs: `configs` in the config file defines more judges beside the top-level one, each with any of
  `provider`, `model`, `baseUrl`, `apiKeyEnv`, `meta`, `retry` and `rateLimit`; what a named config leaves out it
  inherits from the top level (`baseUrl` and `apiKeyEnv` only when it does not set its own `provider`). `Config` on
  `[CrucibleFact]`, `[CrucibleTheory]`, `[Crucible]`, `RunOptions` and in `testDefaults` (`"config"`) names the
  config a test is judged with, nearest wins; `"default"` is the top-level judge. The report's judge stamp names the
  provider and model that judged the test. A name the file does not define is a `config` error. With
  `Crucible.UseJudge`, the `IChatClient` is the `default` config and a named config is still judged by its own
  provider. See
  [Named configs](https://github.com/Geekmotors/crucible-ai/blob/main/docs/configuration.md#named-configs).
- `retry` in the config file (top level and per named config): `attempts` (1 to 10, default 3) sets how often a
  failed judge request is tried, `jitter` (default `true`) whether the waits between tries are randomised. See
  [retry](https://github.com/Geekmotors/crucible-ai/blob/main/docs/configuration.md#retry).
- `rateLimit.maxConcurrency` in the config file (top level and per named config) caps the judge calls in flight to
  that config's endpoint; further calls wait their turn, and that wait does not count against `InferenceTimeout`.
  See [rateLimit](https://github.com/Geekmotors/crucible-ai/blob/main/docs/configuration.md#ratelimit).

### Changed

- A `Retry-After` header of whole seconds on a failed judge response (429, 408 or 5xx) now sets the wait before
  the next attempt, in place of the computed backoff.
- No backoff wait is longer than 30 seconds.

## 0.4.0

### Added

- `Redact` on `[CrucibleFact]`, `[CrucibleTheory]`, `[Crucible]`, `RunOptions` and in `testDefaults` (`"redact"`) keeps
  judged text out of everything Crucible prints, for suites whose inputs must not reach a CI log.
  `Redaction.Content` replaces the judged text, the facts, the judge prompt in the debug trace and the message of the
  exception a failed run threw (the failed test's `CrucibleVerdictException` then has no `InnerException`).
  `Redaction.All` also replaces the judge's reasoning, its raw reply and extracted values, so only verdicts, counts
  and pass rates remain. Claims and extract descriptions always print. Default `Redaction.None`. See
  [redact](https://github.com/Geekmotors/crucible-ai/blob/main/docs/configuration.md#redact).

### Changed

- `Geekmotors.Crucible` now depends on `Microsoft.Extensions.AI.Abstractions` 11.1.0 (was 10.11.0). A project that
  pins an older version must raise it. The update also moves the transitive `System.Text.Json` to 10.0.16, which
  fixes GHSA-jhxf-6qff-p2jg and GHSA-mr7c-36pq-2g89.

## 0.3.0

### Added

- Measure mode: `CRUCIBLE_MODE=measure` runs tests without gating them and writes each test's pass rate, its likely
  range (95% Clopper-Pearson), a suggested gate for the test's own `Runs` and a sharper one at 50 runs, and a
  per-claim breakdown to standard output. `CRUCIBLE_MEASURE_RUNS` (1 to 1000) sets how many runs a measured test
  executes. `Measure` on `[CrucibleFact]`, `[CrucibleTheory]`, `[Crucible]`, `RunOptions` and in `testDefaults`
  measures a test on every run. A measured test still fails as errored when no run settled, on a fatal provider
  error and at its deadline. See
  [Measure mode](https://github.com/Geekmotors/crucible-ai/blob/main/docs/runs-and-threshold.md#measure-mode).

## 0.2.0

### Added

- Every report (the `CrucibleVerdictException` message, and the passing report at `full` and `debug`) now ends with
  a judge stamp: the configured provider and model (`IChatClient`, with no model, for a judge set with
  `Crucible.UseJudge`), the model the provider says served the calls, how many judge responses the test received,
  their tokens and their cost (OpenRouter reports cost; other providers and `IChatClient` judges show
  `cost not reported`), the `Geekmotors.Crucible` version and a short SHA-256 of each judge instruction schema. For
  example:

  ```text
  Judge: openrouter "anthropic/claude-haiku-5.5"; served as "anthropic/claude-haiku-5.5", 1 response(s), 812 tokens, cost $0.000250
  Crucible: Geekmotors.Crucible 0.2.0; schemas coherent 2ecbb5d8, extract 1e09070c
  ```

  See [Reading the failure report](https://github.com/Geekmotors/crucible-ai/blob/main/docs/runs-and-threshold.md#reading-the-failure-report).

## 0.1.0

First release of the C# port, for `net8.0` and `net10.0`. Every type lives in the `CrucibleAI` namespace. It passes the
shared `spec/` at the tag `dotnet-v0.1.0` (37 case ids skipped, each input a C# caller cannot express; the list is in
the repository).

### Added

- `Geekmotors.Crucible`, the engine:
  - `Crucible.Facts`, `Crucible.CoherentAsync`, `Crucible.ExtractAsync<T>` (`string`, `int?`, `long?`, `double?`,
    `bool?`, with lenient or strict mode) and `Crucible.Context`, resolved per run through the ambient run context.
    Facts and run state belong to one run of one test; a call outside a running Crucible test is a `usage` error.
  - `Crucible.Gate(options, body, cancellationToken)`: runs a body N times (concurrently by default, or
    sequentially) and gates on the pass rate, inside any test framework (NUnit, MSTest, xUnit). A failing gate throws
    `CrucibleVerdictException` with the failure report.
  - The judge: the config file's `openrouter`, `openai` or `openai-compatible` provider, or any
    `Microsoft.Extensions.AI` `IChatClient` through `Crucible.UseJudge`, with the same retry and reply rules. A judge
    client that caches responses gets a warning. A judge reply with a trailing comma before `}` or `]` is repaired
    instead of asked again.
  - `crucible.config.json` / `crucible.config.jsonc` with `testDefaults`, `verbosity`, `excerptChars`, `meta` and
    `apiKeyEnv`, the same fields as the TypeScript package; `CRUCIBLE_VERBOSE` overrides the verbosity.
  - `CrucibleException` with `Kind` (`Usage`, `Config`, `Infra`) and `Retryable`.
- `Geekmotors.Crucible.Xunit`, the xUnit v3 adapter:
  - `[CrucibleFact]` and `[CrucibleTheory]` run a test method N times, each run on its own test-class instance with
    its own facts, and report one xUnit result per test (per theory data row).
  - `[Crucible]` on a class or the assembly sets defaults; settings resolve method, class, assembly, config
    `testDefaults`, then the built-in defaults, one setting at a time.
  - An MSBuild `build/` targets file copies `crucible.config.json`/`.jsonc` from beside the test project to the output
    folder, so xUnit finds it without project-file edits.
- Packages carry SourceLink, symbols (`.snupkg`), the README and the MIT licence expression.
