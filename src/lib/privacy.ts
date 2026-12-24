export interface Masker { project(name: string): string; session(id: string): string }

/** Numbers follow list order, so pass every known name oldest first to keep them stable. Returns names unchanged when off. */
export function createMasker(projects: string[], sessions: string[], on: boolean): Masker {
  const mask = (label: string, known: string[]) => {
    const numbers = new Map<string, number>()
    const number = (name: string) => {
      if (!numbers.has(name)) numbers.set(name, numbers.size + 1)
      return `${label} ${numbers.get(name)}`
    }
    known.forEach(number)
    return (name: string) => on ? number(name) : name
  }
  return { project: mask('Project', projects), session: mask('Session', sessions) }
}
