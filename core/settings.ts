import { DEFAULT_SETTINGS, type Settings } from '../shared/types.ts'
import { UserError } from './errors.ts'
import type { Host } from './host.ts'

const oneOf = (...values: unknown[]) => (value: unknown) => values.includes(value)
const positive = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0

// Old short names that JavaScript knows but ccusage refuses
const REFUSED = /^(ACT|AET|AGT|ART|AST|BET|BST|CAT|CNT|CST|CTT|EAT|ECT|IET|IST|JST|MIT|NET|NST|PLT|PNT|PRT|PST|SST|VST|US\/Pacific-New|SystemV\/.*)$/i

function isTimezone(value: unknown): boolean {
  if (typeof value !== 'string' || !/^[A-Za-z]/.test(value) || REFUSED.test(value)) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** europe/london becomes Europe/London; other names for a zone, such as Asia/Kolkata, stay as chosen. */
function fixCase(timezone: string): string {
  const canonical = new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone
  return canonical.toLowerCase() === timezone.toLowerCase() ? canonical : timezone
}

const RULES: Record<keyof Settings, [check: (value: unknown) => boolean, message: string]> = {
  timezone: [v => v === null || isTimezone(v), 'Choose a timezone from the list, such as Europe/London.'],
  weekStart: [oneOf('monday', 'sunday', 'saturday'), 'The week can start on Monday, Sunday or Saturday.'],
  priceSource: [oneOf('live', 'offline'), 'Choose live or offline prices.'],
  claudeCostMode: [oneOf('auto', 'calculate', 'display'), 'Choose auto, calculate or display as the Claude cost mode.'],
  blockHours: [v => Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 24, 'Block length must be a whole number of hours from 1 to 24.'],
  blockTokenLimit: [v => v === null || v === 'max' || positive(v), 'The block token limit must be a number above 0, or empty.'],
  monthlyBudget: [v => v === null || positive(v), 'The monthly budget must be an amount above 0, or empty.'],
  theme: [oneOf('system', 'light', 'dark'), 'Choose the system, light or dark theme.'],
  privacy: [v => typeof v === 'boolean', 'Privacy mode must be on or off.'],
}

/** Throws a UserError when a value is invalid. Unknown keys are dropped. */
export function validateSettings(input: unknown): Partial<Settings> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new UserError('Settings could not be understood. Reload the page and try again.', 'invalid')
  const result: Record<string, unknown> = {}
  for (const [key, [check, message]] of Object.entries(RULES)) {
    if (!Object.hasOwn(input, key)) continue
    const value = (input as Record<string, unknown>)[key]
    if (!check(value)) throw new UserError(message, 'invalid')
    result[key] = value
  }
  if (typeof result.timezone === 'string') result.timezone = fixCase(result.timezone)
  return result
}

const OPEN_FAILED = 'Your settings file could not be opened, so your last known settings are in use. Check that nothing else is using it.'

export interface SettingsStore {
  get(): Promise<Settings>
  put(changes: unknown): Promise<Settings>
  /** Set when saved settings could not be used, until new ones are saved. */
  notice(): string | null
}

/** Leaves out values that cannot be used, such as one from a later version, and keeps the rest. */
function usableSettings(saved: object): { settings: Partial<Settings>; allUsable: boolean } {
  const parts = Object.entries(saved).map(([key, value]) => {
    try {
      return validateSettings({ [key]: value })
    } catch {
      return null
    }
  })
  return { settings: Object.assign({}, ...parts), allUsable: !parts.includes(null) }
}

export function createSettingsStore(host: Host): SettingsStore {
  let notice: string | null = null
  let lastRead: Settings = DEFAULT_SETTINGS
  // One at a time: two reads of a damaged file must not both set it aside, and a change must not undo another.
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const result = last.then(work)
    last = result.catch(() => {})
    return result
  }

  /** complete is false when the file could not be opened, so what it holds is not known. */
  async function load(): Promise<{ settings: Settings; complete: boolean }> {
    let text: string | null
    try {
      text = await host.readSettings()
    } catch {
      notice = OPEN_FAILED
      return { settings: { ...lastRead }, complete: false }
    }
    if (notice === OPEN_FAILED) notice = null
    try {
      const saved: unknown = text === null ? {} : JSON.parse(text)
      if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) throw new Error('not settings')
      const { settings, allUsable } = usableSettings(saved)
      if (!allUsable) notice = 'Some of your settings could not be used, so those were reset to the defaults. Check them in Settings.'
      lastRead = { ...DEFAULT_SETTINGS, ...settings }
    } catch {
      try {
        const kept = await host.setSettingsAside()
        notice = `Your settings could not be read, so they were reset to the defaults. The old file was kept as ${kept}.`
      } catch {
        notice = 'Your settings could not be read, so the defaults are in use. Check that the settings file can be opened.'
      }
      lastRead = DEFAULT_SETTINGS
    }
    return { settings: { ...lastRead }, complete: true }
  }

  return {
    get: () => inTurn(async () => (await load()).settings),
    put: changes => inTurn(async () => {
      const valid = validateSettings(changes)
      const before = await load()
      if (!before.complete) throw new UserError('Your settings could not be opened, so the change was not saved. Try again in a moment.')
      const settings = { ...before.settings, ...valid }
      try {
        await host.writeSettings(JSON.stringify(settings, null, 2))
      } catch (error) {
        console.error('Settings could not be saved:', error)
        throw new UserError('Your settings could not be saved. Check for free disk space, then try again.')
      }
      notice = null
      return settings
    }),
    notice: () => notice,
  }
}
