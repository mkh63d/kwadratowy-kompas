import { Component, useRef, type ReactNode, type RefObject } from "react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";

type Props = { resetKey: string | undefined; children: ReactNode };

class Boundary extends Component<
  Props & { area: RefObject<HTMLDivElement | null> },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  // Read before the failed content, and the focus with it, is removed.
  getSnapshotBeforeUpdate(_: Props, previous: { failed: boolean }) {
    return (
      !previous.failed &&
      this.state.failed &&
      Boolean(this.props.area.current?.contains(document.activeElement))
    );
  }

  componentDidUpdate(previous: Props, _: unknown, hadFocus: boolean) {
    if (hadFocus) this.props.area.current?.focus();
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  private retry = () => {
    // The button is about to disappear with the focus on it.
    this.props.area.current?.focus();
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert">
        <Card className="space-y-4">
          <p>Coś poszło nie tak. Spróbuj ponownie.</p>
          <Button variant="secondary" onClick={this.retry}>
            Wczytaj ponownie
          </Button>
        </Card>
      </div>
    );
  }
}

/**
 * A Convex query hook throws when its query fails. This keeps the failure inside the
 * page, and tries again on request or when `resetKey` changes.
 */
export function QueryBoundary(props: Props) {
  const area = useRef<HTMLDivElement>(null);
  // Outside the class: React replaces everything a boundary renders when it catches.
  return (
    <div ref={area} tabIndex={-1} className="rounded">
      <Boundary {...props} area={area} />
    </div>
  );
}
