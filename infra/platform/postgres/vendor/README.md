# Pinned upstream operator artifact

This directory holds the byte-for-byte CloudNativePG 1.30.2 upstream release manifest, `cnpg-1.30.2.yaml`. Its expected SHA-256 is:

```
ea4cc355b394e10661d30c6b409cefb19029dd973bccb76b1ed8c789985bc68c
```

The file is committed. Baseline ensure fails closed if it is missing or different. To restore it, take the exact upstream release asset, never a rendered chart or reserialized YAML, and verify it before staging:

```bash
printf '%s  %s\n' ea4cc355b394e10661d30c6b409cefb19029dd973bccb76b1ed8c789985bc68c infra/platform/postgres/vendor/cnpg-1.30.2.yaml | sha256sum -c -
```
