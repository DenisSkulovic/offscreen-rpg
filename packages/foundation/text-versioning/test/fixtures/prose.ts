/** `n` characters of deterministic, compressible words. */
export function prose(n: number, seed = 1): string {
  let s = seed;
  let out = '';
  while (out.length < n) {
    s = (s * 1_103_515_245 + 12_345) & 0x7f_ff_ff_ff;
    out += `word${String(s % 5000)} `;
  }
  return out.slice(0, n);
}
