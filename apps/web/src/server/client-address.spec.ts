// @vitest-environment node
import { expect, test } from 'vitest';
import { senderOf } from './client-address';

test.each([
  { header: '203.0.113.7', sender: '203.0.113.7' },
  { header: '198.51.100.1, 203.0.113.7', sender: '203.0.113.7' },
  { header: '::ffff:203.0.113.7', sender: '203.0.113.7' },
  { header: '2001:db8:1:2:3:4:5:6', sender: '2001:db8:1:2::/64' },
  { header: '2001:DB8:0001:0002::9', sender: '2001:db8:1:2::/64' },
  { header: '2001:db8::1', sender: '2001:db8:0:0::/64' },
  { header: '::1', sender: '0:0:0:0::/64' },
  { header: 'nonsense', sender: 'unknown' },
  { header: '203.0.113.7, ', sender: 'unknown' },
  { header: null, sender: 'unknown' },
])('WEB-91 a request forwarded for $header counts as $sender', (given) => {
  expect(senderOf(given.header)).toBe(given.sender);
});
