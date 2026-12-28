enum TraceLine {
  CompatibleConfigResolved = '[crucible:debug] config resolved: provider "openai-compatible"',
  CompatibleProviderRequest = 'provider request attempt 1 to "openai-compatible"',
  NamedConfigProviderRequest = 'provider request attempt 1 to "openai-compatible": model "stub-judge-named"',
  VerdictTrue = 'judge verdict true',
  ExtractionFor = 'for extract',
}

export { TraceLine };
