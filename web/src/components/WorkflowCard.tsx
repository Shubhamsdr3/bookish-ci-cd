type Props = {
  title: string;
  description: string;
  actionLabel: string;
  canStart: boolean;
  busy: boolean;
  onStart: () => void;
};

export function WorkflowCard({ title, description, actionLabel, canStart, busy, onStart }: Props) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <p>{description}</p>
      {canStart && (
        <button type="button" className="button primary" disabled={busy} onClick={onStart}>
          {busy ? 'Starting…' : actionLabel}
        </button>
      )}
    </section>
  );
}
