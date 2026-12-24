import { createDashboard, type Dashboard } from '../../core/dashboard.ts'
import { UserError } from '../../core/errors.ts'
import { desktopHost, hideDetails } from './host.ts'

const inner = createDashboard(desktopHost)

/** Only a UserError has a message meant for people. */
function explain<T>(work: Promise<T>): Promise<T> {
  return work.catch((e: unknown) => {
    if (e instanceof UserError) throw e
    return hideDetails(e)
  })
}

export const dashboard: Dashboard = {
  getSnapshot: () => explain(inner.getSnapshot()),
  refresh: () => explain(inner.refresh()),
  getSettings: () => explain(inner.getSettings()),
  putSettings: (changes) => explain(inner.putSettings(changes)),
  deleteHistory: () => explain(inner.deleteHistory()),
}
