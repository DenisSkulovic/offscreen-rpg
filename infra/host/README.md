# Host preparation

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Run from a fresh clone, before Node or pnpm is installed:

```bash
bash infra/host/check.sh
bash infra/host/setup.sh
```

Supported setup: [Windows + WSL2 Ubuntu 24.04 x86-64](windows-wsl/README.md). [Native Linux](linux/README.md) and [macOS](macos/README.md) are not supported.

## Files

| Path                                                                  | Holds                                                                      |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [`check.sh`](check.sh)                                                | The check of the computer                                                  |
| [`setup.sh`](setup.sh)                                                | The installation of system packages on request, then the check             |
| [`profile.sh`](profile.sh)                                            | Which kind of computer this is, for both                                   |
| [`windows-wsl/`](windows-wsl/README.md)                               | How to prepare the supported computer, with the official page of each tool |
| [`linux/`](linux/README.md), [`macos/`](macos/README.md)              | What support of the other two would need                                   |
| [`tests/host-scripts.test.ts`](tests/host-scripts.test.ts)            | The cases that are not built yet, by name                                  |
| [`tests/check.integration.ts`](tests/check.integration.ts)            | The check run with stand-in tools; the rest is checked by reading          |

## Known gaps

HST-2, HST-8, HST-9 and HST-11 are not fully met ([defects to fix](REQUIREMENTS.md#defects-to-fix)).
