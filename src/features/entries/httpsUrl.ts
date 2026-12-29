function parse(value: string): URL | undefined {
  try {
    // `URL.canParse` is missing in browsers the build still targets.
    return new URL(value);
  } catch {
    return undefined;
  }
}

// The server does not promise a safe address, so anything but plain https gets no link.
export function httpsUrl(value: string | undefined): URL | undefined {
  const url = value ? parse(value) : undefined;
  const safe = url?.protocol === "https:" && !url.username && !url.password;
  return safe ? url : undefined;
}
