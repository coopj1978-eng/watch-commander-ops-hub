import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { AlertTriangle, Home, RotateCw } from "lucide-react";

// Without this, one bad value while drawing a page (a date that won't parse, a
// field the server left out) blanks the WHOLE app to white with no way out
// (web-design S-01, Dec 2026). Now the page says so and offers Reload / Home,
// and the top bar and bottom nav around it keep working.

type Props = { children: ReactNode; whole?: boolean };
type State = { failed: boolean };

class Boundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Page failed to draw:", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className={
          this.props.whole
            ? "flex min-h-dvh items-center justify-center bg-background p-6"
            : "flex items-center justify-center px-4 py-16"
        }
      >
        <div className="max-w-sm text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-warning" aria-hidden="true" />
          <h1 className="mt-4 text-lg font-semibold text-foreground">This page couldn't load</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Something went wrong while showing it. Anything already saved is safe. Reload to try again;
            if it keeps happening, tell your Watch Commander.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              Reload
            </button>
            <a
              href="/"
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-input bg-background px-4 text-sm font-medium text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              Home
            </a>
          </div>
        </div>
      </div>
    );
  }
}

/** Around the whole app: the last line of defence, needs no router. */
export function AppErrorBoundary({ children }: { children: ReactNode }) {
  return <Boundary whole>{children}</Boundary>;
}

/** Around one page: starts fresh when you go to another page. */
export function PageErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <Boundary key={pathname}>{children}</Boundary>;
}
