import type { Role } from "../../convex/lib/enums";

// A copy, so that readers do not download the server's validators; a test pins the order.
export const ROLE_RANK: Record<Role, number> = {
  user: 0,
  moderator: 1,
  admin: 2,
};

export function hasRole(role: Role, minRole: Role) {
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

export function canSee(
  { minRole }: { minRole?: Role },
  role: Role | undefined,
) {
  return (
    minRole === undefined || (role !== undefined && hasRole(role, minRole))
  );
}
