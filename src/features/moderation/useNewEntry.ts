import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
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
  type FieldName,
  type FormValues,
} from "./entryFormModel";
import {
  confirmDoubt,
  editFill,
  fillableUnits,
  fillEmpty,
  newFill,
  receiveResult,
  UNIT_FIELDS,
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
  // Errors of fields a result has filled since they were reported. `problem` itself
  // stays, because a new object would move the focus.
  const [outdated, setOutdated] = useState<{
    of: Problem;
    names: FieldName[];
  }>();
  const errors = { ...problem.errors };
  if (outdated?.of === problem) {
    for (const name of outdated.names) delete errors[name];
  }
  const [done, setDone] = useState<Done | null>(null);
  const { busy, submit } = useSubmit();

  function change(patch: Partial<FormValues>, incomplete: FieldErrors) {
    setForm((previous) => editFill(previous, patch, incomplete));
  }

  /** Returns whether the form changes. */
  function takeResult(result: FillResult, incomplete: FieldErrors) {
    const next = receiveResult(form, result, incomplete);
    if (next === form) return false;
    setForm(next);
    if (next.takenAt !== form.takenAt) {
      dropErrors(Object.keys(next.marks) as SuggestedField[]);
    }
    return true;
  }

  function dropErrors(units: SuggestedField[]) {
    const filled = units.flatMap((unit) => UNIT_FIELDS[unit]);
    setOutdated((previous) => ({
      of: problem,
      names: [...(previous?.of === problem ? previous.names : []), ...filled],
    }));
  }

  /** "Uzupełnij puste pola". */
  function fillBlanks(result: FillResult, incomplete: FieldErrors) {
    if (busy) return;
    dropErrors(fillableUnits(form, result, incomplete));
    setForm(fillEmpty(form, result, incomplete));
  }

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
    fillBlanks,
    confirm,
    errors,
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
