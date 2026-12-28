import { describe, expect, it } from "vitest";
import { roleValidator } from "../../convex/lib/enums";
import { ROLE_RANK } from "./roleRank";

describe("ROLE_RANK", () => {
  it("ranks the roles in the order the server declares them", () => {
    const ranked = Object.entries(ROLE_RANK)
      .sort(([, a], [, b]) => a - b)
      .map(([role]) => role);
    expect(ranked).toEqual(roleValidator.members.map((member) => member.value));
  });
});
