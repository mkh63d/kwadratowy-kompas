import { getEnv } from "../lib/env";

const REPOSITORY_URL = "https://github.com/mkh63d/kwadratowy-kompas";
const COMMIT_SHA = /^[0-9a-f]{7,40}$/i;

// AGPL-3.0 §13: users of the hosted app must be offered the source they are running.
export function SourceLink() {
  const { commitSha } = getEnv();
  const href =
    commitSha && COMMIT_SHA.test(commitSha)
      ? `${REPOSITORY_URL}/tree/${commitSha}`
      : REPOSITORY_URL;

  return (
    <a
      href={href}
      className="rounded underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-indigo-600"
    >
      Kod źródłowy
    </a>
  );
}
