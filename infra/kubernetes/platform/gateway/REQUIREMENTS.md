# infra/kubernetes/platform/gateway requirements

- **ID prefix:** `GW`
- **Kind:** infrastructure unit
- **Owns:** the edge of a released environment: the Gateway that answers at its one address, the encryption there, the certificate, and what the applications are told about the caller.
- **Does not own:** which paths lead to which application ([application chart](../../charts/storyhand/REQUIREMENTS.md)), how the Gateway is exposed and the Gateway API itself ([release definition](../../REQUIREMENTS.md): KUB-8, KUB-10), limits on requests ([API](../../../../apps/api/REQUIREMENTS.md)).

## Purpose

The Gateway receives every request to a released environment at one address over HTTPS, and hands it to the routes that the applications attach.
Nothing is released today, and this unit is checked by rendering; what a run on a cluster showed is in the [README](../../README.md).
Consumers: the [application chart](../../charts/storyhand/REQUIREMENTS.md), and through it [Web](../../../../apps/web/REQUIREMENTS.md) and the [API](../../../../apps/api/REQUIREMENTS.md).

## Promises

- **GW-P1** **Between a person and us, everything is encrypted.** Whoever comes without encryption is sent to the encrypted address and gets nothing else. The certificate is renewed by itself, and when there is none, nobody is served unprotected. That a browser remembers to come back encrypted is not built yet.
  For: [the session is not to be read on its way](../../../../docs/architecture/threat-model.md#assets), [TLS is a release requirement](../../../../docs/system/security-boundaries.md#not-required), [Web](../../../../apps/web/REQUIREMENTS.md#not-required).
- **GW-P2** **One door, and only our pages behind it.** An environment has one address. Only the applications can put something behind it, and the controls of the Gateway cannot be reached there.
  For: [trust boundaries](../../../../docs/system/security-boundaries.md#trust-boundaries), [the application chart](../../charts/storyhand/REQUIREMENTS.md) (WL-6, WL-13).
- **GW-P3** **The applications learn who calls, and no record of it is kept.** Nobody can pretend to call from another place, and the Gateway writes down neither who came nor what they asked for. That the applications always get the caller's true address is not built yet: a cluster may put its own in the place of everybody's.
  For: [expensive work is limited per network origin](../../../../docs/system/performance-and-capacity.md#admission-and-bounds), [no private content in ordinary telemetry](../../../../docs/system/privacy-and-data-lifecycle.md#invariants), [the application chart](../../charts/storyhand/REQUIREMENTS.md) (WL-19), [the API](../../../../apps/api/REQUIREMENTS.md) (API-30).

## Interface

### Offers

| Name                                                   | Kind     | Statements             |
| ------------------------------------------------------ | -------- | ---------------------- |
| The Gateway, named by `gateway.name`, listener `https` | resource | GW-1, GW-2, GW-4, GW-7 |
| The client's address in `X-Forwarded-For`              | header   | GW-9                   |
| The certificate, in the Secret `<gateway.name>-tls`    | resource | GW-3, GW-6             |

### Errors

| Error                                                        | Means                                          | What changed                            | Statements |
| ------------------------------------------------------------ | ---------------------------------------------- | --------------------------------------- | ---------- |
| `hostname is required`, `issuer.issuer is required`          | The environment lacks a value; rendering stops | Nothing                                 | GW-1, GW-3 |
| The status of the listener `https` says that it is not ready | There is no certificate                        | No page is served; HTTP still redirects | GW-6       |

### Configuration

The values and their defaults are in [`environments/defaults.yaml`](../../environments/defaults.yaml).

| Setting                     | Required | Checked by | Statements |
| --------------------------- | -------- | ---------- | ---------- |
| `hostname`                  | Yes      | Rendering  | GW-1       |
| `gateway.name`              | No       | Nothing    | GW-1       |
| `namespaces.apps`           | No       | Rendering  | GW-4       |
| `tls.issuer`, `tls.localCa` | No       | Rendering  | GW-3       |
| `certManager.provided`      | No       | Nothing    | GW-8       |

## Required behavior

### One door

- **GW-1** One Gateway, run by an implementation of the Gateway API at a pinned version, answers under the name and for the hostname that the values give it. (for GW-P2)
- **GW-4** Only routes from the namespaces that the values allow attach to the Gateway.
  Without it, anything else in the cluster could answer at our address. (for GW-P2)
- **GW-5** The dashboard and the administrative endpoints of the implementation are not reachable through the Gateway or from outside the cluster. (for GW-P2)

### Encryption

- **GW-2** The Gateway ends TLS on its HTTPS listener; its HTTP listener only redirects to HTTPS. (for GW-P1)
- **GW-3** cert-manager, at a pinned version, issues the Gateway's certificate from the issuer that the values name, and renews it before it expires.
  The issuer is a local authority on Kind and a public ACME one when hosted. (for GW-P1)
- **GW-8** Where the values say that the cluster provides cert-manager, none is installed.
  Without it, two of them would fight over the same certificate, and the address could be left without one. (for GW-P1)
- **GW-6** If the certificate cannot be issued, the HTTPS listener reports in the Gateway's status that it is not ready, and no page is served, encrypted or not. (demonstration)
  Without it, nobody would see why people get no answer. (for GW-P1)
- **GW-7** Every answer over HTTPS carries `Strict-Transport-Security`, so a browser that has been here once comes back only over HTTPS. (not built)
  Without it, somebody on the same network could catch the first unencrypted request of each visit. (for GW-P1)

### The caller

- **GW-9** The Gateway tells the applications, as the client's, the address from which the client connected, and drops any that the request names. (not built: the true address behind a node or a load balancer)
  Without it, everybody would share one limit, or a caller could escape it. (for GW-P3)
- **GW-10** The Gateway writes no record of single requests: no address of a client and no URL.
  Where an environment has a proxy of its own in front, that one is set to write none either.
  Without it, the URL of an open stream, with its private mark of the session, would stand in a log. (for GW-P3)

## Services

None: the unit is the values of upstream charts and a small chart, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data                                               | Kept until                    | Erased by    | Statements |
| -------------------------------------------------- | ----------------------------- | ------------ | ---------- |
| The certificate and its key, in a Secret           | Its renewal replaces it       | cert-manager | GW-3       |
| The local authority and its key, where one is used | Its renewal, within ten years | cert-manager | GW-3       |

## Invariants

None: every rule that always holds stands under Required behavior.

## Bounds

None: this unit sets no limit of its own; the size and rate of requests are limited by the [API](../../../../apps/api/REQUIREMENTS.md), and memory by the [release definition](../../REQUIREMENTS.md) (KUB-23).

## Best effort

None: a request is handed on or refused, and nothing is kept here that could be lost.

## Concerns

| Concern                   | Answer                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Authorization             | GW-4, GW-5; who may see a page is the [API's](../../../../apps/api/REQUIREMENTS.md).                                                                         |
| Untrusted input           | GW-9; every other header but those of WL-15 is handed on for the applications to judge.                                                                      |
| Secrets and personal data | GW-10; the key of the certificate stays in its Secret.                                                                                                       |
| Concurrent calls          | None: requests do not touch each other here.                                                                                                                 |
| Repetition and retry      | None: no retry is configured, so a request is handed on once.                                                                                                |
| A dependency fails        | GW-6                                                                                                                                                         |
| Atomicity                 | None: nothing here changes data.                                                                                                                             |
| Retention and erasure     | GW-10: nothing about a person is kept.                                                                                                                       |
| Telemetry                 | GW-10; its counts are for the [release observability](../observability/REQUIREMENTS.md) (OBR-2), which is not built and not admitted here yet.               |
| Paid or external calls    | GW-3: the public issuer is asked only for a due certificate. Traefik asks its maker once a day for a newer version, which is on by default. Nothing is paid. |

## Not required

- DNS records, a web application firewall or limits on requests at the edge.
- More than one Gateway or hostname.
- Removing the headers of a trace that a browser sends: the route does it ([WL-15](../../charts/storyhand/REQUIREMENTS.md)).

## Open questions

### Defects to fix

- **GW-7:** no route and no setting adds the header.
- **GW-9:** the true address can be lost in two ways. The Service leaves `externalTrafficPolicy` at its default, with which a cluster may replace the client's address [with that of a node](https://kubernetes.io/docs/tutorials/services/source-ip/). And a hosted load balancer may open a connection of its own. All people behind one address then share the limits of one ([API-30](../../../../apps/api/REQUIREMENTS.md)). Target: `Local`, with a Traefik Pod on every node that is sent traffic, because the others drop it; and behind such a balancer the PROXY protocol, believed from that balancer only. This was rendered and not tried on a cluster.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

No question was found.
