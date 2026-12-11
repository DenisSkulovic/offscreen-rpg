// Test tripwire: the specimen must never reach a network provider.
globalThis.fetch = async () => {
  throw new Error('Specimen forbids network fetch');
};
