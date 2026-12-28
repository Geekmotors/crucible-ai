enum BackoffWait {
  FirstFixed = 500,
  SecondFixed = 1000,
  Longest = 30000,
  ProviderAsked = 7000,
}

export { BackoffWait };
