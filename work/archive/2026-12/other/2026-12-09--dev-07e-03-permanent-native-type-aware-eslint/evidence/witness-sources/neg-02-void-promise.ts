function pending(): Promise<void> {
  return new Promise(() => {});
}

export function witnessNeg02(): void {
  void pending();
}
