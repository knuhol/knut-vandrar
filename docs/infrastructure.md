# Infrastructure

Follow [repository authority](../AGENTS.md#authority) and the [security policy](../SECURITY.md).
Apply these checks wherever deployment, configuration or tooling lives.

## Repository ownership

- [knut-vandrar](https://github.com/knuhol/knut-vandrar) owns the application, its deployment
  workflows, application-specific infrastructure and database operations.
- The private [knut-infra](https://github.com/knuhol/knut-infra) repository owns shared VPS
  infrastructure and service configuration, including Traefik, Homepage, Uptime Kuma, ntfy and
  Umami. Keep shared service
  configuration and operational guides there. Reference them here where the application depends
  on a shared service.
- [knut-vandrar-design](https://github.com/knuhol/knut-vandrar-design) owns the canonical visual
  designs and design systems.
- [knut-vandrar-content](https://github.com/knuhol/knut-vandrar-content) is the private editorial
  workspace for multilingual hike articles and achievements, curated photo galleries, and Czech
  source content for trails and hiking areas, including structured facts, ratings and tags.
  Approved content is delivered separately through the application's restricted Editorial API.
  The application manages location translations.

## Engineering checks

- Trace build and runtime settings from [configuration sources](configuration.md) to their
  consumers. Check environment isolation, public exposure, mounts and deployment order.
- For CI and [deployment](vps-deployment.md), verify triggers, untrusted inputs, permissions,
  artifact provenance, branch protections and recovery after partial failure.
- For local services and storage, check [preview isolation](local-previews.md),
  [database generations](database-backups.md#database-generations) and
  [media transfers](media-transfers.md). Verify recovery only on authorized disposable stores.
- For [dependencies](dependency-maintenance.md) and tooling, check reproducibility, runtime
  compatibility and meaningful success and failure cases using the [existing checks](quality.md).
