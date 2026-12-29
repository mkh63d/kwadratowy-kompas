import { Link } from "react-router";

export function BrandLink() {
  return (
    <Link
      to="/"
      aria-label="Kwadratowy Kompas"
      className="inline-flex min-h-11 min-w-11 items-center rounded-xl"
    >
      {/* Forced colours leave SVG fills alone, so every part follows the text colour there. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 136.235 99"
        className="text-fg h-7 w-9.5 shrink-0 fill-current forced-colors:text-[LinkText]"
      >
        <polygon points="26.235,0 113.235,0 108.067,19.5 21.068,19.5" />
        <polygon
          className="fill-lime forced-colors:fill-current"
          points="113.235,0 136.235,0 115.168,79.5 92.168,79.5"
        />
        <polygon points="28.168,79.5 115.168,79.5 110,99 23,99" />
        <polygon
          className="fill-lime forced-colors:fill-current"
          points="21.068,19.5 44.068,19.5 23,99 0,99"
        />
      </svg>
    </Link>
  );
}
