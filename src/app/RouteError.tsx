export function RouteError() {
  return (
    <div role="alert">
      <h1 className="text-2xl font-semibold">Coś poszło nie tak</h1>
      <p className="mt-2 text-slate-600">
        Nie udało się wyświetlić tej strony. Odśwież ją albo wybierz inną.
      </p>
    </div>
  );
}
