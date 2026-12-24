import { expect, test } from 'vitest'
import { createMasker } from './privacy.ts'

test('masks with stable numbers', () => {
  const m = createMasker(['demo', 'shop', 'demo'], ['s-a', 's-b'], true)
  expect([m.project('shop'), m.project('demo'), m.session('s-b')]).toEqual(['Project 2', 'Project 1', 'Session 2'])
})
test('never leaks an unknown name', () => {
  const m = createMasker(['demo'], [], true)
  expect(m.project('late')).toBe('Project 2')
  expect(m.project('late')).toBe('Project 2')
  expect(m.session('x')).toBe('Session 1')
})
test('off returns names unchanged', () => {
  const m = createMasker(['demo'], ['s'], false)
  expect([m.project('demo'), m.session('s')]).toEqual(['demo', 's'])
})
