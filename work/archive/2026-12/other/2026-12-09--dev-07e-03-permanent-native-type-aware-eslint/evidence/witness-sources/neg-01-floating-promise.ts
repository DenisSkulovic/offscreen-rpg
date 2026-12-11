function rejecting(): Promise<never> {
  return Promise.reject(new Error('witness'));
}

export function witnessNeg01(): void {
  rejecting();
}
