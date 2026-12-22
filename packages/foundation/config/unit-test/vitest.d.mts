export declare const unitTests: {
  testTimeout: number;
  hookTimeout: number;
  retry: number;
  reporters: (
    'default' | { onTestRunEnd: (modules: readonly unknown[]) => void }
  )[];
};
