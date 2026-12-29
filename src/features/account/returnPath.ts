// An allowlist: plain segments only, so no host, backslash, dot or percent-encoded
// path can get through. Percent signs are fine in the query string.
const PANEL_PATH = /^\/panel(?:\/[\w-]+)*\/?(?:\?[\w.~%&=+*,:;@!$'()/?-]*)?$/i;

export function panelReturnPath(value: string | null): string | null {
  return value !== null && PANEL_PATH.test(value) ? value : null;
}
