import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { appError, type AppErrorCode } from "../../convex/lib/errors";
import { errorCodeOf } from "./errors";

function thrownBy(code: AppErrorCode) {
  try {
    appError(code, "details");
  } catch (error) {
    return error;
  }
}

function hostile() {
  return new Proxy(
    {},
    {
      getPrototypeOf() {
        throw new Error("no prototype");
      },
    },
  );
}

describe("errorCodeOf", () => {
  it.each<AppErrorCode>([
    "unauthenticated",
    "forbidden",
    "switch_off",
    "not_found",
    "invalid",
    "conflict",
    "rate_limited",
  ])("reads %s from a server error", (code) => {
    expect(errorCodeOf(thrownBy(code))).toBe(code);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a string", "conflict"],
    ["a plain error", new Error("conflict")],
    ["a look-alike", { data: { code: "conflict" } }],
    ["string data", new ConvexError("conflict")],
    ["null data", new ConvexError(null)],
    ["an unknown code", new ConvexError({ code: "teapot" })],
    ["an inherited name", new ConvexError({ code: "toString" })],
    ["a non-string code", new ConvexError({ code: ["conflict"] })],
    ["a value that throws on inspection", hostile()],
  ])("returns null for %s", (_, error) => {
    expect(errorCodeOf(error)).toBeNull();
  });
});
