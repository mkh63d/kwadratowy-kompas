// The server does not promise a safe address, so anything but plain https gets no link.
export function httpsUrl(value: string | undefined): URL | undefined {
  if (!value || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  const safe = url.protocol === "https:" && !url.username && !url.password;
  return safe ? url : undefined;
}
