import { expect, test } from 'vitest'
import { toCsv } from './csv.ts'

test('BOM, CRLF and quoting', () => {
  expect(toCsv(['Name', 'Cost'], [['a,b', 1.5], ['say "hi"\nnow', -2]]))
    .toBe('\uFEFFName,Cost\r\n"a,b",1.5\r\n"say ""hi""\nnow",-2\r\n')
})
test('defuses formulas in text but not numbers', () => {
  expect(toCsv(['x'], [['=1+1'], ['+1'], ['-1'], ['@a'], [-1], ['=<b>x</b>,"q"']]))
    .toBe('\uFEFFx\r\n\'=1+1\r\n\'+1\r\n\'-1\r\n\'@a\r\n-1\r\n"\'=<b>x</b>,""q"""\r\n')
})
test('no rows', () => expect(toCsv(['a'], [])).toBe('\uFEFFa\r\n'))
