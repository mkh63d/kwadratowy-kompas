export function StepHeading({ title }: { title: string }) {
  return (
    <h2
      tabIndex={-1}
      className="rounded text-xl font-semibold focus-visible:outline-2 focus-visible:outline-indigo-600"
    >
      {title}
    </h2>
  );
}
