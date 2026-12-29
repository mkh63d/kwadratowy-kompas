export function StepHeading({ title }: { title: string }) {
  return (
    <h2 tabIndex={-1} className="rounded text-xl font-semibold">
      {title}
    </h2>
  );
}
