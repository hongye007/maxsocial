import type { SelectHTMLAttributes } from 'react';

import { cn } from '../../lib/utils';

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  error?: string;
  label: string;
};

export function Select({ className, error, id, label, ...props }: SelectProps) {
  const selectId = id ?? props.name;
  const errorId = selectId ? `${selectId}-error` : undefined;

  return (
    <label className="ms-field">
      <span className="ms-field__label">{label}</span>
      <select
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error ? true : undefined}
        className={cn('ms-input', className)}
        id={selectId}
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
