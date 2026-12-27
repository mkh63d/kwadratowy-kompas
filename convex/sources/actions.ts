import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { sendEmail } from "../lib/email";
import { HEALTH_ALERT_REPEAT_MS, SOURCE_STALE_AFTER_MS } from "./crons";

const DAY_MS = 24 * 60 * 60 * 1000;

// Keeps outside text on its own line, so it cannot pose as another line of the e-mail.
function oneLine(text: string) {
  return text.replace(/[\s\p{C}]+/gu, " ").trim();
}

function formatTime(at: number | undefined, missing: string) {
  if (at === undefined) return missing;
  return `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export const sendHealthAlert = internalAction({
  args: { sourceKey: v.string() },
  returns: v.null(),
  handler: async (ctx, { sourceKey }) => {
    const alert = await ctx.runQuery(internal.sources.queries.getHealthAlert, {
      sourceKey,
    });
    if (alert === null) return null;
    if (alert.recipients.length === 0) {
      console.warn(`sources: no admin to alert about ${sourceKey}`);
      return null;
    }

    const name = oneLine(alert.name);
    const subject = `Kompas: źródło „${name}” wymaga sprawdzenia`;
    const text = [
      `Źródło „${name}” (klucz: ${sourceKey}) od ponad ${SOURCE_STALE_AFTER_MS / DAY_MS} dni nie miało przebiegu bez błędu, który coś znalazł.`,
      "",
      `Ostatni przebieg: ${formatTime(alert.lastRunAt, "jeszcze żadnego nie było")}`,
      `Liczba wpisów znalezionych w ostatnim przebiegu: ${alert.lastItemCount ?? "brak, nie było jeszcze przebiegu"}`,
      `Ostatni przebieg bez błędu, który coś znalazł: ${formatTime(alert.lastOkAt, "jeszcze żadnego nie było")}`,
      `Ostatni błąd (treść od nadawcy): ${oneLine(alert.lastError ?? "") || "brak"}`,
      "",
      `Sprawdź, czy scraper działa. Jeśli nic się nie zmieni, przypomnimy po ponad ${HEALTH_ALERT_REPEAT_MS / DAY_MS} dniach.`,
    ].join("\n");

    for (const to of alert.recipients) {
      try {
        await sendEmail({ to, subject, text });
      } catch (error) {
        // Only EmailError messages are known to quote neither the address nor the text.
        const reason =
          error instanceof Error && error.name === "EmailError"
            ? error.message
            : "unexpected error";
        console.error(
          `sources: alert about ${sourceKey} not sent to one admin: ${reason}`,
        );
      }
    }
    return null;
  },
});
