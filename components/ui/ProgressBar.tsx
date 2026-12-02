type ProgressBarProps = {
  value: number;
  /** Optional target marker, 0–100. */
  target?: number;
  tone?: 'brand' | 'xp' | 'success' | 'danger';
  label?: string;
};

/** Horizontal progress with an optional target marker. */
export default function ProgressBar({ value, target, tone = 'brand', label }: ProgressBarProps) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={`fd-bar fd-bar-${tone}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} aria-label={label}>
      <span style={{ width: `${v}%` }} />
      {typeof target === 'number' && <i style={{ left: `${Math.max(0, Math.min(100, target))}%` }} aria-hidden="true" />}
    </div>
  );
}
