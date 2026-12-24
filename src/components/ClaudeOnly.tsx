import type { ReportName } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { Message } from './ui.tsx'

/** Shown on Projects and Blocks when there is nothing to draw at all. */
export function NoClaudeData({ report, what }: { report: ReportName; what: string }) {
  const { snapshot, refreshing } = useApp()
  const { ok, error } = snapshot.meta.reports[report]
  if (error) return <Message title={`Your ${what} could not be read`}><p>The reason is shown above. Your other pages still work.</p></Message>
  if (!ok && refreshing) return <Message title={`Reading your ${what}`}><p role="status">They will appear here when the update finishes.</p></Message>
  return <Message title={`No ${what} to show`}><p>Only Claude Code records {what}, and no Claude Code usage was found on this computer.</p></Message>
}
