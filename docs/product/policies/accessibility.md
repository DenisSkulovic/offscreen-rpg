# Accessibility

**Type:** product policy. **Owns:** the accessibility the whole participant product owes. **Does not own:** the accessibility needs of a single surface (stated in that surface's experience specification), or personal settings (`../experience/settings.md`).

## Purpose

Every story, scene and choice must be readable and operable by everyone, including people who use a keyboard, a screen reader, enlarged text or reduced motion. Fiction and atmosphere are never an exception.

## Required behavior

- The participant product targets **WCAG 2.2 Level AA**, with motion handled as WCAG success criterion 2.3.3 recommends.
- Story text is real, semantic text with a sensible heading structure, never an image of prose.
- Reading order and control order are meaningful, on screen and to assistive technology.
- Every action is operable by keyboard, with visible focus that survives any scene styling or illustration.
- Nothing is conveyed only by color, icon, position or motion. Whatever says what is happening, what is settled or what can be done has a text equivalent.
- Reduced-motion, forced-colors and no-art modes leave every story fully usable.
- New content is announced politely and without stealing focus. Frequent small changes are not announced one by one.
- Received and settled are distinguished in what is announced: an acknowledged request is never announced as a completed outcome.

## Invariants

- **No artistic exception.** No story, scene, styling or prepared experience hides text, removes focus, clips an option or disables an accessibility setting.

## Not required

- A certified conformance audit. The target is a design obligation; evidence of meeting it is recorded with verification.
