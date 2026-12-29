import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { useSubmit } from "../account/useSubmit";
import {
  fromEntry,
  keptDates,
  patchOf,
  type StoredEntry,
} from "./editEntryModel";
import {
  applyDateOnlyRule,
  changedFields,
  ENDED_MESSAGE,
  endingField,
  toEntryFields,
  updateValues,
  type FieldErrors,
  type FormValues,
} from "./entryFormModel";
import { serverMessage, type Problem } from "./formSupport";

const SAVED_MESSAGE = "Zapisano zmiany.";
const NOTHING_TO_SAVE_MESSAGE = "Nie ma zmian do zapisania.";

/** `from` is the version the person started from; their save is checked against it. */
type Draft = { from: StoredEntry; values: FormValues };

const isEmpty = (record: object) => Object.keys(record).length === 0;

export function useEditEntry(entry: StoredEntry) {
  const update = useMutation(api.moderation.mutations.updateEntry);
  const sponsoring =
    useQuery(api.switches.queries.publicState, {})?.sponsoring === true;
  // `null` while nothing is unsaved: the form then follows the live entry.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [problem, setProblem] = useState<Problem & { ended?: boolean }>({
    errors: {},
  });
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, submit } = useSubmit();

  const from = draft?.from ?? entry;
  const values = draft?.values ?? fromEntry(entry);
  // An entry that is already sponsored keeps its box, so that it can be unticked.
  const offersSponsored = sponsoring || from.sponsored;
  const { noCrosspostLocked } = entry;

  // Resolved here and not by the caller: after a request, the dates that decide are
  // those of the entry as it is now.
  if (problem.ended) {
    setProblem({ errors: { [endingField(values)]: ENDED_MESSAGE } });
  }

  function change(patch: Partial<FormValues>, incomplete: FieldErrors) {
    const next = updateValues(values, patch, incomplete);
    const unsaved =
      changedFields(fromEntry(from), next).length > 0 || !isEmpty(incomplete);
    setDraft(unsaved ? { from, values: next } : null);
    if (!unsaved) setProblem({ errors: {} });
    if (!isEmpty(patch)) setNotice(null);
  }

  function nothingToSave() {
    setDraft(null);
    setProblem({ errors: {} });
    setNotice(NOTHING_TO_SAVE_MESSAGE);
  }

  function save(incomplete: FieldErrors) {
    if (busy) return;
    setNotice(null);
    // The date-only rule must not turn an untouched form into a change.
    const untouched = changedFields(fromEntry(from), values).length === 0;
    if (untouched && isEmpty(incomplete)) return nothingToSave();
    const ready = applyDateOnlyRule(values, incomplete);
    setDraft({ from, values: ready });
    const checked = toEntryFields(ready, {
      sponsoring: offersSponsored,
      noCrosspostLocked,
      incomplete,
      kept: keptDates(from, ready),
    });
    if (!checked.ok) return setProblem({ errors: checked.errors });
    const patch = patchOf(from, ready, checked.fields, noCrosspostLocked);
    if (isEmpty(patch)) return nothingToSave();
    setProblem({ errors: {} });
    void submit(
      () =>
        update({
          entryId: from._id,
          expectedUpdatedAt: from.updatedAt,
          patch,
        }),
      () => {
        setDraft(null);
        setNotice(SAVED_MESSAGE);
      },
      (error) => setProblem({ errors: {}, message: serverMessage(error) }),
    );
  }

  function showEnded() {
    setProblem({ errors: {}, ended: true });
  }

  function clearMessages() {
    setProblem({ errors: {} });
    setNotice(null);
  }

  return {
    values,
    showEnded,
    clearMessages,
    unsaved: draft !== null,
    change,
    save,
    problem,
    notice,
    busy,
    offersSponsored,
    noCrosspostLocked,
  };
}
