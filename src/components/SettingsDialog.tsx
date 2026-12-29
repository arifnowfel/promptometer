import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { Settings } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { setTrayOn, trayOn } from '../lib/tray.ts'
import { dayLabel } from './ui.tsx'

const inApp = import.meta.env.MODE === 'app'
const TIMEZONES = Intl.supportedValuesOf('timeZone')

/** What a change does to saved history, shown before it is applied. */
const EFFECTS: Partial<Record<keyof Settings, string>> = {
  timezone: 'Timezone: each day will start and end at a different moment, so a separate daily history begins, filled from the logs still on this computer. Days whose logs were deleted will not appear in it. Your current history is kept and comes back if you change the timezone back.',
  claudeCostMode: 'Claude cost method: Projects and Blocks begin a separate history, filled from the logs still on this computer. The current one is kept and comes back if you change the method back.',
  blockHours: 'Block length: Blocks begins a separate history, filled from the logs still on this computer. The current one is kept and comes back if you change the length back.',
}

function Field({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label><span className="field-label">{label}</span>{children}</label>
      {help && <p>{help}</p>}
    </div>
  )
}

export function SettingsDialog({ onClose }: { onClose(): void }) {
  const { settings, snapshot, tz, saveSettings, clearHistory } = useApp()
  const dialog = useRef<HTMLDialogElement>(null)
  // Compare with the settings at opening, so a change made in another tab meanwhile is not undone.
  const [initial, setInitial] = useState(settings)
  const [draft, setDraft] = useState(settings)
  /** A save is running. Closing now would hide its failure. */
  const working = useRef(false)
  const [budget, setBudget] = useState(settings.monthlyBudget === null ? '' : String(settings.monthlyBudget))
  const [limitKind, setLimitKind] = useState<'none' | 'max' | 'number'>(
    settings.blockTokenLimit === null ? 'none' : settings.blockTokenLimit === 'max' ? 'max' : 'number')
  const [limit, setLimit] = useState(typeof settings.blockTokenLimit === 'number' ? String(settings.blockTokenLimit) : '')
  const [tray, setTray] = useState(() => inApp && trayOn())
  /** What Windows has now, and what is chosen here; null until known */
  const [autostart, setAutostart] = useState<{ now: boolean; wanted: boolean } | null>(null)
  const [autostartUnknown, setAutostartUnknown] = useState(false)
  const [step, setStep] = useState<'form' | 'confirm' | 'delete'>('form')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])
  useEffect(() => {
    if (!busy) return
    const ignoreEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') e.preventDefault() }
    addEventListener('keydown', ignoreEscape, true)
    return () => removeEventListener('keydown', ignoreEscape, true)
  }, [busy])
  useEffect(() => {
    if (!inApp) return
    import('../desktop/shell.ts').then((shell) => shell.getAutostart())
      .then((now) => setAutostart({ now, wanted: now }), () => setAutostartUnknown(true))
  }, [])
  useEffect(() => { if (step !== 'form') heading.current?.focus() }, [step])

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setDraft((d) => ({ ...d, [key]: value }))

  const wanted: Settings = {
    ...draft,
    monthlyBudget: budget === '' ? null : Number(budget),
    blockTokenLimit: limitKind === 'none' ? null : limitKind === 'max' ? 'max' : Number(limit),
  }
  const changes = Object.fromEntries(
    Object.entries(wanted).filter(([key, value]) => value !== initial[key as keyof Settings])) as Partial<Settings>
  const effects = (Object.keys(changes) as (keyof Settings)[]).flatMap((key) => EFFECTS[key] ?? [])

  const attempt = async (work: () => Promise<void>) => {
    working.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
      working.current = false
      dialog.current?.close()
    } catch (e) {
      working.current = false
      setError((e as Error).message)
      setBusy(false)
    }
  }
  /** App only: these two are kept outside Settings. Tries both, and returns what went wrong. */
  const saveDesktop = async () => {
    const problems: string[] = []
    const shell = await import('../desktop/shell.ts')
    if (autostart && autostart.wanted !== autostart.now) {
      try {
        await shell.setAutostart(autostart.wanted)
        setAutostart({ now: autostart.wanted, wanted: autostart.wanted })
      } catch (e) {
        problems.push((e as Error).message)
      }
    }
    if (tray !== trayOn()) {
      setTrayOn(tray)
      try {
        await shell.updateTray(tray, snapshot.daily, new Date(), tz)
      } catch {
        setTrayOn(!tray)
        problems.push('The tray icon could not be changed. Restart Promptometer, then try again.')
      }
    }
    return problems
  }
  const save = () => attempt(async () => {
    const changed = Object.keys(changes).length > 0
    if (changed) await saveSettings(changes)
    const problems = inApp ? await saveDesktop() : []
    if (!problems.length) return
    // The settings file is saved by now, so trying again must not save or confirm it again.
    setInitial(wanted)
    setStep('form')
    throw new Error(`${problems.join(' ')}${changed ? ' Your other settings were saved.' : ''}`)
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (effects.length) setStep('confirm')
    else void save()
  }
  const back = () => { setStep('form'); setError(null) }
  const problem = error && <p className="notice bad" role="alert">{error}</p>

  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="settings-title"
      onCancel={(e) => { if (working.current) e.preventDefault() }}
      // A browser may still close it, so open it again.
      onClose={() => (working.current ? dialog.current?.showModal() : onClose())}>
      {step === 'confirm' && (
        <div className="dialog-body">
          <h2 id="settings-title" ref={heading} tabIndex={-1}>This changes which history you see</h2>
          {effects.map((text) => <p key={text}>{text}</p>)}
          {problem}
          <div className="dialog-foot">
            <button type="button" className="button" onClick={back} disabled={busy}>Go back</button>
            <button type="button" className="button primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
          </div>
        </div>
      )}
      {step === 'delete' && (
        <div className="dialog-body">
          <h2 id="settings-title" ref={heading} tabIndex={-1}>Delete your saved history?</h2>
          <p>This removes everything Promptometer has saved, for every timezone. It cannot be undone, and days whose logs were already deleted are gone for good.</p>
          <p>Your agents' own logs are not touched. Promptometer reads the remaining logs again straight away, so recent usage will reappear.</p>
          {problem}
          <div className="dialog-foot">
            <button type="button" className="button" onClick={back} disabled={busy}>Keep my history</button>
            <button type="button" className="button danger" onClick={() => attempt(clearHistory)} disabled={busy}>{busy ? 'Deleting…' : 'Delete my history'}</button>
          </div>
        </div>
      )}
      {step === 'form' && (
        <form className="dialog-body" onSubmit={submit}>
          <h2 id="settings-title">Settings</h2>

          <fieldset>
            <legend>Money</legend>
            <Field label="Monthly budget in US dollars" help={`Leave empty for no budget. You get a warning at 80% and again at 100%${inApp ? ', also as a Windows notification' : ''}.`}>
              <input type="number" min="0.01" max="1000000000" step="0.01" value={budget} placeholder="No budget" onChange={(e) => setBudget(e.target.value)} />
            </Field>
            <Field label="Prices" help="Current prices are downloaded by ccusage. Built-in prices work offline but miss newer models, so costs can be too low.">
              <select value={draft.priceSource} onChange={(e) => set('priceSource', e.target.value as Settings['priceSource'])}>
                <option value="live">Current prices</option>
                <option value="offline">Built-in prices</option>
              </select>
            </Field>
            <Field label="Claude cost method" help="Claude Code sometimes logs a cost itself; otherwise it is worked out from tokens. Affects Projects and Blocks only.">
              <select value={draft.claudeCostMode} onChange={(e) => set('claudeCostMode', e.target.value as Settings['claudeCostMode'])}>
                <option value="auto">Logged cost, if there is one</option>
                <option value="calculate">Always work out from tokens</option>
                <option value="display">Logged cost only</option>
              </select>
            </Field>
          </fieldset>

          <fieldset>
            <legend>Dates</legend>
            <Field label="Timezone" help="Decides when one day ends and the next begins.">
              <select value={draft.timezone ?? ''} onChange={(e) => set('timezone', e.target.value || null)}>
                <option value="">Same as this computer</option>
                {draft.timezone && !TIMEZONES.includes(draft.timezone) && <option>{draft.timezone}</option>}
                {TIMEZONES.map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
              </select>
            </Field>
            <Field label="Week starts on">
              <select value={draft.weekStart} onChange={(e) => set('weekStart', e.target.value as Settings['weekStart'])}>
                <option value="monday">Monday</option>
                <option value="sunday">Sunday</option>
                <option value="saturday">Saturday</option>
              </select>
            </Field>
          </fieldset>

          <fieldset>
            <legend>Claude blocks</legend>
            <Field label="Block length in hours" help="Claude plans usually count usage in 5-hour blocks.">
              <input type="number" min="1" max="24" step="1" required value={draft.blockHours || ''} onChange={(e) => set('blockHours', Number(e.target.value))} />
            </Field>
            <Field label="Token limit for a block" help="Used to warn you when a block is filling up.">
              <select value={limitKind} onChange={(e) => setLimitKind(e.target.value as typeof limitKind)}>
                <option value="none">No limit</option>
                <option value="max">My largest finished block</option>
                <option value="number">A number I choose</option>
              </select>
            </Field>
            {limitKind === 'number' && (
              <Field label="Tokens per block">
                <input type="number" min="1" step="1" required value={limit} onChange={(e) => setLimit(e.target.value)} />
              </Field>
            )}
          </fieldset>

          <fieldset>
            <legend>Appearance</legend>
            <Field label="Theme">
              <select value={draft.theme} onChange={(e) => set('theme', e.target.value as Settings['theme'])}>
                <option value="system">Same as this computer</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </Field>
            <Field label="Hide project names and session IDs" help="Shows Project 1, Session 1 and so on, including in downloads.">
              <input type="checkbox" checked={draft.privacy} onChange={(e) => set('privacy', e.target.checked)} />
            </Field>
          </fieldset>

          {inApp && (
            <fieldset>
              <legend>Running in the background</legend>
              <Field label="Keep running in the tray" help="Closing the window then hides Promptometer next to the clock. It keeps updating every 5 minutes and can still warn you about your budget.">
                <input type="checkbox" checked={tray} onChange={(e) => setTray(e.target.checked)} />
              </Field>
              <Field label="Start with Windows" help={autostartUnknown
                ? 'Windows did not say whether this is on, so it cannot be changed here. Look in Windows Settings, under Apps > Startup.'
                : 'Opens Promptometer when you sign in to this computer.'}>
                <input type="checkbox" disabled={!autostart} checked={autostart?.wanted ?? false}
                  onChange={(e) => setAutostart(autostart && { ...autostart, wanted: e.target.checked })} />
              </Field>
            </fieldset>
          )}

          <fieldset>
            <legend>History</legend>
            <p>
              {snapshot.meta.historySince
                ? `Promptometer has saved daily totals since ${dayLabel(snapshot.meta.historySince)}, so they stay after your agents delete old logs. It never saves your conversations.`
                : 'Nothing is saved yet. Daily totals are saved after each update. Your conversations never are.'}
            </p>
            <button type="button" className="button danger" onClick={() => setStep('delete')}>Delete my history…</button>
          </fieldset>

          <div className="dialog-foot">
            {problem}
            <span className="version">{snapshot.meta.ccusageVersion && `Data from ccusage ${snapshot.meta.ccusageVersion}`}</span>
            <button type="button" className="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}
