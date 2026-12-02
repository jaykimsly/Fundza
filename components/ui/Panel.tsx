import type { ReactNode } from 'react';
import Card from './Card';

type PanelProps = { eyebrow?: string; title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; id?: string };

/** A card with a standard header row (eyebrow, title, optional action). */
export default function Panel({ eyebrow, title, action, children, className = '', id }: PanelProps) {
  return (
    <Card padded className={className} id={id}>
      {(eyebrow || title || action) && (
        <div className="fd-panel-head">
          <div>
            {eyebrow && <p className="fd-section-label">{eyebrow}</p>}
            {title && <h2>{title}</h2>}
          </div>
          {action}
        </div>
      )}
      {children}
    </Card>
  );
}
