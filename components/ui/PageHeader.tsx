import type { ReactNode } from 'react';

type PageHeaderProps = { eyebrow?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode };

/** Top of every screen: one h1, short description, optional actions. */
export default function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <header className="fd-page-head">
      <div>
        {eyebrow && <p className="fd-section-label">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="fd-page-actions">{actions}</div>}
    </header>
  );
}
