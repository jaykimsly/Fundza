type ProgressRingProps = { value: number; label?: string; size?: number; stroke?: number; /** Text in the middle; defaults to the percentage. */ center?: string | number };

export default function ProgressRing({ value, label, size = 92, stroke = 8, center }: ProgressRingProps) {
  const safeValue = Math.min(100, Math.max(0, value));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - safeValue / 100);
  return (
    <div className="fd-ring" aria-label={label || `${Math.round(safeValue)}% complete`} role="img" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--fd-track)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--fd-brand)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <strong style={{ fontSize: size < 80 ? '1rem' : '1.3rem' }}>{center ?? `${Math.round(safeValue)}%`}</strong>
    </div>
  );
}
