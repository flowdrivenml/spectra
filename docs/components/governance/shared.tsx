import { states, type ReviewState } from "@/lib/transparency";

/** Symbol and word together; the colour only repeats them. */
export function State({
  value,
  short,
}: {
  value: ReviewState;
  short?: boolean;
}) {
  const [symbol, label] = states[value];
  return (
    <span className="gov-state" data-state={value} title={label}>
      <span aria-hidden>{symbol}</span>
      <span className={short ? "sr-only" : undefined}>{label}</span>
    </span>
  );
}

export function Legend() {
  return (
    <ul className="gov-legend" aria-label="Review state legend">
      {(Object.keys(states) as ReviewState[]).map((s) => (
        <li key={s}>
          <State value={s} />
        </li>
      ))}
    </ul>
  );
}
