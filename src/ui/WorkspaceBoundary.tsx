import { Component, Fragment, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { stamp } from "./download";

interface Props { children: ReactNode; /** Called when the view is reset (Try again or a route change), e.g. to re-create a lazy screen. */ onReset?: () => void }
interface State { failed: boolean; retry: number; message: string; chunk: boolean }

/** A lazy screen's script failed to load (offline, or an old deploy's file is gone): only a reload fixes that. */
export const isChunkError = (e: unknown) => /dynamically imported module|importing a module script|loading chunk|loading css chunk|failed to fetch/i.test(String((e as { message?: string } | null)?.message ?? e));

/** React.lazy remembers a failed import for good; this makes a new lazy component when a retry asks for one. */
export function retryableLazy<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let Current: LazyExoticComponent<ComponentType<P>> = lazy(load);
  return { get: () => Current, reset: () => { Current = lazy(load); } };
}

export class WorkspaceBoundary extends Component<Props, State> {
  state: State = { failed: false, retry: 0, message: "", chunk: false };
  static getDerivedStateFromError(e: unknown) { return { failed: true, chunk: isChunkError(e) }; }
  // Going to another page leaves the failed view behind, so the new page gets a fresh start.
  onHash = () => { if (this.state.failed) this.reset(); };
  componentDidMount() { window.addEventListener("hashchange", this.onHash); }
  componentWillUnmount() { window.removeEventListener("hashchange", this.onHash); }
  reset() {
    this.props.onReset?.();
    this.setState((s) => ({ failed: false, chunk: false, retry: s.retry + 1, message: "" }));
  }
  async backup() {
    try {
      const [{ exportFiles }, { downloadFiles }] = await Promise.all([import("../lib/exporter"), import("./backup")]);
      await downloadFiles(await exportFiles(), `paperdesk-recovery-${stamp()}`);
      this.setState({ message: "Backup prepared. Keep the downloaded file outside Paperdesk." });
    } catch { this.setState({ message: "The backup could not be read. Keep this browser's data intact and try again after freeing device storage." }); }
  }
  render() {
    if (!this.state.failed) return <Fragment key={this.state.retry}>{this.props.children}</Fragment>;
    return <div className="ui"><main className="wrap page"><section className="card panel" role="alert">
      <h1>Paperdesk couldn't open this view</h1>
      {this.state.chunk && <p>This part of Paperdesk couldn't be loaded. Check your connection, then reload.</p>}
      <p>Your stored library has not been cleared. Retry the view, go back to your library, or download a recovery backup.</p>
      <p>Keep this browser's data intact while recovering your work.</p>
      <div className="btns"><button className="btn primary" onClick={() => this.reset()}>Try again</button>
        <a className="btn" href="#/inbox" onClick={() => this.reset()}>Go to library</a>
        <button className="btn" onClick={() => location.reload()}>Reload</button>
        <button className="btn" onClick={() => void this.backup()}>Download recovery backup</button></div>
      {this.state.message && <p role="status">{this.state.message}</p>}
    </section></main></div>;
  }
}
