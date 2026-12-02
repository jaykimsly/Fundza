import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

type Base = { label: string; hint?: ReactNode; required?: boolean; id: string };

export function TextField({ label, hint, required, id, ...props }: Base & Omit<InputHTMLAttributes<HTMLInputElement>, 'id'>) {
  return (
    <div className="fd-field">
      <label htmlFor={id}>{label}{required ? ' *' : ''}</label>
      <input id={id} {...props} />
      {hint && <p className="fd-field-hint">{hint}</p>}
    </div>
  );
}

export function SelectField({ label, hint, required, id, children, ...props }: Base & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & { children: ReactNode }) {
  return (
    <div className="fd-field">
      <label htmlFor={id}>{label}{required ? ' *' : ''}</label>
      <select id={id} {...props}>{children}</select>
      {hint && <p className="fd-field-hint">{hint}</p>}
    </div>
  );
}

/** Inline error for a form or step. Announced to screen readers. */
export function FormError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="fd-form-error">{children}</p>;
}
