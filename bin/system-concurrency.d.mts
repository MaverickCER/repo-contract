export function systemConcurrency(
  engine: {
    getDefaultConcurrency: (resources: { cores: number; memoryBytes: number }) => number
  },
  system?: { availableParallelism: () => number; totalmem: () => number },
): number
