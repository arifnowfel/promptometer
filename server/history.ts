import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Kind, ReportChange, StoredReport } from '../core/host.ts'

/** history.db; its format is described in core/merge.ts. */
export interface History {
  /** Set when saved history could not be used on opening. */
  notice: string | null
  load(wanted: { kind: Kind; context: string }[]): StoredReport[]
  /** Saves all changes, or none when another copy has saved since they were loaded. */
  save(changes: ReportChange[]): 'saved' | 'changed'
  /** Also deletes damaged copies of the file, since they may hold project names. */
  clear(): void
  close(): void
}

/** While the file cannot be opened, history is kept in memory and every use tries again, since the file may only have been busy. */
export function openHistory(file: string): History {
  let current = open(file)
  // What was kept in memory comes back with the next refresh, which reads all logs.
  const latest = () => {
    if (current.inMemory) {
      const opened = open(file)
      if (opened.inMemory) opened.close()
      else {
        current.close()
        current = opened
      }
    }
    return current
  }
  return {
    get notice() { return current.notice },
    load: wanted => latest().load(wanted),
    save: changes => latest().save(changes),
    clear() {
      if (latest().inMemory && existsSync(file)) throw new Error('the history file could not be opened') // so it was not deleted
      current.clear()
    },
    close: () => { current.close() },
  }
}

type OpenHistory = History & { inMemory: boolean }

function open(file: string): OpenHistory {
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    return wrap(file, openDatabase(file), null)
  } catch (error) {
    const damaged = [11, 26].includes((error as { errcode?: number }).errcode ?? 0) // SQLITE_CORRUPT, SQLITE_NOTADB
    if (damaged) {
      try {
        const kept = `${file}.damaged-${Date.now()}`
        renameSync(file, kept)
        return wrap(file, openDatabase(file), `Your saved history could not be read, so a new one was started. The old file was kept as ${basename(kept)}.`)
      } catch { /* fall through to memory */ }
    }
    return wrap(file, openDatabase(':memory:'), 'Your saved history could not be opened. Promptometer keeps trying, but new usage is not kept until it can be. Close other copies of Promptometer, and check that its data folder can be written to.', true)
  }
}

function openDatabase(file: string): DatabaseSync {
  const db = new (loadSqlite().DatabaseSync)(file)
  try {
    db.exec(`
      PRAGMA busy_timeout = 1000;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS rows (
        kind TEXT, context TEXT, key TEXT, live INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (kind, context, key)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS saves (kind TEXT, context TEXT, at TEXT NOT NULL, PRIMARY KEY (kind, context)) WITHOUT ROWID;
    `)
    const check = db.prepare('PRAGMA quick_check(1)').get()
    if (check?.quick_check !== 'ok') throw Object.assign(new Error('damaged database'), { errcode: 11 })
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

/** Loads node:sqlite without its "experimental" warning, leaving other warnings alone. */
function loadSqlite() {
  const original = process.emitWarning
  process.emitWarning = ((warning: string | Error, ...rest: []) => {
    if (!String(warning).includes('SQLite')) original.call(process, warning, ...rest)
  }) as typeof process.emitWarning
  try {
    return process.getBuiltinModule('node:sqlite')
  } finally {
    process.emitWarning = original
  }
}

function wrap(file: string, db: DatabaseSync, notice: string | null, inMemory = false): OpenHistory {
  const transaction = <T>(begin: string, work: () => T): T => {
    db.exec(begin)
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }
  const savedAt = (kind: Kind, context: string) =>
    (db.prepare('SELECT at FROM saves WHERE kind = ? AND context = ?').get(kind, context)?.at as string | undefined) ?? null

  const history: OpenHistory = {
    notice,
    inMemory,
    load(wanted) {
      return transaction('BEGIN', () => wanted.map(({ kind, context }) => ({
        rows: db.prepare('SELECT key, live, data FROM rows WHERE kind = ? AND context = ?').all(kind, context)
          .map(r => ({ key: r.key as string, live: r.live === 1, data: r.data as string })),
        savedAt: savedAt(kind, context),
      })))
    },
    save(changes) {
      return transaction('BEGIN IMMEDIATE', () => {
        if (changes.some(c => savedAt(c.kind, c.context) !== c.basedOn)) return 'changed'
        const remove = db.prepare('DELETE FROM rows WHERE kind = ? AND context = ? AND key = ?')
        const put = db.prepare('INSERT OR REPLACE INTO rows (kind, context, key, live, data) VALUES (?, ?, ?, ?, ?)')
        const save = db.prepare('INSERT OR REPLACE INTO saves (kind, context, at) VALUES (?, ?, ?)')
        for (const c of changes) {
          for (const key of c.remove) remove.run(c.kind, c.context, key)
          for (const row of c.put) put.run(c.kind, c.context, row.key, row.live ? 1 : 0, row.data)
          save.run(c.kind, c.context, c.savedAt)
        }
        return 'saved'
      })
    },
    clear() {
      transaction('BEGIN IMMEDIATE', () => { db.exec('DELETE FROM rows; DELETE FROM saves;') })
      if (inMemory) return
      for (const name of readdirSync(dirname(file))) {
        if (name.startsWith(`${basename(file)}.damaged-`)) {
          rmSync(join(dirname(file), name))
          history.notice = null
        }
      }
    },
    close() {
      db.close()
    },
  }
  return history
}
