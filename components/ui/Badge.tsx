import type { HTMLAttributes, ReactNode } from 'react';

export type Tone = 'brand' | 'success' | 'warning' | 'danger' | 'neutral';
type BadgeProps = HTMLAttributes<HTMLSpanElement> & { children: ReactNode; tone?: Tone };

export default function Badge({ children, tone = 'brand', className = '', ...props }: BadgeProps) {
  return <span className={`fd-chip fd-chip-${tone} ${className}`.trim()} {...props}>{children}</span>;
}
