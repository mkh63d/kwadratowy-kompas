import type { ReactNode } from "react";
import { Card } from "../../components/ui/Card";
import {
  noEffectNote,
  switchesOfSource,
  type Source,
  type SwitchState,
} from "./model";
import { Moment } from "./Moment";
import { SwitchList } from "./SwitchList";
import type { SwitchChange } from "./useSwitchChange";

const KINDS: Record<Source["kind"], string> = {
  manual: "ręcznie",
  form: "formularz",
  whatsapp: "WhatsApp",
  scraper: "strona WWW",
};

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="inline text-slate-600">{label}: </dt>
      <dd className="inline">{children}</dd>
    </div>
  );
}

// Name and error come from outside: text only, never markup.
export function SourceCard({
  source,
  switches,
  sources,
  state,
}: {
  source: Source;
  switches: SwitchState[];
  sources: Source[];
  state: SwitchChange;
}) {
  const { lastRunAt, lastOkAt, lastItemCount, lastError } = source;
  return (
    <Card className="space-y-2 wrap-anywhere">
      <h3 className="text-base font-semibold">{source.name}</h3>
      <dl className="space-y-2 text-sm">
        <Fact label="Rodzaj źródła">{KINDS[source.kind]}</Fact>
        {source.kind !== "scraper" ? (
          <div>Ten rodzaj źródła nie zgłasza przebiegów.</div>
        ) : lastRunAt === undefined ? (
          <Fact label="Ostatni przebieg">jeszcze nie uruchomione</Fact>
        ) : (
          <>
            <Fact label="Ostatni przebieg">
              <Moment at={lastRunAt} />
            </Fact>
            <Fact label="Ostatni udany przebieg">
              {lastOkAt === undefined ? (
                "jeszcze nie było"
              ) : (
                <Moment at={lastOkAt} />
              )}
            </Fact>
            {lastItemCount !== undefined && (
              <Fact label="Pozycje w ostatnim przebiegu">{lastItemCount}</Fact>
            )}
          </>
        )}
        {lastError && (
          <Fact label="Ostatni błąd">
            <span className="whitespace-pre-wrap text-red-700">
              {lastError}
            </span>
          </Fact>
        )}
      </dl>
      <SwitchList
        rows={switchesOfSource(switches, source.key)}
        sources={sources}
        heading="h4"
        state={state}
        noteOf={(key) => noEffectNote(key, source.kind)}
      />
    </Card>
  );
}
