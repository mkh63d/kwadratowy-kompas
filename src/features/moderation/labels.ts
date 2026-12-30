import type {
  ArchiveReason,
  Cost,
  DiscardReason,
  EntryStatus,
  ModerationAction,
  RawItemState,
  Stage,
  SuggestedField,
  WithdrawReason,
} from "../../../convex/lib/enums";

/** The labels of the fields a suggestion can fill. */
export const UNIT_LABELS: Record<SuggestedField, string> = {
  type: "Rodzaj",
  title: "Tytuł",
  summary: "Streszczenie",
  organizer: "Organizator",
  location: "Miejsce",
  isOnline: "Online",
  url: "Link do strony organizatora",
  start: "Data rozpoczęcia",
  end: "Data zakończenia",
  deadline: "Termin zapisów lub zgłoszeń",
  tags: "Tagi",
  stages: "Etap projektu",
  cost: "Koszt udziału",
  amountText: "Kwota (opis)",
  amountMaxPln: "Maksymalna kwota w złotych",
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

export const STATUS_LABELS: Record<EntryStatus, string> = {
  pending: "Szkice",
  published: "Opublikowane",
  archived: "Archiwum",
  rejected: "Odrzucone",
  withdrawn: "Wycofane",
};

export const ENTRY_STATE_LABELS: Record<EntryStatus, string> = {
  pending: "Szkic",
  published: "Opublikowany",
  archived: "W archiwum",
  rejected: "Odrzucony",
  withdrawn: "Wycofany",
};

/** A processed item has become an entry, so the queue has no section for it. */
export type QueueState = Exclude<RawItemState, "processed">;

export const QUEUE_LABELS: Record<QueueState, string> = {
  manual: "Do opisania ręcznie",
  waiting_ai: "Czeka na AI",
  discarded: "Odrzucone",
};

export const DISCARD_LABELS: Record<DiscardReason, string> = {
  prefilter: "Odsiana automatycznie",
  irrelevant: "Uznana za nieistotną",
  dismissed: "Odrzucona ręcznie",
};

export const WITHDRAW_REASONS = ["error", "spam", "legal"] as const;

export const REASON_LABELS: Record<ArchiveReason | WithdrawReason, string> = {
  expired: "Termin minął",
  cancelled: "Odwołane przez organizatora",
  manual: "Ręcznie",
  error: "Błąd",
  spam: "Spam",
  legal: "Prośba prawna",
  duplicate: "Duplikat",
};

export const AI_OFF = "AI jest wyłączone. Wypełnij formularz ręcznie.";
