// W6-11 T03 cases 3 and 4. All blocked: each needs an admitted writer step and authored scripted replies.
// The held opening additionally needs a stack booted with DEV_INSPECTORS naming the fixture user.
// Locators for the author of these cases: region "Retry" with button "Retry"; region "Opening" with
// button "Review opening cost" then "Start the opening"; text "The story is waiting." for `held`.
import { FUNDING } from '../fixtures/first-story';
import { test } from '../fixtures/test';

test.fixme(`${FUNDING} a known opening failure offers one consented retry on the same foundation`, async () => {
  void 0;
});
test.fixme(`${FUNDING} a duplicate retry click admits once`, async () => {
  void 0;
});
test.fixme(`${FUNDING} an unknown outcome is held and never offers retry`, async () => {
  void 0;
});
test.fixme(`${FUNDING} a held opening is reviewed, started once and survives a reload`, async () => {
  void 0;
});
