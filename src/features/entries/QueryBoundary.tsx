import { Component, createRef, type ReactNode } from "react";
import { Button } from "../../components/ui/Button";

/**
 * A Convex query hook throws when its query fails. This keeps the failure inside the
 * page, and tries again on request or when `resetKey` changes.
 */
export class QueryBoundary extends Component<
  { resetKey: string | undefined; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  private container = createRef<HTMLDivElement>();

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: { resetKey: string | undefined }) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  private retry = () => {
    // The button is about to disappear with the focus on it.
    this.container.current?.focus();
    this.setState({ failed: false });
  };

  render() {
    return (
      <div
        ref={this.container}
        tabIndex={-1}
        className="rounded focus-visible:outline-2 focus-visible:outline-indigo-600"
      >
        {this.state.failed ? (
          <div role="alert" className="space-y-4">
            <p>Coś poszło nie tak. Spróbuj ponownie.</p>
            <Button variant="secondary" onClick={this.retry}>
              Wczytaj ponownie
            </Button>
          </div>
        ) : (
          this.props.children
        )}
      </div>
    );
  }
}
