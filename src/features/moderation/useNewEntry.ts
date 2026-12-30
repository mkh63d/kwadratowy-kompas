import { useMutation, useQuery } from "convex/react";
import { useCallback, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { hasEnded } from "../../../convex/lib/entryDates";
import type { SuggestedField } from "../../../convex/lib/enums";
import { errorCodeOf } from "../../lib/errors";
import { useSubmit } from "../account/useSubmit";
import {
  applyDateOnlyRule,
  ENDED_MESSAGE,
  endingField,
  toEntryFields,
  type FieldErrors,
  type FormValues,
} from "./entryFormModel";
import {
  confirmDoubt,
  editFill,
  newFill,
  receiveResult,
  type FillResult,
  type FormFill,
} from "./fillModel";
import { serverMessage, type Problem } from "./formSupport";
import type { RawItemDetails } from "./RawItem";

export type Done =
  | { kind: "published"; slug: string }
  | { kind: "draft" }
  | { kind: "dismissed" };

export function useNewEntry(item: RawItemDetails | undefined) {
  const create = useMutation(api.moderation.mutations.createEntry);
  const dismiss = useMutation(api.moderation.mutations.dismissRawItem);
  const sponsoring =
    useQuery(api.switches.queries.publicState, {})?.sponsoring === true;
  const noCrosspostLocked = item?.noCrosspostLocked ?? false;
  const [form, setForm] = useState<FormFill>(() => newFill(item?.url));
  const { values } = form;
  const [problem, setProblem] = useState<Problem>({ errors: {} });
  const [done, setDone] = useState<Done | null>(null);
  const { busy, submit } = useSubmit();

  function change(patch: Partial<FormValues>, incomplete: FieldErrors) {
    setForm((previous) => editFill(previous, patch, incomplete));
  }

  const takeResult = useCallback(
    (result: FillResult, incomplete: FieldErrors) =>
      setForm((previous) => receiveResult(previous, result, incomplete)),
    [],
  );

  const confirm = (unit: SuggestedField) =>
    setForm((previous) => confirmDoubt(previous, unit));

  function save(publish: boolean, incomplete: FieldErrors) {
    if (busy) return;
    const ready = applyDateOnlyRule(values, incomplete);
    setForm({ ...form, values: ready });
    const checked = toEntryFields(ready, {
      sponsoring,
      noCrosspostLocked,
      incomplete,
    });
    if (!checked.ok) return setProblem({ errors: checked.errors });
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
    form,
    values,
    takeResult,
    confirm,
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
