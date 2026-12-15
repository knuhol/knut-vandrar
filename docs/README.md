# Knut vandrar developer documentation

Knut vandrar is a multilingual publishing and tracking application for hiking trips. The public
website presents hike reports, routes, photographs, and live progress. The authenticated admin
interface manages content, and Field provides operational controls for hikes in progress.

The application uses Next.js, React, TypeScript, and SCSS Modules for the web frontend. FastAPI
exposes the HTTP API, SQLAlchemy manages database access, Alembic manages schema revisions, and
PostgreSQL stores application records. Docker Compose runs the local stack and the VPS deployments.

## Get started

Follow [Local development](local-development.md) to start the application and install the
development tools. Use the [engineering standards](engineering-checks.md) and
[verification guide](quality.md) when preparing a change.

## Application and domain

| Guide                                                                                                                      | Coverage                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [Architecture](architecture.md)                                                                                            | Application components, data ownership, publication, editor writes, and derived hike data |
| [Backend](../backend/README.md)                                                                                            | HTTP API, authorization, managed translations, media endpoints, and database tests        |
| [Frontend](../frontend/README.md)                                                                                          | Routing, rendering, UI conventions, and frontend tests                                    |
| [Admin and Field](admin-ui.md)                                                                                             | Editor layout, saves, validation, search, and field operations                            |
| [Route imports and metrics](track-imports.md)                                                                              | Templates, GPX and KML imports, ordering, and distance and elevation calculations         |
| [Maps](dynamic-maps.md), [locator geography](hike-locator-geography.md), and [accommodation icons](accommodation-icons.md) | Map rendering, live overlays, and geographic data                                         |
| [Search and sharing](search-and-sharing.md) and [analytics](analytics.md)                                                  | Public metadata, indexing, social previews, and Umami                                     |

## Operations

| Guide                                                                             | Coverage                                                 |
| --------------------------------------------------------------------------------- | -------------------------------------------------------- |
| [Configuration](configuration.md)                                                 | Environment files, public settings, and key custody      |
| [Dependency maintenance](dependency-maintenance.md)                               | Monthly repository updates and critical alerts           |
| [VPS maintenance](vps-maintenance.md)                                             | Owner-operated host and project maintenance              |
| [VPS deployment](vps-deployment.md)                                               | Routing, deployment environments, and release workflow   |
| [Database backups](database-backups.md) and [media transfers](media-transfers.md) | Matched snapshots, restore, synchronization, and cleanup |
| [Tracking recovery](tracking-recovery.md)                                         | Diagnosing Garmin inReach polling and feed gaps          |
| [Security policy](../SECURITY.md) and [threat model](threat-model.md)               | Security invariants, review scope, and private reporting |

The [browser downloader extensions](../tools/downloader-extensions.md) build and ship independently.
See [licensing and attribution](licensing.md) for software, editorial content, and map assets.
