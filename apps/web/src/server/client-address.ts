import 'server-only';
import { isIP } from 'node:net';

/** The /64 network of an IPv6 address, which one sender holds as a whole. */
function network64(address: string): string {
  // The URL parser writes every IPv6 address the same way.
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const [head = '', tail] = canonical.split('::');
  const groups = head === '' ? [] : head.split(':');
  if (tail !== undefined) {
    const last = tail === '' ? [] : tail.split(':');
    const zeros = Array.from(
      { length: 8 - groups.length - last.length },
      () => '0',
    );
    groups.push(...zeros, ...last);
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}

/**
 * Who a request counts as (WEB-91): the last entry of `X-Forwarded-For`, which the Gateway sets
 * (GW-9) and only the Gateway reaches Web (WL-13). Earlier entries are the sender's own words.
 */
export function senderOf(forwardedFor: string | null): string {
  const last = forwardedFor?.split(',').at(-1)?.trim() ?? '';
  const address = last.replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
  switch (isIP(address)) {
    case 4:
      return address;
    case 6:
      return network64(address);
    default:
      return 'unknown';
  }
}
