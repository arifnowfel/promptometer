import { useSyncExternalStore } from 'react'

/** Desktop app only: whether Promptometer keeps running in the tray. Kept on this device, outside Settings. */
const KEY = 'promptometer-tray'
const listeners = new Set<() => void>()

export const trayOn = () => localStorage.getItem(KEY) === 'on'

export function setTrayOn(on: boolean) {
  localStorage.setItem(KEY, on ? 'on' : 'off')
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const useTrayOn = () => useSyncExternalStore(subscribe, trayOn)
