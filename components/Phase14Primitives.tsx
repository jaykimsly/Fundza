'use client';

/**
 * Compatibility layer. The component library now lives in components/ui; these names
 * keep older screens working while they migrate. New code imports from '@/components/ui'.
 */
import type { ReactNode } from 'react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import StatTile from '@/components/ui/StatTile';

export { default as ProgressRing } from '@/components/ui/ProgressRing';
export const FundzaCard = Card;
export const FundzaButton = Button;
export const FundzaBadge = Badge;

export function Metric({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return <StatTile label={label} value={value} detail={detail} />;
}
