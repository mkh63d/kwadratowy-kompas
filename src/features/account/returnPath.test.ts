import { describe, expect, it } from "vitest";
import { panelReturnPath } from "./returnPath";

describe("panelReturnPath", () => {
  it.each([
    "/panel",
    "/panel/",
    "/PANEL",
    "/Panel/Wpisy",
    "/panel/wpisy/nowy?surowa=abc_1-2",
    "/panel?q=%C5%82%20a+b&status=pending",
    "/panel/wpisy/jd7x?from=/panel",
  ])("accepts %j", (path) => {
    expect(panelReturnPath(path)).toBe(path);
  });

  it.each([
    null,
    "",
    "/",
    "/konto",
    "panel",
    "//host",
    "//host/panel",
    "/\\host",
    "\\/host",
    "/panel\\..\\konto",
    "https://host/panel",
    "http:/panel",
    "javascript:alert(1)",
    "%2Fpanel",
    "%2F%2Fhost",
    "/%70anel",
    "/panel%2F..%2Fkonto",
    "/panel/%2e%2e/konto",
    "/panel/%2E%2E",
    "/panel%5C..",
    "/panelx",
    "/panel-x",
    "/panel.x",
    "/panel/..",
    "/panel/../konto",
    "/panel/./../..",
    "/panel/..?a=1",
    "/panel//host",
    "/\t/host",
    "/panel\n",
    " /panel",
    "/panel#x",
    "/panel?a=1\n",
    "/panel?a=\\",
  ])("refuses %j", (path) => {
    expect(panelReturnPath(path)).toBeNull();
  });
});
