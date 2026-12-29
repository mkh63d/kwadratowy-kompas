import { useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { parseOpportunityType } from "./labels";
import { OpportunityList } from "./OpportunityList";
import { QueryBoundary } from "./QueryBoundary";
import { TypeFilter } from "./TypeFilter";

export function Opportunities() {
  const [params] = useSearchParams();
  const type = parseOpportunityType(params.get("typ"));
  const navigate = useNavigate();
  const allLink = useRef<HTMLAnchorElement>(null);

  return (
    <>
      <TypeFilter selected={type} allRef={allLink} />
      <QueryBoundary resetKey={type}>
        <OpportunityList
          type={type}
          onShowAll={() => {
            allLink.current?.focus();
            void navigate({ search: "" });
          }}
        />
      </QueryBoundary>
    </>
  );
}
