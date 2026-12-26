# Gateway platform requirements

Component requirements of `infra/kubernetes/platform/gateway/`, ID prefix `GW`. **Owns:** the edge of the release environment: the Gateway API implementation, the Gateway, TLS and its certificates. **Does not own:** the routes to the applications ([application workloads](../../charts/storyhand/REQUIREMENTS.md)); how the Gateway is exposed and the Gateway API CRDs ([release definition](../../REQUIREMENTS.md), KUB-8, KUB-10); request admission, which the applications own ([API](../../../../apps/api/README.md)). The source map is in the [README](README.md).

## Purpose

Receive every request to the release environment on one hostname over HTTPS and pass it to the routes that applications attach.

## Required behavior

- **GW-1** A Gateway API implementation at a pinned version and one Gateway, named in values, for the hostname named in values.
- **GW-2** The Gateway terminates TLS on its HTTPS listener; its HTTP listener only redirects to HTTPS.
- **GW-3** cert-manager, at a pinned version, issues the Gateway's certificate from the issuer named in values (a local certificate authority on Kind, a public ACME issuer when hosted) and renews it before it expires. An environment may declare cert-manager provided by the cluster.
- **GW-4** Only routes from the namespaces the values allow attach to the Gateway.
- **GW-5** The implementation's dashboard and administrative endpoints are not reachable through the Gateway or from outside the cluster.
- **GW-6** If the certificate cannot be issued, the HTTPS listener reports not ready in the Gateway's status, and the HTTP listener keeps redirecting; no unencrypted route is served. (demonstration)
- **GW-7** Every answer over HTTPS carries `Strict-Transport-Security`, so a browser that has been here once comes back only over HTTPS. (not built)

## Not required

- DNS records, a web application firewall or edge rate limiting.
- More than one Gateway or hostname.
