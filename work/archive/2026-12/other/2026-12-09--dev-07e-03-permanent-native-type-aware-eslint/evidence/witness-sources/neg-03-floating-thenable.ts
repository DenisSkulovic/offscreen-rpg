function unhandledThenable(): PromiseLike<void> {
  return {
    then(onFulfilled) {
      onFulfilled();
    },
  };
}

export function witnessNeg03(): void {
  unhandledThenable();
}
