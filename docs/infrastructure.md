# Infrastructure

Follow [repository authority](../AGENTS.md#authority) and the [security policy](../SECURITY.md).
Apply these checks wherever deployment, configuration or tooling lives.

- Trace build and runtime settings from [configuration sources](configuration.md) to their
  consumers. Check environment isolation, public exposure, mounts and deployment order.
- For CI and [deployment](vps-deployment.md), verify triggers, untrusted inputs, permissions,
  artifact provenance, branch protections and recovery after partial failure.
- For local services and storage, check [preview isolation](local-previews.md),
  [database generations](database-backups.md#database-generations) and
  [media transfers](media-transfers.md). Verify recovery only on authorized disposable stores.
- For [dependencies](dependency-maintenance.md) and tooling, check reproducibility, runtime
  compatibility and meaningful success and failure cases using the [existing checks](quality.md).
