import type { HTMLAttributes, ReactNode } from 'react';

type CardProps = HTMLAttributes<HTMLElement> & { children: ReactNode; interactive?: boolean; padded?: boolean };

/** Base surface for every block of content. */
export default function Card({ children, className = '', interactive = false, padded = false, ...props }: CardProps) {
  const classes = ['fd-card', interactive ? 'fd-card-interactive' : '', padded ? 'fd-panel-pad' : '', className].filter(Boolean).join(' ');
  return <section className={classes} {...props}>{children}</section>;
}
