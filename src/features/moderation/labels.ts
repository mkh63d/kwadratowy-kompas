import type {
  Cost,
  EntryType,
  ModerationAction,
  Stage,
} from "../../../convex/lib/enums";

export const TYPE_LABELS: Record<EntryType, string> = {
  dofinansowanie: "Dofinansowanie",
  konkurs: "Konkurs",
  hackathon: "Hackathon",
  szkolenie: "Szkolenie",
  event: "Wydarzenie",
  news: "News",
  ogloszenie: "Ogłoszenie",
};

export const STAGE_LABELS: Record<Stage, string> = {
  idea: "Pomysł",
  mvp: "MVP",
  traction: "Pierwsi klienci",
  scale: "Skalowanie",
};

export const COST_LABELS: Record<Cost, string> = {
  free: "Bezpłatne",
  subsidised: "Dofinansowane",
  paid: "Płatne",
};

export const ACTION_LABELS: Record<ModerationAction, string> = {
  create: "Utworzono wpis",
  edit: "Zmieniono wpis",
  publish: "Opublikowano",
  restore: "Przywrócono z archiwum",
  reject: "Odrzucono wpis",
  archive: "Zarchiwizowano",
  withdraw: "Wycofano",
  merge: "Scalono",
  feature: "Wyróżniono",
  unfeature: "Zdjęto wyróżnienie",
  dismiss: "Odrzucono pozycję",
  reopen: "Przywrócono pozycję do kolejki",
};
