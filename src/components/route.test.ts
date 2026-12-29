import { expect, test } from 'vitest'
import { parseHash, sessionScope, toHash } from './route.ts'

test('the project filter is kept in the address on Sessions only', () => {
  const sessions = parseHash('#/sessions?project=abc&model=m')
  expect([sessions.project, sessions.model]).toEqual(['abc', 'm'])
  expect(toHash(sessions)).toBe('#/sessions?model=m&project=abc')
  expect(toHash({ ...sessions, page: 'overview', model: null })).toBe('#/overview')
  expect(parseHash('#/trends?project=abc').project).toBeNull()
})

test('a day opened from a page keeps what that page is about', () => {
  const scope = (hash: string) => sessionScope(parseHash(hash))
  expect(scope('#/overview?agent=codex')).toEqual({ agent: 'codex', model: null, project: null })
  expect(scope('#/agents/claude')).toEqual({ agent: 'claude', model: null, project: null })
  expect(scope('#/models?model=m&agent=codex')).toEqual({ agent: 'codex', model: 'm', project: null })
  expect(scope('#/projects/abc?agent=codex')).toEqual({ agent: null, model: null, project: 'abc' })
})
