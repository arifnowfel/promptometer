import { expect, test } from 'vitest'
import { ProgramMissingError, readReport, UserError } from './errors.ts'

const done = (code: number, stdout: string, stderr = '') => ({ status: 'done', code, stdout, stderr }) as const

test('returns the report and stderr', () => {
  expect(readReport(done(0, '{"a":1}', 'note'))).toEqual({ json: { a: 1 }, stderr: 'note' })
})

test.each([
  [{ status: 'timeout' } as const, /took too long/],
  [{ status: 'tooLarge' } as const, /more data than/],
  [done(0, 'not JSON'), /could not read/],
  [done(1, '', 'WARN  prices\nError: could not read the sample logs\n'), /stopped with an error \(Error: could not read the sample logs\)/],
  [done(-1, ''), /^ccusage stopped with an error\. Try Refresh again\.$/],
  [done(2, '', 'Invalid ccusage config: C:\\x\\ccusage-config-1.json: pi.stores is wrong'), /^Your own ccusage settings file .* mistake: pi\.stores is wrong\. Correct it/],
])('explains %j', (result, message) => {
  expect(() => readReport(result)).toThrow(message)
  expect(() => readReport(result)).toThrow(UserError)
})

test('marks a missing program, so that it is not tried again', () => {
  expect(() => readReport({ status: 'missing' })).toThrow(ProgramMissingError)
})
