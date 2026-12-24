import { beforeEach, expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/types.ts'
import { UserError } from './errors.ts'
import { createSettingsStore, validateSettings } from './settings.ts'
import { createMemoryHost, type MemoryHost } from './testing.ts'

let host: MemoryHost
beforeEach(() => { host = createMemoryHost(() => ({ status: 'missing' })) })

test('starts with defaults and round-trips', async () => {
  const store = createSettingsStore(host)
  expect(await store.get()).toEqual(DEFAULT_SETTINGS)
  expect(host.settings).toBe(null)
  const changed = { ...DEFAULT_SETTINGS, monthlyBudget: 50, timezone: 'Asia/Dhaka' }
  expect(await store.put({ monthlyBudget: 50, timezone: 'Asia/Dhaka' })).toEqual(changed)
  expect(await createSettingsStore(host).get()).toEqual(changed)
  expect(store.notice()).toBe(null)
})

test.each(['{ broken', '"text"', '[]'])('sets damaged settings aside once, with a notice until new ones are saved: %s', async text => {
  host.settings = text
  const store = createSettingsStore(host)
  expect(await Promise.all([store.get(), store.get()])).toEqual([DEFAULT_SETTINGS, DEFAULT_SETTINGS])
  expect(store.notice()).toMatch(/settings could not be read, so they were reset.*damaged-1/)
  await store.put({ theme: 'dark' })
  expect(store.notice()).toBe(null)
})

test('one value that cannot be used does not reset the others', async () => {
  host.settings = '{"privacy":true,"monthlyBudget":50,"weekStart":"friday","later":1}'
  const store = createSettingsStore(host)
  expect(await store.get()).toEqual({ ...DEFAULT_SETTINGS, privacy: true, monthlyBudget: 50 })
  expect(store.notice()).toMatch(/Some of your settings could not be used/)
  await store.put({ theme: 'dark' })
  expect(store.notice()).toBe(null)
  expect(await store.get()).toEqual({ ...DEFAULT_SETTINGS, privacy: true, monthlyBudget: 50, theme: 'dark' })
})

test('keeps the file and the last known settings while the file cannot be opened', async () => {
  host.settings = '{"privacy":true}'
  const store = createSettingsStore(host)
  await store.get()
  const read = host.readSettings
  host.readSettings = async () => { throw new Error('busy') }
  expect((await store.get()).privacy).toBe(true)
  expect(store.notice()).toMatch(/could not be opened/)
  await expect(store.put({ theme: 'dark' })).rejects.toThrow('the change was not saved')
  expect(host.settings).toBe('{"privacy":true}')
  host.readSettings = read
  expect((await store.get()).privacy).toBe(true)
  expect(store.notice()).toBe(null)
})

test('changes made at the same time are all kept', async () => {
  const store = createSettingsStore(host)
  await Promise.all([store.put({ theme: 'dark' }), store.put({ privacy: true })])
  expect(await store.get()).toMatchObject({ theme: 'dark', privacy: true })
})

test('explains invalid settings and failed saves', async () => {
  const store = createSettingsStore(host)
  await expect(store.put({ blockHours: 0 })).rejects.toMatchObject({ kind: 'invalid', message: expect.stringMatching(/Block length/) })
  host.writeSettings = async () => { throw new Error('disk full') }
  const failed = await store.put({ blockHours: 3 }).catch(error => error)
  expect(failed).toBeInstanceOf(UserError)
  expect(failed).toMatchObject({ kind: 'failed', message: expect.stringMatching(/could not be saved/) })
  expect((await store.get()).blockHours).toBe(5)
})

test('accepts valid values and drops unknown keys', () => {
  const valid = {
    timezone: null, weekStart: 'sunday', priceSource: 'offline', claudeCostMode: 'display', blockHours: 24,
    blockTokenLimit: 'max', monthlyBudget: 12.5, theme: 'dark', privacy: true,
  }
  expect(validateSettings({ ...valid, extra: 1 })).toEqual(valid)
  expect(validateSettings({ blockTokenLimit: 5000 })).toEqual({ blockTokenLimit: 5000 })
})

test.each([
  ['europe/london', 'Europe/London'], ['utc', 'UTC'], ['Asia/Kolkata', 'Asia/Kolkata'], ['Europe/Kyiv', 'Europe/Kyiv'], ['UTC', 'UTC'],
])('accepts timezone %s', (given, stored) => {
  expect(validateSettings({ timezone: given })).toEqual({ timezone: stored })
})

test.each([
  { timezone: 'PST' }, { timezone: 'IST' }, { timezone: 'SystemV/PST8PDT' },
  null, [], 'x', { timezone: 'Mars/Base' }, { timezone: '+06:00' }, { timezone: '--config' }, { timezone: 5 }, { weekStart: 'friday' },
  { priceSource: 'free' }, { claudeCostMode: '' }, { blockHours: 0 }, { blockHours: 25 }, { blockHours: '5' }, { blockHours: 2.5 },
  { blockTokenLimit: -1 }, { blockTokenLimit: 'min' }, { monthlyBudget: 0 }, { monthlyBudget: '5' }, { theme: 'pink' },
  { privacy: 'yes' }, { theme: undefined },
])('rejects %j', input => {
  expect(() => validateSettings(input)).toThrow()
})
