import { useId, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { EntryList, type ListCopy } from "./EntryList";
import { Featured } from "./Featured";
import { parseOpportunityType } from "./labels";
import { QueryBoundary } from "./QueryBoundary";
import { TypeFilter } from "./TypeFilter";

const COPY: ListCopy = {
  label: "Okazje",
  empty: "Nie ma teraz otwartych okazji. Zajrzyj wkrótce.",
  added: (count) => `Wczytano kolejne okazje: ${count}.`,
  noMore: "Nie ma więcej okazji.",
};

export function Opportunities() {
  const [params] = useSearchParams();
  const type = parseOpportunityType(params.get("typ"));
  const navigate = useNavigate();
  const allLink = useRef<HTMLAnchorElement>(null);
  const heading = useId();

  return (
    <>
      <TypeFilter selected={type} allRef={allLink} />
      <QueryBoundary resetKey={type}>
        <div className="space-y-4">
          <Featured type={type} />
          <section aria-labelledby={heading} className="space-y-4">
            <h2 id={heading} className="text-xl font-bold">
              Okazje
            </h2>
            <EntryList
              headingLevel={3}
              type={type}
              copy={type ? { ...COPY, empty: "Brak okazji tego typu." } : COPY}
              emptyAction={
                type && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      allLink.current?.focus();
                      void navigate({ search: "" });
                    }}
                  >
                    Pokaż wszystkie
                  </Button>
                )
              }
            />
          </section>
        </div>
      </QueryBoundary>
    </>
  );
}
