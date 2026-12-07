// The real requireUser only accepts the in-network API origin in production: map it locally.
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : (input.href ?? input.url);
  return url.startsWith('http://game-api:3001')
    ? real(url.replace('http://game-api:3001', 'http://127.0.0.1:3911'), init)
    : real(input, init);
};
