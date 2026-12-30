import { Component, createRef, type ReactNode, type RefObject } from "react";
import { holdFocus } from "./focusCover";

type Hold = { height: number; restore: ReturnType<typeof holdFocus> };

/**
 * When what it wraps changes its height, the focused field below keeps its place. A class,
 * because only one can measure before React changes the page.
 */
export class KeepsPlace extends Component<{
  form: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}> {
  private box = createRef<HTMLDivElement>();

  private height = () => this.box.current!.getBoundingClientRect().height;

  getSnapshotBeforeUpdate(): Hold {
    const form = this.props.form.current;
    return {
      height: this.height(),
      restore: form ? holdFocus(form) : undefined,
    };
  }

  componentDidUpdate(_: unknown, __: unknown, { height, restore }: Hold) {
    if (this.height() !== height) restore?.();
  }

  render() {
    return (
      <div ref={this.box} className={this.props.className}>
        {this.props.children}
      </div>
    );
  }
}
