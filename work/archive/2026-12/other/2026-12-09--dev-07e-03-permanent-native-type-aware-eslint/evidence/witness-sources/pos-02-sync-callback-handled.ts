function pending(): Promise<void> {
  return Promise.reject(new Error('witness'));
}

export function witnessPos02(): void {
  pending().catch(() => {});
}
