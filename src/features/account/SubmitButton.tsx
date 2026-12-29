import type { ComponentProps } from "react";
import { Button } from "../../components/ui/Button";

// `aria-disabled` keeps the focus on the button; `useSubmit` drops the repeats.
export function SubmitButton({
  busy,
  ...props
}: ComponentProps<typeof Button> & { busy: boolean }) {
  return (
    <Button
      type="submit"
      aria-busy={busy}
      aria-disabled={busy}
      className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      {...props}
    />
  );
}
