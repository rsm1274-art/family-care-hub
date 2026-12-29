import React from 'react';

export const inputClass =
  'w-full bg-surface-hover border border-borderColor rounded-lg p-3 text-mainText placeholder:text-mutedText focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent';

/** Wraps the control in its label, so the two are associated without ids. */
export const Field: React.FC<{ label: string; className?: string; children: React.ReactNode }> = ({
  label,
  className = '',
  children,
}) => (
  <label className={`block ${className}`}>
    <span className="block text-sm text-mutedText mb-1">{label}</span>
    {children}
  </label>
);

export const TextField: React.FC<
  { label: string; className?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'className'>
> = ({ label, className, ...input }) => (
  <Field label={label} className={className}>
    <input type="text" autoComplete="off" {...input} className={inputClass} />
  </Field>
);
