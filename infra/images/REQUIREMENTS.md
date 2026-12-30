# infra/images requirements

- **ID prefix:** `IMG`
- **Kind:** infrastructure unit
- **Owns:** the release images of Web, API and Worker, what is in them and what is not, and how they are published.
- **Does not own:** reproducible builds and declared dependencies in general ([engineering system](../../docs/system/engineering-environment.md#engineering-system)), how images are referenced and run ([release definition](../kubernetes/REQUIREMENTS.md), KUB-9; [application workloads](../kubernetes/charts/storyhand/REQUIREMENTS.md)), or what the applications do ([apps](../../apps/)).

## Purpose

This unit produces the immutable images that the release definition deploys, identical for every environment, and publishes them to a registry by digest.
Consumers: the [application chart](../kubernetes/charts/storyhand/REQUIREMENTS.md), and the operator who [deploys a version](../../docs/runbooks/release/deploy.md).

## Promises

- **IMG-P1** **What was reviewed is what runs.** An image is built only from one state of the source and from parts that are fixed exactly, and says which state that was.
  For: [artifacts are identified by content](../../docs/system/compatibility-and-delivery.md#rollout), [reproducible builds](../../docs/system/engineering-environment.md#engineering-system), [third-party code](../../docs/system/security-boundaries.md#third-party-code).
- **IMG-P2** **Nothing secret goes out, and nothing that only developers need.** An image holds no password, no tests and no tools of developers, and its program has no special rights on the machine. Two gaps are left: a private file in an application's folder reaches the builder, though not the image, and the API's image still holds the source and the tests of our packages.
  For: [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials), [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation), [the API](../../apps/api/REQUIREMENTS.md) (API-P8, API-82).
- **IMG-P3** **One image for every place.** What was tried on a workstation is, bit for bit, what runs for people. Where it runs is told to it only when it starts.
  For: [environment parity](../../docs/system/compatibility-and-delivery.md#environment-parity), [the release definition](../kubernetes/REQUIREMENTS.md) (KUB-P1).
- **IMG-P4** **A release finds everything it needs in its images.** That is the programs, the commands that a release runs beside them, and the texts that we wrote for it, such as the ready-made Storytellers. A program hears when it is told to stop. The texts are not built yet.
  For: [the application chart](../kubernetes/charts/storyhand/REQUIREMENTS.md) (WL-7, WL-16, WL-22, WL-26, WL-29, WL-38), [Content Packages](../../packages/domain/content-packages/REQUIREMENTS.md#defects-to-fix), [the Worker](../../apps/worker/REQUIREMENTS.md) (WRK-48).
- **IMG-P5** **Publishing is one step with a clear answer.** The operator names a state of the source and gets the exact name of every image, or learns which one failed.
  For: [operable by a person](../../docs/system/observability-and-operability.md#operator-control), [the release definition](../kubernetes/REQUIREMENTS.md) (KUB-9).

## Interface

### Offers

| Name                                                                               | Kind    | Statements                             |
| ---------------------------------------------------------------------------------- | ------- | -------------------------------------- |
| `Dockerfile.api`: the API, the migration, `reconcile` and `clear-expired` commands | image   | IMG-1 to IMG-6, IMG-8, IMG-12, IMG-13  |
| `Dockerfile.web`: Web                                                              | image   | IMG-1 to IMG-4, IMG-6, IMG-8, IMG-13   |
| `Dockerfile.worker`: the Worker                                                    | image   | IMG-1 to IMG-4, IMG-6 to IMG-8, IMG-13 |
| `pnpm images:publish <registry>`                                                   | command | IMG-9                                  |

### Errors

| Error                                    | Means                                                     | What changed     | Statements |
| ---------------------------------------- | --------------------------------------------------------- | ---------------- | ---------- |
| Docker names the step that failed        | The source does not build, or the lockfile does not match | No image is made | IMG-1      |
| `BUILD_ID is required`                   | `BUILD_ID` was not given                                  | No image is made | IMG-8      |
| `<image>: build failed` or `push failed` | That image is not in the registry                         | No digest for it | IMG-9      |
| `git failed: …` or `tar failed: …`       | The source of the revision could not be read              | Nothing is built | IMG-9      |

### Configuration

| Setting                                  | Required                 | Checked by      | Statements   |
| ---------------------------------------- | ------------------------ | --------------- | ------------ |
| `BUILD_ID`, a build argument             | Yes, the source revision | Each Dockerfile | IMG-6, IMG-8 |
| The registry, an argument of the command | Yes                      | The command     | IMG-9        |

## Required behavior

### Building

- **IMG-1** Each image builds from the repository root, from a base image pinned by digest, with the pinned package manager and the lockfile, installing only the pruned workspace of its application. (for IMG-P1, IMG-P2)
- **IMG-8** Every image carries the source revision it was built from as its `org.opencontainers.image.revision` label; without a revision the build fails.
  Without it, nobody could say which source a running program came from. (for IMG-P1)
- **IMG-6** The source revision is the only build argument, and no deployment origin enters an image; the Web image has no API origin built in.
  So one image serves every environment. (for IMG-P3)

### What stays out

- **IMG-2** No secret, credential or environment file enters an image. (for IMG-P2)
- **IMG-14** Environment files and private keys are kept out of the build context in every folder. (not built: outside the root of the repository)
  Without it, one that a developer left beside an application is handed to the builder and stays in its cache. (for IMG-P2)
- **IMG-3** Each runtime image runs as a nonroot numeric user. (for IMG-P2)
- **IMG-4** Each runtime image holds production build output and production dependencies only: no first-party source maps, compiler state, tests or development entry points. (not built: the API image without the packages' sources and tests)
  Nor does it hold the assets of the API's description page, which only local entry points serve ([API-82](../../apps/api/REQUIREMENTS.md)). (for IMG-P2)

### What a release needs

- **IMG-5** The API image carries the migration command that the migration Job runs (WL-7), the history of migrations that the Job names to it, the `reconcile` command that the billing repair runs (WL-22), and the `clear-expired` command that clears expired sign-ins (WL-38). (for IMG-P4)
- **IMG-13** Each runtime image starts its application directly with Node.
  Without it, a shell in between would keep the signal to stop for itself, and people would be cut off (WL-16). (for IMG-P4)
- **IMG-7** The Worker image is built like the others.
  It carries its Workflows as a bundle made from the same source, with its only source map and no source text, and names the file in `WORKFLOW_BUNDLE_PATH`.
  Without the bundle, the Worker of a release refuses to start ([WRK-48](../../apps/worker/REQUIREMENTS.md)). (for IMG-P4)
- **IMG-12** The API image carries the starter content release of its source revision in its file system, and an image of the release carries the built-in Storytellers with the command that publishes them. (not built)
  Without it, a released environment has neither a prompt nor a Storyteller to begin with. (for IMG-P4)

### Publishing

- **IMG-9** One command builds the images of the checked-out revision, pushes them to the registry the caller names and reports each image's digest for the environment's values (KUB-9).
  If a build or push fails, it reports which image failed and reports no digest for it.
  What is not committed never gets into an image. (for IMG-P1, IMG-P5)

## Services

None: the unit is a set of Dockerfiles; its few scripts serve the build and hold no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md).

## Owned data

None: a build leaves only images, which the registry of the environment keeps.

## Invariants

None: what never enters an image stands under [What stays out](#what-stays-out).

## Bounds

None: nothing here limits the size or the time of a build, and no page asks for it.

## Best effort

None: a build makes the whole image or fails.

## Concerns

| Concern                   | Answer                                                                                          |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| Authorization             | None: whoever has the source may build; who may push is decided by the registry.                |
| Untrusted input           | IMG-1: third-party code comes in only as the lockfile and the digests fix it.                   |
| Secrets and personal data | IMG-2, IMG-14                                                                                   |
| Concurrent calls          | None: two builds share only Docker's cache, which Docker guards.                                |
| Repetition and retry      | IMG-9; an image that is pushed twice keeps its digest, one that is built again may get another. |
| A dependency fails        | IMG-9                                                                                           |
| Atomicity                 | IMG-9: each image by itself; an environment names only the digests that were reported.          |
| Retention and erasure     | None: old images are the registry's.                                                            |
| Telemetry                 | None: a build reports to whoever runs it; IMG-8 is what an operator later reads.                |
| Paid or external calls    | None: only public packages and base images are fetched.                                         |

## Not required

- Multi-architecture images, image signing or a software bill of materials.
- Distributing images onto cluster nodes: nodes pull from a registry ([KND-4](../kind/REQUIREMENTS.md#images-and-secrets)).

## Open questions

### Defects to fix

- **IMG-14:** `.dockerignore` names `.env`, `.env.*`, `*.pem` and `*.key` without `**/`, so Docker applies them in the root only. A build with such files in `apps/api/` handed all of them to the builder; the step that reduces the source to one application then left them out, so none reached the image. None lies there today.
- **IMG-4:** the API's Dockerfile removes the source and the tests of `apps/api` only. The `src/` folders of the packages it uses, with their tests beside the code, are copied into the image. An image of f73d5ad06 held 500 such test files, and tools of developers beside them: Next.js, Turbo, the linter and three versions of TypeScript, in 1.6 GB. The second installation of the build, which should leave these out, does not remove them.
- **IMG-12:** `.dockerignore` keeps the whole folder `content` out. What waits for it: [the ready-made prompts](../../packages/domain/content-packages/REQUIREMENTS.md#defects-to-fix) and the built-in Storytellers ([WL-29](../kubernetes/charts/storyhand/REQUIREMENTS.md#telling-stories)).
- **Defect:** no job of CI builds an image, and the test of the images only compares the text of the Dockerfiles. A change that breaks an image, or lets a serious known security hole into it, is first seen on the day of the release. Decides: the tech lead, how. Waits: IMG-P1, IMG-1, IMG-2, IMG-5, IMG-13 ([#329](https://github.com/DenisSkulovic/offscreen-rpg/issues/329)).

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** what is still needed of `distribution/` and `release/`? They serve the cluster before this one or nobody ([known gaps](README.md#known-gaps)). Recommended: retire them with the superseded release source. Decides: the tech lead, under its own work item. Waits: KND-4.
