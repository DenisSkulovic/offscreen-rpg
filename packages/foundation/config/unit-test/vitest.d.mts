/** @public Only test configurations of other packages use it. */
export declare const unitTests: {
  testTimeout: number;
  hookTimeout: number;
  retry: number;
  maxWorkers: number;
  reporters: (
    'default' | { onTestRunEnd: (modules: readonly unknown[]) => void }
  )[];
};
