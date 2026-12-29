import { Component } from 'react'
import type { ReactNode } from 'react'
import { Message } from './ui.tsx'

/** Keeps the top bar and the other pages working when one page fails. A new address clears the error. */
export class ErrorBoundary extends Component<{ address: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidUpdate(before: { address: string }) {
    if (this.state.failed && before.address !== this.props.address) this.setState({ failed: false })
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert">
        <Message title="This page could not be shown">
          <p>Something in your data stopped it from being drawn. The other pages should still work.</p>
          <button type="button" className="button" onClick={() => this.setState({ failed: false })}>Try again</button>
        </Message>
      </div>
    )
  }
}
