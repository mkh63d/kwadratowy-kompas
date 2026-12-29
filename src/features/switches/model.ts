import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";

export type AdminState = FunctionReturnType<
  typeof api.switches.queries.adminState
>;
export type SwitchState = AdminState["switches"][number];
export type Source = AdminState["sources"][number];
export type HistoryRow = FunctionReturnType<
  typeof api.switches.queries.history
>["page"][number];
export type BacklogMode = NonNullable<HistoryRow["backlog"]>;

const NAMES: Record<string, { name: string; description: string }> = {
  registration: {
    name: "Rejestracja",
    description: "Włącz tylko na czas zakładania konta i od razu wyłącz.",
  },
  sponsoring: {
    name: "Treści sponsorowane",
    description:
      "Pozwala oznaczać wpisy jako sponsorowane i pokazywać je na stronie.",
  },
  scraping: {
    name: "Pobieranie ze stron",
    description:
      "Kompas sam sprawdza strony źródeł i dodaje nowe pozycje do kolejki.",
  },
  ai: {
    name: "Wypełnianie przez AI",
    description:
      "AI czyta nowe pozycje i wypełnia formularz wpisu. Nigdy nie publikuje.",
  },
  discord: {
    name: "Discord",
    description: "Wysyła opublikowane wpisy na kanały Discorda.",
  },
  submitForm: {
    name: "Formularz zgłoszeń",
    description: "Pozwala czytelnikom zgłaszać okazje.",
  },
  reminders: {
    name: "Przypomnienia",
    description: "Przypomina o zbliżających się terminach.",
  },
  digest: {
    name: "Podsumowanie",
    description: "Wysyła zbiorczą listę nowych okazji.",
  },
  mcp: {
    name: "Dostęp dla asystentów AI (MCP)",
    description: "Pozwala zewnętrznym asystentom czytać listę okazji.",
  },
};

const SOURCE_NAMES: Record<string, { name: string; description: string }> = {
  "scraping.source": {
    name: "Pobieranie",
    description: "Sprawdza stronę tego źródła.",
  },
  "ingest.source": {
    name: "Przyjmowanie pozycji",
    description: "Pozycje, które przyjdą przy wyłączonym, przepadają.",
  },
  "promo.source": {
    name: "Notka o źródle",
    description:
      "Zdanie o źródle pod wpisem. Sama nazwa źródła zostaje zawsze.",
  },
};

const NOT_USED_YET = ["submitForm", "reminders", "digest", "mcp"];
const MAIN = ["registration", "sponsoring", "scraping"];
const IN_PREPARATION = ["ai", "discord"];

export const isUnused = (key: string) => NOT_USED_YET.includes(key);

function split(key: string) {
  const colon = key.indexOf(":");
  return colon === -1
    ? { pattern: key, id: "" }
    : { pattern: key.slice(0, colon), id: key.slice(colon + 1) };
}

export function describeSwitch(
  key: string,
  sources: Source[],
): { name: string; fullName: string; description: string } {
  const { pattern, id } = split(key);
  const plain = (name: string, description: string) => ({
    name,
    fullName: name,
    description,
  });
  if (pattern === "discord.channel") {
    return plain(
      `Kanał Discorda ${id}`,
      "Wszystkie wiadomości wysyłane na ten kanał.",
    );
  }
  if (pattern === "discord.crosspost") {
    return plain(
      `Udostępnianie z kanału ${id}`,
      "Udostępnia wiadomości serwerom, które obserwują ten kanał.",
    );
  }
  const ofSource = SOURCE_NAMES[pattern];
  if (ofSource) {
    const source = sources.find((item) => item.key === id)?.name ?? id;
    return { ...ofSource, fullName: `${ofSource.name}, ${source}` };
  }
  const known = NAMES[key];
  return known ? plain(known.name, known.description) : plain(key, "");
}

export function groupSwitches(switches: SwitchState[]) {
  const byKey = new Map<string, SwitchState>(
    switches.map((row) => [row.key, row]),
  );
  const listed = (keys: string[]) =>
    keys.flatMap((key) => byKey.get(key) ?? []);
  const channels = switches.filter((row) => row.key.startsWith("discord."));
  const rest = switches.filter(
    (row) =>
      !row.key.includes(":") &&
      ![...MAIN, ...IN_PREPARATION, ...NOT_USED_YET].includes(row.key),
  );
  return [
    { title: "Konta i treści", rows: listed(MAIN) },
    {
      title: "Funkcje w przygotowaniu",
      rows: [...listed(IN_PREPARATION), ...channels],
    },
    { title: "Jeszcze nieużywane", rows: [...listed(NOT_USED_YET), ...rest] },
  ];
}

// Fetching and reporting runs is for scrapers; items arrive from outside only from them and WhatsApp.
export function noEffectNote(
  key: string,
  kind: Source["kind"],
): string | undefined {
  const { pattern } = split(key);
  if (pattern === "scraping.source" && kind !== "scraper") {
    return "Tu nic nie zmienia: automatycznie pobierane są tylko strony WWW.";
  }
  if (pattern === "ingest.source" && (kind === "manual" || kind === "form")) {
    return "Tu nic nie zmienia: z zewnątrz przychodzą tylko pozycje z WhatsApp i stron WWW.";
  }
}

export function switchesOfSource(switches: SwitchState[], sourceKey: string) {
  return switches.filter((row) => {
    const { pattern, id } = split(row.key);
    return id === sourceKey && pattern in SOURCE_NAMES;
  });
}

type BacklogScope = "ai" | "discord";

export function backlogScope(key: string): BacklogScope | null {
  if (key === "ai") return "ai";
  const { pattern } = split(key);
  return ["discord", "discord.channel", "discord.crosspost"].includes(pattern)
    ? "discord"
    : null;
}

export const BACKLOG_CHOICES: Record<
  BacklogScope,
  { mode: BacklogMode; label: string; hint: string }[]
> = {
  ai: [
    {
      mode: "process",
      label: "Niech AI przeczyta też czekające",
      hint: "Po kolei, co 2 sekundy.",
    },
    {
      mode: "onlyNew",
      label: "Tylko nowe pozycje",
      hint: "Czekające opiszesz ręcznie.",
    },
  ],
  discord: [
    {
      mode: "send",
      label: "Wyślij też czekające",
      hint: "Trafią na Discorda po włączeniu.",
    },
    {
      mode: "skip",
      label: "Porzuć czekające",
      hint: "Usunięcia, archiwizacje i odpięcia i tak zostaną wysłane.",
    },
  ],
};

export const BACKLOG_HISTORY: Record<BacklogMode, string> = {
  process: "AI przeczyta też czekające",
  onlyNew: "tylko nowe pozycje",
  send: "wysłać czekające",
  skip: "porzucić czekające",
};

// The log keeps a number; a count that reached the server's cap means "or more".
export function loggedCount(key: string, count: number): string {
  const cap = backlogScope(key) === "ai" ? 200 : 1000;
  return count >= cap ? `${count}+` : String(count);
}

const usd = new Intl.NumberFormat("pl-PL", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

export function describeBacklog({
  count,
  capped,
  estimatedCostUsd,
}: {
  count: number;
  capped: boolean;
  estimatedCostUsd?: number;
}): string {
  const waiting = `Czeka: ${count}${capped ? "+" : ""}.`;
  if (estimatedCostUsd === undefined) return waiting;
  const about = capped ? "co najmniej" : "około";
  return `${waiting} Szacowany koszt przeczytania: ${about} ${usd.format(estimatedCostUsd)} USD.`;
}
