import { useConvexAuth, useQuery } from "convex/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { Link, NavLink, useLocation } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Role } from "../../convex/lib/enums";
import { PageHeading } from "../components/ui/PageHeading";
import { getEnv } from "../lib/env";
import type { RouteLink } from "./Layout";
import { MENU_LINK_CLASS } from "./menuLinkClass";
import { hasRole } from "./roleRank";

type PanelRole = Exclude<Role, "user">;

const ROLE_NAMES: Record<PanelRole, string> = {
  moderator: "moderator",
  admin: "administrator",
};

const ROLE_ACCENTS: Record<PanelRole, string> = {
  moderator: "blue",
  admin: "yellow",
};

const PanelLinks = createContext<RouteLink[]>([]);

export function PanelLinksProvider({
  links,
  children,
}: {
  links: RouteLink[];
  children: ReactNode;
}) {
  return <PanelLinks value={links}>{children}</PanelLinks>;
}

export function RoleLinks({
  label,
  links,
  role,
  className = "",
}: {
  label: string;
  links: RouteLink[];
  role: Role | undefined;
  className?: string;
}) {
  const visible = links.filter(
    ({ minRole }) =>
      minRole === undefined || (role !== undefined && hasRole(role, minRole)),
  );
  if (visible.length === 0) return null;
  return (
    <nav aria-label={label} className={`flex flex-wrap gap-1 ${className}`}>
      {visible.map((link) => (
        <NavLink
          key={`${link.path} ${link.label}`}
          to={link.path}
          end
          className={MENU_LINK_CLASS}
        >
          {link.label}
        </NavLink>
      ))}
    </nav>
  );
}

/**
 * The registered panel links that `role` may open, for any page inside the app
 * layout. Renders nothing for readers, or when no feature registers a link.
 */
export function PanelMenu({ role }: { role: Role | undefined }) {
  const links = useContext(PanelLinks);
  if (role === undefined || !hasRole(role, "moderator")) return null;
  return <RoleLinks label="Menu panelu" links={links} role={role} />;
}

function RoleGate({
  minRole,
  onClose,
  children,
}: {
  minRole: PanelRole;
  onClose: () => void;
  children: ReactNode;
}) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  // Asked before the server has confirmed the session, `me` answers "signed out".
  const me = useQuery(api.accounts.queries.me, isAuthenticated ? {} : "skip");
  const { pathname, search } = useLocation();

  let notice: ReactNode = null;
  if (isLoading || (isAuthenticated && me === undefined)) {
    notice = <p>Wczytuję…</p>;
  } else if (!isAuthenticated || !me) {
    const back = new URLSearchParams({ powrot: pathname + search });
    notice = (
      <p>
        <Link to={`/konto?${back}`} className="link">
          Zaloguj się
        </Link>
        , żeby otworzyć panel.
      </p>
    );
  } else if (!hasRole(me.role, minRole)) {
    notice = (
      <p>
        Nie masz uprawnień do tej strony. Potrzebna rola: {ROLE_NAMES[minRole]}.
      </p>
    );
  }
  const isOpen = notice === null;

  const wasOpen = useRef(false);
  useEffect(() => {
    // The content that may have held the focus is gone.
    if (wasOpen.current && !isOpen) onClose();
    wasOpen.current = isOpen;
  }, [isOpen, onClose]);

  return (
    <>
      {/* Stays mounted: screen readers often skip a region that appears with its text. */}
      <div role="status">{notice}</div>
      {isOpen && (
        <>
          <PanelMenu role={me?.role} />
          {children}
        </>
      )}
    </>
  );
}

export function PanelPage({
  title,
  minRole,
  children,
}: {
  title: string;
  minRole: PanelRole;
  children: ReactNode;
}) {
  const page = useRef<HTMLElement>(null);
  const focusHeading = useCallback(() => {
    page.current?.querySelector("h1")?.focus();
  }, []);
  return (
    <section
      ref={page}
      data-accent={ROLE_ACCENTS[minRole]}
      className="mx-auto max-w-3xl space-y-4"
    >
      <PageHeading title={title} />
      {getEnv().convexUrl === undefined ? (
        <p>Ta strona potrzebuje połączenia z serwerem.</p>
      ) : (
        <RoleGate minRole={minRole} onClose={focusHeading}>
          {children}
        </RoleGate>
      )}
    </section>
  );
}
