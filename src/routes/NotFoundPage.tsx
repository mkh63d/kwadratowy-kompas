import { Link } from "react-router";
import { PageHeading } from "../components/ui/PageHeading";

export function NotFoundPage() {
  return (
    <section>
      <PageHeading title="Nie znaleziono strony" />
      <p className="mt-2">
        <Link to="/" className="text-indigo-600 underline">
          Wróć na stronę główną
        </Link>
      </p>
    </section>
  );
}
