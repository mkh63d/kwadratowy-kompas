import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { errorCodeOf } from "../../lib/errors";
import { useSubmit } from "../account/useSubmit";
import { serverMessage } from "./formSupport";
import { AI_OFF } from "./labels";
import type { RawItemDetails } from "./RawItem";

const REFUSALS = {
  rate_limited:
    "Dzienny limit AI jest wykorzystany. Wypełnij formularz ręcznie.",
  conflict: "Tę pozycję właśnie czyta AI albo ktoś już ją obsłużył.",
  switch_off: AI_OFF,
};

/** "Wypełnij przez AI" and "Spróbuj ponownie". A save does not wait for it. */
export function useAskAi(item: RawItemDetails | undefined) {
  const request = useMutation(api.moderation.mutations.fillRawItem);
  const { busy, submit } = useSubmit();
  const [refused, setRefused] = useState<{ message: string; seen?: string }>();
  const fill = item?.fill;
  const shown = [
    fill?.status,
    item?.canFill,
    fill?.status === "filled" && fill.at,
  ].join();
  // A refusal is about the state it was first shown in.
  if (refused && refused.seen !== shown) {
    setRefused(
      refused.seen === undefined ? { ...refused, seen: shown } : undefined,
    );
  }

  function ask() {
    if (!item) return;
    void submit(
      () => {
        setRefused(undefined);
        return request({ rawItemId: item._id });
      },
      () => {},
      (error) => {
        const code = errorCodeOf(error);
        const message =
          code === "rate_limited" ||
          code === "conflict" ||
          code === "switch_off"
            ? REFUSALS[code]
            : serverMessage(error);
        setRefused({ message });
      },
    );
  }

  return { ask, asking: busy, refusal: refused?.message };
}
