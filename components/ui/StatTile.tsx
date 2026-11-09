import type { ReactNode } from 'react';

type StatTileProps = { label: string; value: ReactNode; detail?: ReactNode; tone?: 'default' | 'xp' | 'streak' | 'brand' };

/** Small number + label block, used in grids of stats. */
export default function StatTile({ label, value, detail, tone = 'default' }: StatTileProps) {
  return (
    <div className={`fd-stat fd-stat-${tone}`}>
      <strong>{value}</strong>
      <span>{label}</span>
      {detail ? <small>{detail}</small> : null}
    </div>
  );
}
