import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { hasEnded } from "../../../convex/lib/entryDates";
import { errorCodeOf } from "../../lib/errors";
import { useSubmit } from "../account/useSubmit";
import {
  applyDateOnlyRule,
  EMPTY_VALUES,
  ENDED_MESSAGE,
  endingField,
  isAllowedUrl,
  toEntryFields,
  updateValues,
  type FieldErrors,
  type FormValues,
} from "./entryFormModel";
import type { RawItemDetails } from "./RawItem";

const CONFLICT_MESSAGE =
  "Ktoś zmienił ten wpis w międzyczasie. Skopiuj swoje zmiany i odśwież stronę.";
const FORBIDDEN_MESSAGE =
  "Nie masz uprawnień do tej strony. Potrzebna rola: moderator.";
const GENERAL_MESSAGE = "Coś poszło nie tak. Spróbuj ponownie.";

export type Done =
  | { kind: "published"; slug: string }
  | { kind: "draft" }
  | { kind: "dismissed" };

/** A new object after every failed attempt, so that focus moves again. */
export type Problem = { errors: FieldErrors; message?: string };

function serverMessage(error: unknown) {
  const code = errorCodeOf(error);
  if (code === "conflict") return CONFLICT_MESSAGE;
  if (code === "forbidden") return FORBIDDEN_MESSAGE;
  return GENERAL_MESSAGE;
}

export function useNewEntry(item: RawItemDetails | undefined) {
  const create = useMutation(api.moderation.mutations.createEntry);
  const dismiss = useMutation(api.moderation.mutations.dismissRawItem);
  const sponsoring =
    useQuery(api.switches.queries.publicState, {})?.sponsoring === true;
  const noCrosspostLocked = item?.noCrosspostLocked ?? false;
  const [values, setValues] = useState<FormValues>(() => ({
    ...EMPTY_VALUES,
    url: isAllowedUrl(item?.url) ? item.url : "",
  }));
  const [problem, setProblem] = useState<Problem>({ errors: {} });
  const [done, setDone] = useState<Done | null>(null);
  const { busy, submit } = useSubmit();

  function change(patch: Partial<FormValues>) {
    setValues((previous) => updateValues(previous, patch));
  }

  function save(publish: boolean, incomplete: FieldErrors) {
    if (busy) return;
    const ready = applyDateOnlyRule(values);
    setValues(ready);
    const checked = toEntryFields(ready, { sponsoring, noCrosspostLocked });
    if (!checked.ok || Object.keys(incomplete).length > 0) {
      const errors = checked.ok ? {} : checked.errors;
      return setProblem({ errors: { ...errors, ...incomplete } });
    }
    const { fields } = checked;
    const ended = () => publish && hasEnded(fields, Date.now());
    const endedProblem = { errors: { [endingField(ready)]: ENDED_MESSAGE } };
    if (ended()) return setProblem(endedProblem);
    setProblem({ errors: {} });
    void submit(
      () => create({ fields, publish, rawItemId: item?._id }),
      ({ slug }) =>
        setDone(publish ? { kind: "published", slug } : { kind: "draft" }),
      (error) =>
        setProblem(
          // It can have ended while the request was on its way.
          errorCodeOf(error) === "invalid" && ended()
            ? endedProblem
            : { errors: {}, message: serverMessage(error) },
        ),
    );
  }

  function dismissItem() {
    if (!item || busy) return;
    setProblem({ errors: {} });
    void submit(
      () => dismiss({ rawItemId: item._id }),
      () => setDone({ kind: "dismissed" }),
      (error) => setProblem({ errors: {}, message: serverMessage(error) }),
    );
  }

  return {
    values,
    change,
    save,
    dismissItem,
    problem,
    done,
    busy,
    sponsoring,
    noCrosspostLocked,
  };
}
