import { describeSwitch, type Source, type SwitchState } from "./model";
import { SwitchRow } from "./SwitchRow";
import type { SwitchChange } from "./useSwitchChange";

export function SwitchList({
  rows,
  sources,
  heading,
  state,
  noteOf,
}: {
  rows: SwitchState[];
  sources: Source[];
  heading: "h3" | "h4";
  state: SwitchChange;
  noteOf?: (key: string) => string | undefined;
}) {
  return (
    <ul className="divide-line divide-y">
      {rows.map((row) => (
        <SwitchRow
          key={row.key}
          row={row}
          {...describeSwitch(row.key, sources)}
          heading={heading}
          state={state}
          extraNote={noteOf?.(row.key)}
        />
      ))}
    </ul>
  );
}
