import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  children: ReactNode;
  variant?: ButtonVariant;
  /** Renders a link styled as a button. */
  href?: string;
  size?: 'md' | 'sm';
  block?: boolean;
};

/** The one button in Fundza. Use `href` for navigation, `onClick` for actions. */
export default function Button({ children, variant = 'primary', href, size = 'md', block = false, className = '', type = 'button', ...props }: ButtonProps) {
  const classes = ['fd-button', `fd-button-${variant}`, size === 'sm' ? 'fd-button-sm' : '', block ? 'fd-button-block' : '', className].filter(Boolean).join(' ');
  if (href) return <Link href={href} className={classes}>{children}</Link>;
  return <button type={type} className={classes} {...props}>{children}</button>;
}
