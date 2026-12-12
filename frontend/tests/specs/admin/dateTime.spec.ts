/** @jest-environment node */

import { execFileSync } from 'node:child_process'
import path from 'node:path'

import { hikeLocalTime, resolveLocalTime, utcOffsetLabel } from '@/admin/dateTime'

const zone = 'Europe/Stockholm'

describe('admin date/time conversion in Europe/Stockholm', () => {
  test.each([
    ['2026-01-15T12:34:56.123Z', '2026-01-15T13:34:56.123'],
    ['2026-07-15T12:34:56.123Z', '2026-07-15T14:34:56.123'],
    ['2026-12-31T23:30:00Z', '2027-01-01T00:30:00.000'],
  ])('displays %s as local time %s', (utc, local) => {
    expect(hikeLocalTime(utc, zone)).toBe(local)
  })

  test.each([
    ['2026-01-15T13:34', '2026-01-15T12:34:00.000Z'],
    ['2026-07-15T14:34:56.123', '2026-07-15T12:34:56.123Z'],
    ['2026-01-15T13:34:56', '2026-01-15T12:34:56.000Z'],
    ['2026-01-15T13:34:56.1', '2026-01-15T12:34:56.100Z'],
    ['2026-01-15T13:34:56.12', '2026-01-15T12:34:56.120Z'],
    ['2028-02-29T13:34', '2028-02-29T12:34:00.000Z'],
  ])('saves %s as UTC %s', (local, utc) => {
    expect(resolveLocalTime(local, zone)).toEqual({ kind: 'resolved', instant: utc })
  })

  test.each([
    ['February 30', '2026-02-30T10:00'],
    ['February 29 in a non-leap year', '2026-02-29T10:00'],
    ['hour outside range', '2026-01-15T24:00'],
    ['minute outside range', '2026-01-15T13:60'],
    ['empty input', ''],
    ['unrecognized date', 'invalid'],
    ['UTC suffix on a local time', '2026-01-15T10:00Z'],
    ['offset suffix on a local time', '2026-01-15T10:00+01:00'],
    ['submillisecond precision', '2026-01-15T13:34:56.1234'],
  ])('rejects local time with %s', (_case, value) => {
    expect(resolveLocalTime(value, zone)).toEqual({ kind: 'invalid' })
  })
})

const early = '2026-10-25T00:30:00.123456Z'
const late = '2026-10-25T02:30:00.123456+01:00'

test.each([
  [early, '2026-10-25T00:31:00.000Z'],
  [late, '2026-10-25T01:31:00.000Z'],
])('preserves the original precision and offset when editing %s', (original, edited) => {
  expect(resolveLocalTime('2026-10-25T02:30:00.123', zone, original)).toEqual({
    kind: 'resolved',
    instant: original,
  })
  expect(resolveLocalTime('2026-10-25T02:31', zone, original)).toEqual({
    kind: 'resolved',
    instant: edited,
  })
})

test('asks for an offset for a new overlap and rejects a spring gap', () => {
  expect(resolveLocalTime('2026-10-25T02:31', zone)).toEqual({
    kind: 'ambiguous',
    occurrences: [
      { instant: '2026-10-25T00:31:00.000Z', offset: 7_200_000 },
      { instant: '2026-10-25T01:31:00.000Z', offset: 3_600_000 },
    ],
  })
  expect(resolveLocalTime('2026-03-29T02:30', zone, early)).toEqual({ kind: 'gap' })
})

test('uses actual offsets, including a half-hour overlap and negative offsets', () => {
  // In 1980 Lord Howe used UTC+10:00, which matches neither occurrence in this overlap.
  const overlap = resolveLocalTime(
    '2026-04-05T01:40',
    'Australia/Lord_Howe',
    '1980-04-05T00:00:00Z',
  )
  expect(
    overlap.kind === 'ambiguous' && overlap.occurrences.map(({ offset }) => utcOffsetLabel(offset)),
  ).toEqual(['UTC+11:00', 'UTC+10:30'])
  expect(utcOffsetLabel(-12_600_000)).toBe('UTC-03:30')
})

test('uses the hike zone when the client clock runs in a different time zone', () => {
  const modulePath = path.resolve(__dirname, '../../../src/admin/dateTime.ts')
  const output = execFileSync(
    process.execPath,
    [
      '--input-type=commonjs',
      '--eval',
      `const { hikeLocalTime, resolveLocalTime } = require(${JSON.stringify(modulePath)});
       const zone = 'Europe/Stockholm';
       process.stdout.write(JSON.stringify([
         Intl.DateTimeFormat().resolvedOptions().timeZone,
         hikeLocalTime('2026-10-25T01:30:00Z', zone),
         resolveLocalTime('2026-10-25T02:31', zone, '2026-10-25T01:30:00Z'),
       ]));`,
    ],
    { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' },
  )
  expect(JSON.parse(output)).toEqual([
    'America/New_York',
    '2026-10-25T02:30:00.000',
    { kind: 'resolved', instant: '2026-10-25T01:31:00.000Z' },
  ])
})
