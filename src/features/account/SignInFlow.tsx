import { useAuthActions } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  type SubmitEvent,
} from "react";
import { z } from "zod";
import { api } from "../../../convex/_generated/api";
import { Button } from "../../components/ui/Button";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { errorCodeOf } from "../../lib/errors";
import { isConnectionLost } from "./connection";
import { StepHeading } from "./StepHeading";
import { SubmitButton } from "./SubmitButton";
import { useFocusOnChange } from "./useFocusOnChange";
import { useSubmit } from "./useSubmit";

const MIN_PASSWORD_LENGTH = 10;
const GENERAL_ERROR = "Coś poszło nie tak. Spróbuj ponownie.";
const SIGN_IN_FAILED =
  "Nie udało się zalogować. Sprawdź e-mail i hasło albo ustaw nowe hasło.";
const CODE_FAILED = "Kod jest błędny albo wygasł.";
const RESET_SENT =
  "Jeśli to konto istnieje, wysłaliśmy kod. Jest ważny 15 minut.";
const RATE_LIMITED =
  "Za dużo próśb o kod. Ostatni kod działa przez 15 minut, a o nowy poproś za godzinę.";
const CODE_HINT = "Kod z wiadomości e-mail. Jest ważny 15 minut.";
const LENGTH_HINT = `Co najmniej ${MIN_PASSWORD_LENGTH} znaków.`;

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

type Step =
  | { name: "signIn" | "signUp" | "reset" | "newPassword"; email: string }
  | { name: "code"; email: string; password: string };

type Notice = { text: string; isError: boolean; takesFocus: boolean };

type StepProps = {
  email: string;
  go: (step: Step, notice?: Notice) => void;
  notify: (notice: Notice | null) => void;
};

const info = (text: string): Notice => ({
  text,
  isError: false,
  takesFocus: false,
});
const failure = (text: string): Notice => ({
  text,
  isError: true,
  takesFocus: true,
});

type Errors = Partial<Record<"email" | "password" | "code", string>>;

function useStepForm(notify: StepProps["notify"]) {
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const { busy, submit: send } = useSubmit();

  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  function handle(run: () => void) {
    return (event: SubmitEvent) => {
      event.preventDefault();
      if (busy) return;
      notify(null);
      setErrors({});
      run();
    };
  }

  // A lost connection keeps the step as it is, whatever the step does with a refusal.
  function submit<T>(
    call: () => Promise<T>,
    done: (value: T) => void,
    refused: (error: unknown) => void,
  ) {
    return send(call, done, (error) => {
      if (isConnectionLost(error)) notify(failure(GENERAL_ERROR));
      else refused(error);
    });
  }

  return { form, errors, setErrors, busy, submit, handle };
}

function checkEmail(value: string) {
  const parsed = emailSchema.safeParse(value);
  return parsed.success
    ? { email: parsed.data }
    : { email: "", error: "Podaj poprawny adres e-mail." };
}

function checkNewPassword(value: string) {
  return [...value].length < MIN_PASSWORD_LENGTH
    ? `Hasło musi mieć co najmniej ${MIN_PASSWORD_LENGTH} znaków.`
    : undefined;
}

function hasErrors(errors: Errors) {
  return Object.values(errors).some(Boolean);
}

function EmailField({
  value,
  error,
  onChange,
}: {
  value: string;
  error?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <Field label="E-mail" error={error}>
      <Input
        type="email"
        name="email"
        autoComplete="username"
        value={value}
        readOnly={!onChange}
        onChange={(event) => onChange?.(event.target.value)}
      />
    </Field>
  );
}

function PasswordField({
  label,
  autoComplete,
  value,
  error,
  hint,
  onChange,
}: {
  label: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  error?: string;
  hint?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label} error={error} hint={hint}>
      <Input
        type="password"
        name={autoComplete}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

function CodeField({
  value,
  error,
  onChange,
}: {
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label="Kod" hint={CODE_HINT} error={error}>
      <Input
        name="code"
        autoComplete="one-time-code"
        inputMode="numeric"
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\s/g, ""))}
      />
    </Field>
  );
}

function StepLayout({
  title,
  form,
  onSubmit,
  children,
  links,
}: {
  title: string;
  form: RefObject<HTMLFormElement | null>;
  onSubmit: (event: SubmitEvent) => void;
  children: ReactNode;
  links: ReactNode;
}) {
  return (
    <div className="space-y-4">
      <StepHeading title={title} />
      {/* `post`: a submit that escaped the handler must not put the fields in the URL. */}
      <form
        ref={form}
        method="post"
        noValidate
        onSubmit={onSubmit}
        className="space-y-4"
      >
        {children}
      </form>
      <div className="flex flex-wrap gap-2">{links}</div>
    </div>
  );
}

function BackToSignIn({ email, go }: Pick<StepProps, "email" | "go">) {
  return (
    <Button variant="secondary" onClick={() => go({ name: "signIn", email })}>
      Wróć do logowania
    </Button>
  );
}

function CredentialsStep({
  flow,
  canSignUp,
  onClosed,
  go,
  notify,
  ...props
}: StepProps & {
  flow: "signIn" | "signUp";
  canSignUp: boolean;
  onClosed: (email: string) => void;
}) {
  const { signIn } = useAuthActions();
  const [email, setEmail] = useState(props.email);
  const [password, setPassword] = useState("");
  const { form, errors, setErrors, busy, submit, handle } = useStepForm(notify);
  const isSignUp = flow === "signUp";

  // A request already running finishes first, so that its answer counts.
  const closed = isSignUp && !canSignUp && !busy;
  useEffect(() => {
    if (closed) onClosed(email);
  }, [closed, email, onClosed]);

  const onSubmit = handle(() => {
    const checked = checkEmail(email);
    const invalid: Errors = {
      email: checked.error,
      password: isSignUp
        ? checkNewPassword(password)
        : password
          ? undefined
          : "Podaj hasło.",
    };
    if (hasErrors(invalid)) return setErrors(invalid);
    const toCodeStep = (notice?: Notice) =>
      go({ name: "code", email: checked.email, password }, notice);

    void submit(
      () => signIn("password", { flow, email: checked.email, password }),
      ({ signingIn }) => {
        if (signingIn) setPassword("");
        else toCodeStep();
      },
      (error) => {
        if (errorCodeOf(error) === "rate_limited") {
          // Only an unconfirmed account can hit this on sign-in, and its last code still works.
          if (isSignUp) notify(failure(RATE_LIMITED));
          else toCodeStep({ ...failure(RATE_LIMITED), takesFocus: false });
        } else if (isSignUp) {
          notify(failure(GENERAL_ERROR));
        } else {
          setErrors({ password: SIGN_IN_FAILED });
        }
      },
    );
  });

  return (
    <StepLayout
      title={isSignUp ? "Zakładanie konta" : "Logowanie"}
      form={form}
      onSubmit={onSubmit}
      links={
        <>
          <Button
            variant="secondary"
            onClick={() => go({ name: "reset", email })}
          >
            Ustaw nowe hasło
          </Button>
          {isSignUp ? (
            <BackToSignIn email={email} go={go} />
          ) : (
            canSignUp && (
              <Button
                variant="secondary"
                onClick={() => go({ name: "signUp", email })}
              >
                Załóż konto
              </Button>
            )
          )}
        </>
      }
    >
      <EmailField value={email} error={errors.email} onChange={setEmail} />
      <PasswordField
        label="Hasło"
        autoComplete={isSignUp ? "new-password" : "current-password"}
        hint={isSignUp ? LENGTH_HINT : undefined}
        value={password}
        error={errors.password}
        onChange={setPassword}
      />
      <SubmitButton busy={busy}>
        {isSignUp ? "Załóż konto" : "Zaloguj się"}
      </SubmitButton>
    </StepLayout>
  );
}

function CodeStep({
  email,
  password,
  go,
  notify,
  onSignedIn,
}: StepProps & { password: string; onSignedIn: () => void }) {
  const { signIn } = useAuthActions();
  const [code, setCode] = useState("");
  const { form, errors, setErrors, busy, submit, handle } = useStepForm(notify);

  const onSubmit = handle(() => {
    if (!code) return setErrors({ code: "Podaj kod z e-maila." });
    const failed = () => setErrors({ code: CODE_FAILED });
    void submit(
      () =>
        signIn("password", {
          flow: "email-verification",
          email,
          code,
          password,
        }),
      ({ signingIn }) => (signingIn ? onSignedIn() : failed()),
      failed,
    );
  });

  return (
    <StepLayout
      title="Potwierdź adres e-mail"
      form={form}
      onSubmit={onSubmit}
      links={<BackToSignIn email={email} go={go} />}
    >
      <CodeField value={code} error={errors.code} onChange={setCode} />
      <SubmitButton busy={busy}>Potwierdź</SubmitButton>
    </StepLayout>
  );
}

function ResetStep({ go, notify, ...props }: StepProps) {
  const { signIn } = useAuthActions();
  const [email, setEmail] = useState(props.email);
  const { form, errors, setErrors, busy, submit, handle } = useStepForm(notify);

  const onSubmit = handle(() => {
    const checked = checkEmail(email);
    if (checked.error) return setErrors({ email: checked.error });
    const next = (notice: Notice) =>
      go({ name: "newPassword", email: checked.email }, notice);
    void submit(
      () => signIn("password", { flow: "reset", email: checked.email }),
      () => next(info(RESET_SENT)),
      (error) =>
        next(
          errorCodeOf(error) === "rate_limited"
            ? { ...failure(RATE_LIMITED), takesFocus: false }
            : info(RESET_SENT),
        ),
    );
  });

  return (
    <StepLayout
      title="Ustaw nowe hasło"
      form={form}
      onSubmit={onSubmit}
      links={<BackToSignIn email={email} go={go} />}
    >
      <EmailField value={email} error={errors.email} onChange={setEmail} />
      <SubmitButton busy={busy}>Wyślij kod</SubmitButton>
    </StepLayout>
  );
}

function NewPasswordStep({ email, go, notify }: StepProps) {
  const { signIn } = useAuthActions();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const { form, errors, setErrors, busy, submit, handle } = useStepForm(notify);

  const onSubmit = handle(() => {
    const invalid: Errors = {
      code: code ? undefined : "Podaj kod z e-maila.",
      password: checkNewPassword(password),
    };
    if (hasErrors(invalid)) return setErrors(invalid);
    const failed = () => setErrors({ code: CODE_FAILED });
    void submit(
      () =>
        signIn("password", {
          flow: "reset-verification",
          email,
          code,
          newPassword: password,
        }),
      ({ signingIn }) => (signingIn ? setPassword("") : failed()),
      failed,
    );
  });

  return (
    <StepLayout
      title="Kod i nowe hasło"
      form={form}
      onSubmit={onSubmit}
      links={<BackToSignIn email={email} go={go} />}
    >
      {/* Tells password managers which account the new password belongs to. */}
      <EmailField value={email} />
      <CodeField value={code} error={errors.code} onChange={setCode} />
      <PasswordField
        label="Nowe hasło"
        autoComplete="new-password"
        hint={LENGTH_HINT}
        value={password}
        error={errors.password}
        onChange={setPassword}
      />
      <SubmitButton busy={busy}>Zapisz hasło i zaloguj</SubmitButton>
    </StepLayout>
  );
}

export function SignInFlow() {
  const canSignUp =
    useQuery(api.switches.queries.publicState, {})?.registration === true;
  const [step, setStep] = useState<Step>({ name: "signIn", email: "" });
  const [notice, setNotice] = useState<Notice | null>(null);
  const region = useRef<HTMLDivElement>(null);

  const container = useFocusOnChange<HTMLDivElement>(step.name);
  // Not `go`: the message of a sign-up that has just failed stays.
  const closeSignUp = useCallback(
    (email: string) => setStep({ name: "signIn", email }),
    [],
  );

  useEffect(() => {
    if (notice?.takesFocus) region.current?.focus();
  }, [notice]);

  const props: StepProps = {
    email: step.email,
    go: (next, nextNotice) => {
      setStep(next);
      setNotice(nextNotice ?? null);
    },
    notify: setNotice,
  };

  return (
    <div className="max-w-sm space-y-4">
      <div
        ref={region}
        role="status"
        tabIndex={-1}
        className={`rounded text-sm focus-visible:outline-2 focus-visible:outline-indigo-600 ${notice?.isError ? "text-red-700" : "text-slate-600"}`}
      >
        {notice && <p>{notice.text}</p>}
      </div>
      <div ref={container}>
        {(step.name === "signIn" || step.name === "signUp") && (
          <CredentialsStep
            key={step.name}
            flow={step.name}
            canSignUp={canSignUp}
            onClosed={closeSignUp}
            {...props}
          />
        )}
        {step.name === "code" && (
          <CodeStep
            password={step.password}
            onSignedIn={() => setStep({ ...step, password: "" })}
            {...props}
          />
        )}
        {step.name === "reset" && <ResetStep {...props} />}
        {step.name === "newPassword" && <NewPasswordStep {...props} />}
      </div>
    </div>
  );
}
