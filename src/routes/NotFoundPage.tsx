import { Link } from "react-router";
import { PageHeading } from "../components/ui/PageHeading";

export function NotFoundPage() {
  return (
    <section className="mx-auto max-w-3xl">
      <PageHeading title="Nie znaleziono strony" />
      <p className="mt-2">
        <Link to="/" className="link-block">
          Wróć na stronę główną
        </Link>
      </p>
    </section>
  );
}
