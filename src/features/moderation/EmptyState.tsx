import { useLayoutEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";

export function EmptyState({ text }: { text: string }) {
  const navigate = useNavigate();
  const box = useRef<HTMLDivElement>(null);

  // New rows take the button away; the list's message region stays.
  useLayoutEffect(() => {
    const own = box.current!;
    return () => {
      if (!own.contains(document.activeElement)) return;
      own
        .closest<HTMLElement>('[role="status"]')
        ?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div ref={box} className="space-y-2">
      <p>{text}</p>
      <Button onClick={() => void navigate("/panel/wpisy/nowy")}>
        Dodaj wpis
      </Button>
    </div>
  );
}
