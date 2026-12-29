import type { CSSProperties } from "react";
import { bigText } from "./bigText";

const LINE_HEIGHTS = {
  line: "leading-[1.04]",
  wrap: "leading-[1.04]",
  plain: "leading-[1.15]",
};

const SIZE_CLASSES = {
  line: "text-[length:max(1rem,min(var(--big-max),100cqi/var(--big-em)))]",
  wrap: "text-[length:max(1rem,min(0.6*var(--big-max),100cqi/var(--big-em)))]",
  plain: "text-[length:1.125rem]",
};

/** `className` must set `--big-max`, the largest size the text may take. */
export function BigText({
  text,
  dateTime,
  className,
}: {
  text: string;
  dateTime?: string;
  className: string;
}) {
  const { prefix, value, size, em } = bigText(text);
  const content = (
    <>
      {prefix && (
        // The line break is generated, and a floated or block box would add one
        // to copied text, so it stays "do 5000 zł".
        <span className="text-[length:max(1rem,0.3em)] leading-[1.2] tracking-[-0.04em] whitespace-pre after:content-['\A']">
          {`${prefix} `}
        </span>
      )}
      <span className={LINE_HEIGHTS[size]}>{value}</span>
    </>
  );
  return (
    // `cqi` in the font size is measured on this box.
    <div className={`@container ${className}`}>
      <p
        // The spans carry the line height: one set here would also apply to the
        // prefix line, far above the small text.
        className={`leading-[0] font-extrabold tracking-[-0.04em] wrap-anywhere ${SIZE_CLASSES[size]}`}
        style={{ "--big-em": em } as CSSProperties}
      >
        {dateTime ? <time dateTime={dateTime}>{content}</time> : content}
      </p>
    </div>
  );
}
