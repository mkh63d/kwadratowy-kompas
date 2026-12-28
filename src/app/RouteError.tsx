import { PageHeading } from "../components/ui/PageHeading";

export function RouteError() {
  return (
    <div role="alert">
      <PageHeading title="Coś poszło nie tak" />
      <p className="mt-2 text-slate-600">
        Nie udało się wyświetlić tej strony. Odśwież ją albo wybierz inną.
      </p>
    </div>
  );
}
