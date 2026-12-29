import { isAllowedUrl } from "./entryFormModel";
import { LINK_CLASS } from "./linkClass";

export function SourceUrl({ url }: { url: string }) {
  return (
    <p className="text-sm wrap-anywhere">
      {isAllowedUrl(url) ? (
        // A new tab, so that the typed text is not lost.
        <a href={url} target="_blank" rel="noreferrer" className={LINK_CLASS}>
          {url}
        </a>
      ) : (
        url
      )}
    </p>
  );
}
