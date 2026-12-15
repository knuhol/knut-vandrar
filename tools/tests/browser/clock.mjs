/** Advance from a fixed epoch so the server can expire short-lived request deadlines. */
import { mock } from 'node:test'

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-06-08T12:00:00Z') })
setInterval(() => mock.timers.tick(100), 100).unref()
