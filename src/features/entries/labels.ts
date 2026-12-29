import type { EntryType } from "../../../convex/lib/enums";

export const TYPE_LABELS: Record<EntryType, string> = {
  dofinansowanie: "Dofinansowanie",
  konkurs: "Konkurs",
  hackathon: "Hackathon",
  szkolenie: "Szkolenie",
  event: "Wydarzenie",
  news: "News",
  ogloszenie: "Ogłoszenie",
};

export type OpportunityType = Exclude<EntryType, "news">;

export const OPPORTUNITY_TYPES = (
  Object.keys(TYPE_LABELS) as EntryType[]
).filter((type): type is OpportunityType => type !== "news");

export function parseOpportunityType(
  value: string | null,
): OpportunityType | undefined {
  return OPPORTUNITY_TYPES.find((type) => type === value);
}
