import { describeSwitch, type Source, type SwitchState } from "./model";
import { SwitchRow } from "./SwitchRow";
import type { SwitchChange } from "./useSwitchChange";

export function SwitchList({
  rows,
  sources,
  heading,
  state,
}: {
  rows: SwitchState[];
  sources: Source[];
  heading: "h3" | "h4";
  state: SwitchChange;
}) {
  return (
    <ul className="divide-y divide-slate-200">
      {rows.map((row) => (
        <SwitchRow
          key={row.key}
          row={row}
          {...describeSwitch(row.key, sources)}
          heading={heading}
          state={state}
        />
      ))}
    </ul>
  );
}
