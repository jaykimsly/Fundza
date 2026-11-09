import type { ReactNode } from 'react';
import AppIcon, { type IconName } from '@/components/AppIcon';

type EmptyStateProps = { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode };

export default function EmptyState({ icon = 'spark', title, children, action }: EmptyStateProps) {
  return (
    <div className="fd-empty-state">
      <span className="fd-empty-icon" aria-hidden="true"><AppIcon name={icon} size={22} /></span>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
