import type { InputHTMLAttributes } from 'react';

import { cn } from '../../lib/utils';

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  error?: string;
  label: string;
};

export function Input({ className, error, id, label, ...props }: InputProps) {
  const inputId = id ?? props.name;
  const errorId = inputId ? `${inputId}-error` : undefined;

  return (
    <label className="ms-field">
      <span className="ms-field__label">{label}</span>
      <input
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error ? true : undefined}
        className={cn('ms-input', className)}
        id={inputId}
        {...props}
      />
      {error ? (
        <span className="ms-field__error" id={errorId}>
          {error}
        </span>
      ) : null}
    </label>
  );
}
