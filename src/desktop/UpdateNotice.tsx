import { useEffect, useState } from 'react'
import { invoke } from './host.ts'

const DAY = 86_400_000
const RETRY = 5 * 60_000
const PAGE = 'https://github.com/arifnowfel/promptometer/releases/latest'

/** Looks for a newer version at the start and once a day, and again soon when that fails. Installs it only when asked. */
export function UpdateNotice() {
  const [version, setVersion] = useState<string | null>(null)
  const [state, setState] = useState<'found' | 'installing' | 'failed'>('found')

  useEffect(() => {
    let lastSuccess = -Infinity
    let busy = false
    // Without internet, as often just after signing in, there is nothing to say; the next check may work.
    const check = () => {
      if (busy || Date.now() - lastSuccess < DAY) return
      busy = true
      invoke<string | null>('check_update')
        .then((found) => { lastSuccess = Date.now(); setVersion(found) })
        .catch(console.error)
        .finally(() => { busy = false })
    }
    check()
    const timer = setInterval(check, RETRY)
    return () => clearInterval(timer)
  }, [])

  const install = () => {
    setState('installing')
    invoke('install_update').catch((e: unknown) => {
      console.error(e)
      setState('failed')
    })
  }

  if (version === null) return null
  return (
    <div className="notices" role="status">
      <p className="notice info">
        <span>
          <strong>{state === 'failed' ? 'The update could not be installed.' : `Promptometer ${version} is available.`}</strong>{' '}
          {state === 'installing' ? 'Downloading. Promptometer will close and open again by itself.'
            : state === 'failed' ? <>Check your internet connection and try again, or <a href={PAGE} target="_blank" rel="noreferrer">download it yourself</a>.</>
              : <>Your history and settings are kept. <a href={PAGE} target="_blank" rel="noreferrer">See what is new</a></>}
        </span>
        <span className="notice-buttons">
          <button type="button" className="button small" onClick={install} disabled={state === 'installing'}>{state === 'failed' ? 'Try again' : 'Update now'}</button>
          {state !== 'installing' && <button type="button" className="button small" onClick={() => { setVersion(null); setState('found') }}>Later</button>}
        </span>
      </p>
    </div>
  )
}
