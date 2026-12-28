import {
  useConvexAuth,
  useQueries,
  type RequestForQueries,
} from "convex/react";
import { useMemo } from "react";
import { NavLink, Outlet } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Role } from "../../convex/lib/enums";
import { BackendStatus } from "./BackendStatus";
import { OfflineBanner } from "./OfflineBanner";
import { PanelLinksProvider, RoleLinks } from "./PanelPage";
import type { FeatureLink } from "./router";
import { SourceLink } from "./SourceLink";

export type NavItem = { path: string; label: string };
export type RouteLink = FeatureLink & { path: string };

function FooterLinks({ links, role }: { links: RouteLink[]; role?: Role }) {
  return (
    <RoleLinks
      label="Menu w stopce"
      links={links}
      role={role}
      className="mb-2"
    />
  );
}

function SignedInFooterLinks({ links }: { links: RouteLink[] }) {
  const { isAuthenticated } = useConvexAuth();
  // useQueries: a failed `me` must hide the links, not take down the whole layout.
  const queries = useMemo(() => {
    const request: RequestForQueries = {};
    if (isAuthenticated) {
      request.me = { query: api.accounts.queries.me, args: {} };
    }
    return request;
  }, [isAuthenticated]);
  const me = useQueries(queries).me as
    typeof api.accounts.queries.me._returnType | Error | undefined;
  const role = me instanceof Error ? undefined : me?.role;
  return <FooterLinks links={links} role={role} />;
}

export function Layout({
  nav,
  links,
  offline,
}: {
  nav: NavItem[];
  links: RouteLink[];
  offline: boolean;
}) {
  const footerLinks = links.filter((link) => link.place === "footer");
  // Readers ask who they are only when some footer link depends on the answer.
  const needsRole = !offline && footerLinks.some((link) => link.minRole);
  return (
    <>
      {offline ? <OfflineBanner /> : <BackendStatus />}
      <header className="border-b border-slate-200">
        <nav
          aria-label="Główna nawigacja"
          className="mx-auto flex max-w-3xl gap-4 p-4"
        >
          <NavLink
            to="/"
            end
            className="rounded text-sm font-medium focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            Start
          </NavLink>
          {nav.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className="rounded text-sm font-medium focus-visible:outline-2 focus-visible:outline-indigo-600"
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-3xl p-8">
        <PanelLinksProvider
          links={links.filter((link) => link.place === "panel")}
        >
          <Outlet />
        </PanelLinksProvider>
      </main>
      <footer className="mx-auto max-w-3xl px-8 py-4 text-sm text-slate-600">
        {needsRole ? (
          <SignedInFooterLinks links={footerLinks} />
        ) : (
          <FooterLinks links={footerLinks} />
        )}
        <SourceLink />
      </footer>
    </>
  );
}
