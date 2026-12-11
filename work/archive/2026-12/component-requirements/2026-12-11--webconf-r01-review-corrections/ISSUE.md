# WEBCONF-R01 | Corrections from the review of the first three web conformance issues

**Type:** Fix (maintenance against the baseline)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner direction of 2026-12-11 to align the web packages; this applies the independent review of WH-CONF-01 (`16454a1c6`), AW-CONF-01 (`a18c1a486`) and DV-CONF-01 (`e197477cd`), which were merged before that review ran. The review found nothing Critical or High.

## Result

| Finding                                                                                             | Correction                                                                          | Proof                                                                     |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| A launch address the transport refuses left the status screen on "Checking" with no action (STW-25) | Any status failure leaves the outcome uncertain, with a check                       | stories-web `STW-25 shows an address the transport refuses as uncertain`  |
| A body breaking after a `401`/`404` became a retried `transport` failure                            | Stories and Story Play retry only with no response or a server failure              | stories-web `STW-5 … a refusal whose body breaks` (fails without the fix) |
| AW-5 accepted backslash dot segments such as `/a\..\..\\evil`                                       | Any `\` in any decoding is refused                                                  | authn-web AW-5 cases for the literal and encoded forms                    |
| AW-26 was recorded as met; only a running command is reported                                       | The statement is marked not built for unconfirmed recorded outcomes                 | set                                                                       |
| Viewer components were rebuilt each render, remounting links and losing focus (DV-5)                | Component maps built once per heading level                                         | document-viewer `DV-5 a focused link keeps focus` (fails without the fix) |
| A fragment was prefixed but not slugged (DV-7)                                                      | Fragments are slugged as headings are (`github-slugger`)                            | document-viewer `DV-7 … other casing`                                     |
| `headingLevel` 6 put headings at the caller's own level (DV-6)                                      | `HeadingLevel` is 1 to 5                                                            | types                                                                     |
| WH-9's note described tracing absent when reviewed                                                  | Web's tracing landed in WEB-CONF-02 (`79368b8d6`); WH-9 now cites Web's WEB-41 test | set                                                                       |
| Duplicate WH-16 test; no WH-1 fragment case                                                         | Removed; case added                                                                 | web-http tests                                                            |

**Recorded, not changed:** `isOwnerRefusal` is exported from authn-web's root, so importers load its sign-in client module; a light subpath is a later refinement.

## Verification

web-http 18 PASS; authn-web 54 PASS, 1 expected failure (AW-10), 4 todo; document-viewer 16 PASS, 1 todo; stories-web 44 PASS, 15 todo; story-play-web 53 PASS, 14 todo; library-web unchanged; consumers typecheck clean; `check:structure` PASS. Journeys NOT RUN.
