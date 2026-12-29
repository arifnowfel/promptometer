import { expect, test } from 'vitest'
import { zoneChange } from './zone.ts'

test('tells when the computer moved to another timezone, until one is chosen', () => {
  expect(zoneChange(null, null, 'Asia/Dhaka')).toEqual({ zone: null, remember: 'Asia/Dhaka' })
  expect(zoneChange('Asia/Dhaka', null, 'Asia/Dhaka')).toEqual({ zone: null, remember: 'Asia/Dhaka' })
  expect(zoneChange('Asia/Dhaka', null, 'Europe/London')).toEqual({ zone: 'Asia/Dhaka', remember: 'Asia/Dhaka' })
  expect(zoneChange('Asia/Dhaka', 'Asia/Dhaka', 'Asia/Dhaka')).toEqual({ zone: null, remember: null })
})
