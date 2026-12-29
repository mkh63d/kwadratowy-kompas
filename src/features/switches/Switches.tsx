import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { groupSwitches, type AdminState } from "./model";
import { SourceCard } from "./SourceCard";
import { SwitchHistory } from "./SwitchHistory";
import { SwitchList } from "./SwitchList";
import { useSwitchChange, WAITING_MESSAGE } from "./useSwitchChange";
import { WARNING_CLASS } from "./warningClass";

function Loaded({ switches, sources }: AdminState) {
  const state = useSwitchChange(switches);
  const registration = switches.find((row) => row.key === "registration");
  return (
    <div className="space-y-8">
      {registration?.enabled && (
        <p className={WARNING_CLASS}>
          Rejestracja jest włączona: każdy może teraz założyć konto. Wyłącz ją,
          gdy nowa osoba potwierdzi kod.
        </p>
      )}
      {/* Sticky: the row that was changed may be far down the page. */}
      <div role="status" className="sticky top-0 bg-white text-sm">
        {state.waiting ? (
          <p className="py-2 text-red-700">{WAITING_MESSAGE}</p>
        ) : (
          state.done && <p className="py-2">{state.done}</p>
        )}
      </div>
      {groupSwitches(switches).map(({ title, rows }) => (
        <section key={title} aria-label={title}>
          <h2 className="text-xl font-semibold">{title}</h2>
          <SwitchList
            rows={rows}
            sources={sources}
            heading="h3"
            state={state}
          />
        </section>
      ))}
      <section aria-label="Źródła" className="space-y-4">
        <h2 className="text-xl font-semibold">Źródła</h2>
        {sources.length === 0 && <p>Nie ma jeszcze żadnych źródeł.</p>}
        {sources.map((source) => (
          <SourceCard
            key={source.key}
            source={source}
            sources={sources}
            switches={switches}
            state={state}
          />
        ))}
      </section>
      <SwitchHistory switches={switches} sources={sources} />
    </div>
  );
}

export default function Switches() {
  const admin = useQuery(api.switches.queries.adminState, {});
  return admin ? <Loaded {...admin} /> : <p role="status">Wczytuję…</p>;
}
