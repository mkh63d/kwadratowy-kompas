export function OfflineBanner() {
  return (
    <div role="status" className="on-paper px-gutter py-2 text-sm">
      Tryb offline: backend Convex nie jest skonfigurowany. Uruchom{" "}
      <code>npm run dev</code>, aby go połączyć.
    </div>
  );
}
