import { useConvexAuth, useQuery } from "convex/react";
import { createContext, useContext, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { api } from "../../convex/_generated/api";
import { roleValidator, type Role } from "../../convex/lib/enums";
import { PageHeading } from "../components/ui/PageHeading";
import { getEnv } from "../lib/env";
import type { RouteLink } from "./Layout";

type PanelRole = Exclude<Role, "user">;

const ROLE_NAMES: Record<PanelRole, string> = {
  moderator: "moderator",
  admin: "administrator",
};

// The union is declared from the lowest privilege to the highest.
const ROLES: Role[] = roleValidator.members.map((member) => member.value);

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
      minRole === undefined ||
      (role !== undefined && ROLES.indexOf(role) >= ROLES.indexOf(minRole)),
  );
  if (visible.length === 0) return null;
  return (
    <nav aria-label={label} className={`flex flex-wrap gap-4 ${className}`}>
      {visible.map((link) => (
        <NavLink
          key={`${link.path} ${link.label}`}
          to={link.path}
          end
          className="rounded text-sm font-medium focus-visible:outline-2 focus-visible:outline-indigo-600 aria-[current=page]:underline"
        >
          {link.label}
        </NavLink>
      ))}
    </nav>
  );
}

function RoleGate({
  minRole,
  children,
}: {
  minRole: PanelRole;
  children: ReactNode;
}) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  // Asked before the server has confirmed the session, `me` answers "signed out".
  const me = useQuery(api.accounts.queries.me, isAuthenticated ? {} : "skip");
  const { pathname, search } = useLocation();
  const links = useContext(PanelLinks);

  if (isLoading || (isAuthenticated && me === undefined)) {
    return <p role="status">Wczytuję…</p>;
  }
  if (!isAuthenticated || !me) {
    const back = new URLSearchParams({ powrot: pathname + search });
    return (
      <p>
        <Link
          to={`/konto?${back}`}
          className="rounded text-indigo-600 underline focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          Zaloguj się
        </Link>
        , żeby otworzyć panel.
      </p>
    );
  }
  if (ROLES.indexOf(me.role) < ROLES.indexOf(minRole)) {
    return (
      <p>
        Nie masz uprawnień do tej strony. Potrzebna rola: {ROLE_NAMES[minRole]}.
      </p>
    );
  }
  return (
    <>
      <RoleLinks label="Menu panelu" links={links} role={me.role} />
      {children}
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
  return (
    <section className="space-y-4">
      <PageHeading title={title} />
      {getEnv().convexUrl === undefined ? (
        <p>Ta strona potrzebuje połączenia z serwerem.</p>
      ) : (
        <RoleGate minRole={minRole}>{children}</RoleGate>
      )}
    </section>
  );
}
