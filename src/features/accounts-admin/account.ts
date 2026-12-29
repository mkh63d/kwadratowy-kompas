import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import type { Role } from "../../../convex/lib/enums";
import { formatDateTime } from "../../lib/dates";

export type Account = FunctionReturnType<
  typeof api.accounts.queries.listAccounts
>["page"][number];

export const ROLE_LABELS: Record<Role, { name: string; can: string }> = {
  user: { name: "Użytkownik", can: "Czyta stronę. Nie widzi panelu." },
  moderator: { name: "Moderator", can: "Obsługuje kolejkę i wpisy." },
  admin: {
    name: "Administrator",
    can: "To, co moderator, oraz przełączniki i konta.",
  },
};

// The creation time keeps two accounts without an address apart.
export function accountName({ email, createdAt }: Account) {
  return email ?? `Konto bez adresu, założone ${formatDateTime(createdAt)}`;
}
