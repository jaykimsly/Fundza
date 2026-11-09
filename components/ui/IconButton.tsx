import Link from 'next/link';
import type { ButtonHTMLAttributes } from 'react';
import AppIcon, { type IconName } from '@/components/AppIcon';

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { icon: IconName; label: string; href?: string };

/** Square icon-only button. `label` is required for screen readers. */
export default function IconButton({ icon, label, href, className = '', type = 'button', ...props }: IconButtonProps) {
  const classes = `fd-icon-button ${className}`.trim();
  if (href) return <Link href={href} className={classes} aria-label={label} title={label}><AppIcon name={icon} size={18} /></Link>;
  return <button type={type} className={classes} aria-label={label} title={label} {...props}><AppIcon name={icon} size={18} /></button>;
}
