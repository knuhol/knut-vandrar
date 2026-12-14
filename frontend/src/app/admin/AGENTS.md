# Working on admin and Field

Follow the [root](../../../../AGENTS.md) and [frontend](../../../AGENTS.md) instructions.
Read the [admin UI guide](../../../../docs/admin-ui.md) before changing any admin
interface or shared code. It owns the visual, interaction and editing contracts.
Get an explicit owner decision before changing a confirmed principle.

Trace the affected resource from its metadata through the component and the save
or read path. Verify keyboard interaction, validation, pending state, failure
and retry using the [quality guide](../../../../docs/quality.md). Update the
owning guide and regression coverage with any approved contract change.
