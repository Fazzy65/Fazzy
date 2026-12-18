const LABELS: Record<string, string> = {
  queued: 'Queued',
  processing: 'Processing',
  done: 'Ready',
  failed: 'Failed',
  pending: 'Queued',
  rendering: 'Rendering',
};

export default function StatusPill({ status }: { status: string }) {
  const key = status.toLowerCase();
  return (
    <span className={`pill pill-${key}`}>
      <span className="pill-dot" />
      {LABELS[key] ?? status}
    </span>
  );
}
