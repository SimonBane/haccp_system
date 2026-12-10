export function TimeChips({ times }: { times: readonly string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {times.map((time) => (
        <span
          key={time}
          className="rounded-md bg-muted px-1.5 py-px text-xs font-medium tabular-nums"
        >
          {time}
        </span>
      ))}
    </div>
  );
}
