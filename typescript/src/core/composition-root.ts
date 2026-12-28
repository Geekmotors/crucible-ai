import type { JudgeTransport } from '../providers/judge-transport.js';
import { judgeTransport } from '../providers/registry.js';
import { config } from './config.js';
import { Extractor } from './extractor.js';
import { Gate } from './gate.js';
import { GroupSettings } from './group-settings.js';
import { Judge } from './judge.js';
import { JudgeExchange } from './judge-exchange.js';
import type { JudgeStamp } from './judge-stamp.js';
import { JudgeStampAssembler } from './judge-stamp-assembler.util.js';
import { PackageManifest } from './package-manifest.js';
import type { CompletionTarget } from './judge-exchange.js';
import { RetryingCompleter } from './retry.js';
import { Reporter } from './reporter.util.js';
import type { ReportSettings } from './report-settings.js';
import { Runner } from './runner.js';
import type { RunnerSpec } from './runner-spec.js';
import { RunnerWrapper } from './runner-wrapper.js';
import type { Invocation, RunOptions } from './run-options.js';
import { SchemaSource } from './schema-source.js';
import { ScopedAssertions } from './scoped-assertions.js';
import { runScope } from './state.js';
import { TraceReporter } from './trace-reporter.js';
import type { TraceSettings } from './trace-reporter.js';

class CompositionRoot {
  private judge?: Judge;
  private extractor?: Extractor;
  private wrapper?: RunnerWrapper;
  private testGate?: Gate;
  private scopedAssertions?: ScopedAssertions;
  private schemaSource?: SchemaSource;
  private packageManifest?: PackageManifest;
  private readonly stampAssembler = new JudgeStampAssembler();
  private readonly trace = new TraceReporter(CompositionRoot.traceSettings, runScope);

  constructor(
    private readonly spec: RunnerSpec,
    private readonly transport: JudgeTransport = judgeTransport,
  ) {}

  coherentJudge(): Judge {
    this.judge ??= new Judge(
      this.schemaSupplier('coherent'),
      this.exchange(),
      runScope,
      this.trace,
    );
    return this.judge;
  }

  valueExtractor(): Extractor {
    this.extractor ??= new Extractor(
      this.schemaSupplier('extract'),
      this.exchange(),
      runScope,
      this.trace,
    );
    return this.extractor;
  }

  private schemaSupplier(name: string): () => string {
    return () => this.schemas().load(name);
  }

  private schemas(): SchemaSource {
    this.schemaSource ??= new SchemaSource();
    return this.schemaSource;
  }

  private judgeStamp(configName?: string): JudgeStamp {
    this.packageManifest ??= new PackageManifest();
    const { name, version } = this.packageManifest.identity();
    const { provider, model } = config.judge(configName);
    return this.stampAssembler.assemble({
      package: name,
      version,
      provider: provider.name,
      model,
      coherentSchema: this.schemas().load('coherent'),
      extractSchema: this.schemas().load('extract'),
    });
  }

  private exchange(): JudgeExchange {
    return new JudgeExchange(
      new RetryingCompleter(this.trace),
      CompositionRoot.completionTarget,
      runScope,
      this.trace,
    );
  }

  assertions(): ScopedAssertions {
    this.scopedAssertions ??= new ScopedAssertions(
      runScope,
      () => this.coherentJudge(),
      () => this.valueExtractor(),
    );
    return this.scopedAssertions;
  }

  gate(): Gate {
    this.testGate ??= new Gate(
      new Runner(
        runScope,
        new Reporter(CompositionRoot.reportSettings, (configName) => this.judgeStamp(configName)),
        CompositionRoot.testDefaults,
        this.trace,
        undefined,
        () => this.transport.seal(),
        CompositionRoot.invocation,
        () => this.spec.currentTestName?.(),
        CompositionRoot.configNames,
      ),
      this.assertions(),
      new GroupSettings(this.spec.groupPath),
    );
    return this.testGate;
  }

  runnerWrapper(): RunnerWrapper {
    this.wrapper ??= new RunnerWrapper(this.gate(), this.spec);
    return this.wrapper;
  }

  private static traceSettings(): TraceSettings {
    const { provider, model, meta, effectiveVerbosity, testDefaults, excerptChars } = config.get();
    return {
      verbosity: effectiveVerbosity,
      provider: provider.name,
      model,
      meta,
      testDefaults,
      excerptChars,
    };
  }

  private static invocation(): Invocation {
    return config.get().invocation;
  }

  private static testDefaults(): RunOptions {
    return config.get().testDefaults;
  }

  private static reportSettings(): ReportSettings {
    const { excerptChars, effectiveVerbosity } = config.get();
    return { excerptChars, verbosity: effectiveVerbosity };
  }

  private static configNames(): readonly string[] {
    return config.configNames();
  }

  private static completionTarget(): CompletionTarget {
    const { provider, model, meta, retry, limiter } = config.judge(runScope.config());
    return { adapter: provider, model, meta, retry, limiter };
  }
}

export { CompositionRoot };
