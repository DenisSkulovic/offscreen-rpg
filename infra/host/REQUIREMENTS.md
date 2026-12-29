# infra/host requirements

- **ID prefix:** `HST`
- **Kind:** infrastructure unit
- **Owns:** the check that says whether a developer's computer is ready for this repository, and the setup that installs the few system packages it needs.
- **Does not own:** the services of a checkout and the refusal to start them ([infra/development](../development/REQUIREMENTS.md)), which versions of Node and pnpm are used ([engineering system](../../docs/system/engineering-environment.md#engineering-system)), or the cluster of a release ([infra/kind](../kind/REQUIREMENTS.md)).

## Purpose

This unit tells a person with a fresh copy of the repository whether their computer can run Storyhand, and what it lacks.
Consumers: a new contributor, by the [guide to run Storyhand locally](../../docs/guides/fresh-clone-bootstrap.md#first-run), and coding agents.

## Promises

- **HST-P1** **A person learns what their computer lacks before anything fails.** One command says what is missing or wrong and where the official instructions are, and calls the computer ready only when it found nothing. Three gaps are left: one fault is not named, a fault of Docker hides others, and tools are demanded that daily work does not need.
  For: [run Storyhand locally](../../docs/guides/fresh-clone-bootstrap.md#first-run), [pinned tools](../../docs/system/engineering-environment.md#engineering-system), [truthful results](../../docs/system/engineering-environment.md#verification), [room on the computer](../../docs/system/performance-and-capacity.md#admission-and-bounds).
- **HST-P2** **Nothing is installed that nobody asked for.** Looking changes nothing. Only an explicit option installs, and only a few packages of the operating system; everything else the person installs. One gap is left: the look can make pnpm, the program that fetches the libraries of the repository, download another version of itself.
  For: [run Storyhand locally](../../docs/guides/fresh-clone-bootstrap.md#first-run), [explicit lifecycle](../../docs/system/engineering-environment.md#local-environments), [third-party code](../../docs/system/security-boundaries.md#third-party-code).
- **HST-P3** **An unsupported computer is named as such.** Its user is told at once, instead of following instructions that were never tried there.
  For: [the supported computer](../../docs/guides/fresh-clone-bootstrap.md#prerequisites), [truthful results](../../docs/system/engineering-environment.md#verification).

## Interface

### Offers

| Name                                 | Kind    | Statements                             |
| ------------------------------------ | ------- | -------------------------------------- |
| `check.sh`                           | command | HST-1 to HST-9, HST-11, HST-13, HST-14 |
| `setup.sh`                           | command | HST-9, HST-11 to HST-13                |
| `setup.sh --install-system-packages` | command | HST-10, HST-13                         |

### Errors

Both commands end with status 1 when the computer is not ready, and with status 2 when they refuse to look.

| Error                                               | Means                                            | What changed                            | Statements   |
| --------------------------------------------------- | ------------------------------------------------ | --------------------------------------- | ------------ |
| `<tool> MISSING`                                    | The tool is not installed, or not found          | Nothing                                 | HST-2, HST-8 |
| `Node: expected …`, `pnpm: expected …`              | Another version than the pinned one              | Nothing                                 | HST-3        |
| `Docker …`, with the reason                         | Docker Desktop does not answer, or is not in use | Nothing                                 | HST-4        |
| `<tool>: version probe failed`, `PyYAML missing`    | The tool is there and does not work              | Nothing                                 | HST-7, HST-8 |
| `Insufficient available memory …`                   | Too little memory is free, or it cannot be read  | Nothing                                 | HST-5        |
| `NOT_IMPLEMENTED: …`                                | This kind of computer is not supported           | Nothing                                 | HST-13       |
| `Unexpected arguments`; from `setup.sh` no line yet | The command was not understood                   | Nothing                                 | HST-11       |
| `BLOCKED: …`, from `setup.sh` after the lines above | The computer is not ready; the page to follow    | Nothing, or the packages were installed | HST-12       |

### Configuration

| Setting                                                 | Required       | Checked by | Statements |
| ------------------------------------------------------- | -------------- | ---------- | ---------- |
| `.node-version`, and `packageManager` in `package.json` | Yes            | `check.sh` | HST-3      |
| `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_TLS_VERIFY`    | Must be absent | `check.sh` | HST-4      |

## Required behavior

"The check" is `check.sh`; "setup" is `setup.sh`.

### What the check finds

- **HST-1** The check needs nothing but Bash and the basic commands of Ubuntu to list the missing tools: neither Node nor pnpm, nor the installed dependencies of the repository. (inspection)
  Without it, a person who lacks them would see an error instead of the list. (for HST-P1)
- **HST-2** One run of the check names all missing tools, or, when none is missing, everything else that is wrong. (not built: a fault of Docker hides the others)
  Without it, a person would repair one, run it again and learn of the next. (for HST-P1)
- **HST-3** When Node or pnpm answers in this checkout with another version than the pinned one, the check names the expected version and fails. (inspection) (for HST-P1)
- **HST-4** The check fails unless Docker Desktop answers, by a local connection that no environment variable redirects. (inspection)
  Without it, the services of a checkout could be started on another computer. (for HST-P1)
- **HST-5** The check prints the free memory and the free disk, and fails when less memory is free than the [policy value](#bounds), or when the memory cannot be read. (inspection)
  Whether the free disk is enough is left to the person.
  Without it, the services would start on a computer that they bring to a halt. (for HST-P1)
- **HST-6** The check says `READY` and ends with status 0 only when it found nothing wrong, and says beside it that no cluster or platform was tried. (inspection) (for HST-P1)
- **HST-7** Whatever makes the check fail is named in a line of its own. (not built: a Helm of another version than 3 or 4)
  Without it, a person sees a failure and cannot tell what to repair. (for HST-P1)
- **HST-8** Only a tool that is needed to run Storyhand locally, or to test it, makes the check fail; the absence of any other, such as those of the release's cluster, is only reported. (not built)
  [Daily development needs no orchestrator](../../docs/system/engineering-environment.md#local-environments). (for HST-P1)

### What is left alone

- **HST-9** The check, and setup without an option, install, download and change nothing. (not built: pnpm) (for HST-P2)
- **HST-10** Only `--install-system-packages` installs, and only packages that `setup.sh` names, with what they depend on, from the package sources that Ubuntu is set up with. (inspection) (for HST-P2)
- **HST-11** An unknown or surplus argument is refused, with a line that says so, before anything is looked at or changed. (not built: the line from setup)
  Without it, a mistyped option would look like an answer about the computer. (for HST-P1)
- **HST-12** When the check fails, setup names the page that holds the official instructions for each tool it does not install, and fails too. (inspection)
  Without it, a person is left to fetch programs from wherever a search leads. (for HST-P1)

### Which computers

- **HST-13** On any computer but Windows with WSL2 and Ubuntu 24.04 on x86-64, both commands say `NOT_IMPLEMENTED` and stop before they look for a tool or install one. (inspection) (for HST-P3)

## Services

None: the unit is three short scripts that a person runs, with no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#files).

## Owned data

None: the scripts write no file; what is installed belongs to the computer's owner.

## Invariants

None: what is never changed stands under [What is left alone](#what-is-left-alone).

## Bounds

- **HST-14** **Limit:** the check waits at most 10 seconds for each answer of Docker, Kind, `kubectl` and Helm, and then counts it as a failure. (inspection)
  Without it, a Docker that hangs would leave the person without any answer. (for HST-P1)

| Policy value               | Value                               | Serves |
| -------------------------- | ----------------------------------- | ------ |
| Memory that has to be free | 4096 MiB, in [`check.sh`](check.sh) | HST-5  |

## Best effort

None: the check finds a fault or it does not; what it does not look for is under [Not required](#not-required).

## Concerns

| Concern                   | Answer                                                                                          |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| Authorization             | HST-10: Ubuntu itself asks for administrator rights; everything else needs none.                |
| Untrusted input           | HST-11                                                                                          |
| Secrets and personal data | None: the scripts read no file with a secret, and print versions, memory and disk only.         |
| Concurrent calls          | None: two checks only read, and Ubuntu's package manager lets one installation run at a time.   |
| Repetition and retry      | HST-9, HST-10: a repeated installation finds the packages there, and may bring them up to date. |
| A dependency fails        | HST-4, HST-7, HST-14; when Ubuntu's package manager fails, setup stops with its message.        |
| Atomicity                 | None: an installation that breaks off is completed by running it again.                         |
| Retention and erasure     | None: nothing is stored.                                                                        |
| Telemetry                 | None: the commands print to the person who runs them.                                           |
| Paid or external calls    | HST-9, HST-10: free packages are fetched, and nothing is bought.                                |

## Not required

- Installing or updating Docker Desktop, Node, pnpm or the Kubernetes tools, a second Docker engine inside WSL, or changing a setting of Windows.
- macOS, or Windows without WSL ([engineering environment](../../docs/system/engineering-environment.md#not-required)).
- Every tool of a release: the [runbook](../../docs/runbooks/release/create-cluster.md#preconditions) that needs them looks for them itself.
- Refusing to start services when memory or disk is short: that is for the command that starts them ([DEV-32](../development/REQUIREMENTS.md#services)).
- Proof that Storyhand runs: `READY` speaks of the computer only.

## Open questions

### Defects to fix

The target is settled; only the way there is open. All were read in the scripts, not run.

- **HST-2:** a fault of Docker ends the check at once, so faults of Kind, `kubectl`, Helm, PyYAML and memory come to light only in the next run.
- **HST-7:** a Helm of another version than 3 or 4 makes the check fail, and only its version is printed, with no word that it is the fault.
- **HST-8:** the check fails without Kind, `kubectl` and Helm, which only the release needs, and without PyYAML, which no program of the repository uses. The guide names none of them as a prerequisite, and a newcomer cannot get past its first step without them.
- **HST-9:** the check asks `pnpm --version` inside the checkout. A pnpm of another version then downloads the pinned one and answers in its place, so the check changes the computer.
- **HST-11:** `setup.sh` ends without a word when it is given an argument that it does not know.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** is Linux without Windows to be supported? The [system page](../../docs/system/engineering-environment.md#not-required) excludes only other computers, and `pnpm dev` accepts Docker on such a Linux; both commands here refuse it. Recommended: support it when a contributor has one. Decides: the tech lead. Waits: HST-13.
- **Needs clarification:** should the check refuse a checkout on a Windows drive? The [guide](../../docs/guides/fresh-clone-bootstrap.md#prerequisites) demands the Linux file system, and nothing looks at it. Recommended: yes. Decides: the tech lead. Waits: HST-P1.
- **Needs clarification:** how much memory and disk must be free for daily work? The memory here is that of the older release cluster, a full disk does not keep the check from saying `READY`, and the start of services has no value yet. Recommended: settle it together with [DEV-32](../development/REQUIREMENTS.md#defects-to-fix). Decides: the tech lead. Waits: HST-5.
