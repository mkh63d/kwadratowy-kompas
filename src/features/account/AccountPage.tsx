import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useQuery } from "convex/react";
import { Navigate, useSearchParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import type { Role } from "../../../convex/lib/enums";
import { PanelMenu } from "../../app/PanelPage";
import { PageHeading } from "../../components/ui/PageHeading";
import { getEnv } from "../../lib/env";
import { panelReturnPath } from "./returnPath";
import { SignInFlow } from "./SignInFlow";
import { StepHeading } from "./StepHeading";
import { SubmitButton } from "./SubmitButton";
import { useFocusOnChange } from "./useFocusOnChange";
import { useSubmit } from "./useSubmit";

const ROLE_NAMES: Record<Role, string> = {
  user: "użytkownik",
  moderator: "moderator",
  admin: "administrator",
};

function SignedIn({ me }: { me: { role: Role; email?: string } | null }) {
  const { signOut } = useAuthActions();
  const { busy, submit } = useSubmit();
  return (
    <div className="space-y-4">
      <StepHeading title="Zalogowano" />
      {me ? (
        <dl className="space-y-2 text-sm wrap-break-word">
          {me.email && (
            <div>
              <dt className="font-medium">E-mail</dt>
              <dd>{me.email}</dd>
            </div>
          )}
          <div>
            <dt className="font-medium">Rola</dt>
            <dd>{ROLE_NAMES[me.role]}</dd>
          </div>
        </dl>
      ) : (
        <p>Coś poszło nie tak. Spróbuj ponownie.</p>
      )}
      <PanelMenu role={me?.role} />
      <SubmitButton
        type="button"
        busy={busy}
        onClick={() =>
          void submit(
            signOut,
            () => {},
            () => {},
          )
        }
      >
        Wyloguj
      </SubmitButton>
    </div>
  );
}

function AccountScreen() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  // Asked before the server has confirmed the session, `me` answers "signed out".
  const me = useQuery(api.accounts.queries.me, isAuthenticated ? {} : "skip");
  const [params] = useSearchParams();
  const back = panelReturnPath(params.get("powrot"));

  const loading = isLoading || (isAuthenticated && me === undefined);
  const view = loading ? null : isAuthenticated ? "account" : "form";
  const content = useFocusOnChange<HTMLDivElement>(view);

  if (view === "account" && me && back !== null) {
    return <Navigate to={back} replace />;
  }
  return (
    <>
      {/* Stays mounted: screen readers often skip a region that appears with its text. */}
      <div role="status">{loading && <p>Wczytuję…</p>}</div>
      <div ref={content}>
        {view === "account" && <SignedIn me={me ?? null} />}
        {view === "form" && <SignInFlow />}
      </div>
    </>
  );
}

export function AccountPage() {
  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <PageHeading title="Konto" />
      {getEnv().convexUrl === undefined ? (
        <p>Ta strona potrzebuje połączenia z serwerem.</p>
      ) : (
        <AccountScreen />
      )}
    </section>
  );
}
