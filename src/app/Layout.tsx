import {
  useConvexAuth,
  useQueries,
  type RequestForQueries,
} from "convex/react";
import { useMemo, useRef } from "react";
import { NavLink, Outlet } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Role } from "../../convex/lib/enums";
import { BackendStatus } from "./BackendStatus";
import { BrandLink } from "./BrandLink";
import { MENU_LINK_CLASS } from "./menuLinkClass";
import { OfflineBanner } from "./OfflineBanner";
import { PanelLinksProvider, RoleLinks } from "./PanelPage";
import type { FeatureLink } from "./router";
import { MAIN_ID, SkipLink } from "./SkipLink";
import { SourceLink } from "./SourceLink";
import { useHeaderHeight } from "./useHeaderHeight";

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
  const header = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);
  useHeaderHeight(header);
  return (
    <>
      <SkipLink target={main} />
      {offline ? <OfflineBanner /> : <BackendStatus />}
      <header
        ref={header}
        className="bg-canvas desk:static narrow:static sticky top-0 z-10"
      >
        <div className="max-w-page px-gutter desk:pt-5 desk:pb-3 mx-auto flex min-h-14 flex-wrap items-center gap-x-1 py-1.5 md:gap-x-5 md:py-2.5">
          <BrandLink />
          <nav
            aria-label="Główna nawigacja"
            className="ml-auto flex flex-wrap justify-end gap-1 md:ml-0 md:justify-start"
          >
            <NavLink to="/" end className={MENU_LINK_CLASS}>
              Start
            </NavLink>
            {nav.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                className={MENU_LINK_CLASS}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main
        ref={main}
        id={MAIN_ID}
        tabIndex={-1}
        className="max-w-page px-gutter mx-auto py-6 focus-visible:-outline-offset-3 md:py-8"
      >
        <PanelLinksProvider
          links={links.filter((link) => link.place === "panel")}
        >
          <Outlet />
        </PanelLinksProvider>
      </main>
      <footer className="max-w-page px-gutter text-muted mx-auto py-4 text-sm">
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
