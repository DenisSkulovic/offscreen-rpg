/** `n` characters of deterministic, compressible words. */
export const prose = (n: number, seed = 1) => {
  let s = seed;
  let out = '';
  while (out.length < n) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out += `word${String(s % 5000)} `;
  }
  return out.slice(0, n);
};
