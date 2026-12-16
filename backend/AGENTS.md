# Backend

Read the [backend guide](README.md), [architecture](../docs/architecture.md) and
[security policy](../SECURITY.md). Apply the same rules to workers, backend tools and tests.

Trace the request or job through authorization, domain logic, the transaction and its response
or retry. Check private and published reads, concurrent updates, failure recovery and preservation
of original data. Keep API changes consistent with their generated contracts and callers.

Follow the [verification guide](../docs/quality.md) for disposable fixtures, migrations and
PostgreSQL checks. Check stored data across schema changes and use the
[backup guide](../docs/database-backups.md#database-generations) for generation boundaries.
