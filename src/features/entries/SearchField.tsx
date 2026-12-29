import { useRef } from "react";
import { Button } from "../../components/ui/Button";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";

export function SearchField({
  text,
  onChange,
}: {
  text: string;
  onChange: (text: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange("");
    input.current?.focus();
  };

  return (
    <form
      role="search"
      className="md:max-w-xl"
      onSubmit={(event) => event.preventDefault()}
    >
      <Field label="Szukaj">
        <div className="flex flex-wrap gap-2">
          <Input
            ref={input}
            type="search"
            enterKeyHint="search"
            maxLength={200}
            className="flex-[1_1_10rem] [&::-webkit-search-cancel-button]:appearance-none"
            value={text}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              // While composing, Escape belongs to the input method.
              if (event.key !== "Escape" || event.nativeEvent.isComposing) {
                return;
              }
              event.preventDefault();
              clear();
            }}
          />
          {text !== "" && (
            <Button variant="secondary" onClick={clear}>
              Wyczyść
            </Button>
          )}
        </div>
      </Field>
    </form>
  );
}
