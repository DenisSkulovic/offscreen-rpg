/** Input the transport refuses: proven by the input rules, and by the client sending nothing. */

export const pathsOutsideApi = [
  'https://evil.test/api/stories',
  '//evil.test/api/stories',
  '/api/../secrets',
  '/api/%2e%2e/secrets',
  '/api/a%2Fb/../../secrets',
  '/api/stories/..\\etc',
  '/api/stories/\u0000',
  '/api/stories/home#top',
];

export const unusableOrigins = [
  'not a url',
  'ftp://api.test',
  'http://api.test/base',
  'http://api.test/?q=1',
  'http://api.test/#h',
];
