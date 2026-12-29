import { useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { EntryList, type ListCopy } from "./EntryList";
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

  return (
    <>
      <TypeFilter selected={type} allRef={allLink} />
      <QueryBoundary resetKey={type}>
        <EntryList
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
      </QueryBoundary>
    </>
  );
}
