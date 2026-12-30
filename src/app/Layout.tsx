import { useRef } from "react";
import { NavLink, Outlet } from "react-router";
import type { Role } from "../../convex/lib/enums";
import { AccountMenu } from "./AccountMenu";
import { BackendStatus } from "./BackendStatus";
import { BrandLink } from "./BrandLink";
import { MENU_LINK_CLASS } from "./menuLinkClass";
import { OfflineBanner } from "./OfflineBanner";
import { PanelLinksProvider, RoleLinks } from "./PanelPage";
import { canSee } from "./roleRank";
import type { FeatureLink } from "./router";
import { MAIN_ID, SkipLink } from "./SkipLink";
import { SourceLink } from "./SourceLink";
import { useHeaderHeight } from "./useHeaderHeight";
import { useViewer, type Viewer } from "./useViewer";

export type NavItem = { path: string; label: string };
export type RouteLink = FeatureLink & { path: string };

type Props = {
  nav: NavItem[];
  links: RouteLink[];
  offline: boolean;
};

function OnlineFrame(props: Props) {
  const viewer = useViewer();
  return <Frame {...props} viewer={viewer} />;
}

export function Layout(props: Props) {
  // The account entry and links with a role depend on who is signed in. Nothing else
  // asks, and offline there is no provider to ask.
  const asks = props.links.some(
    ({ place, minRole }) =>
      place === "account" || (place !== "panel" && minRole !== undefined),
  );
  return !props.offline && asks ? (
    <OnlineFrame {...props} />
  ) : (
    <Frame {...props} />
  );
}

function MenuLinks({ links, role }: { links: RouteLink[]; role?: Role }) {
  // Not `end`: the entry stays current on the pages below its address.
  return links
    .filter((link) => canSee(link, role))
    .map((link) => (
      <NavLink
        key={`${link.path} ${link.label}`}
        to={link.path}
        className={MENU_LINK_CLASS}
      >
        {link.label}
      </NavLink>
    ));
}

function Frame({ nav, links, offline, viewer }: Props & { viewer?: Viewer }) {
  const account = links.find((link) => link.place === "account");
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
            className="ml-auto flex flex-wrap justify-end gap-1 md:ml-0 md:flex-1 md:justify-start"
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
            <MenuLinks
              links={links.filter((link) => link.place === "menu")}
              role={viewer?.role}
            />
            {account && viewer && (
              <AccountMenu account={account} viewer={viewer} />
            )}
          </nav>
        </div>
      </header>
      <main
        ref={main}
        id={MAIN_ID}
        className="max-w-page px-gutter mx-auto py-6 focus-visible:-outline-offset-3 md:py-8"
      >
        <PanelLinksProvider
          links={links.filter((link) => link.place === "panel")}
        >
          <Outlet />
        </PanelLinksProvider>
      </main>
      <footer className="max-w-page px-gutter text-muted mx-auto py-4 text-sm">
        <RoleLinks
          label="Menu w stopce"
          links={links.filter((link) => link.place === "footer")}
          role={viewer?.role}
          className="mb-2"
        />
        <SourceLink />
      </footer>
    </>
  );
}
