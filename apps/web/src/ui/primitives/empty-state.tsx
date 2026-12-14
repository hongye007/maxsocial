import type { ReactNode } from 'react';

type EmptyStateProps = {
  actions?: ReactNode;
  children?: ReactNode;
  description: string;
  title: string;
  titleId?: string;
};

export function EmptyState({ actions, children, description, title, titleId }: EmptyStateProps) {
  return (
    <section className="ms-empty" aria-label={title}>
      <h2 id={titleId}>{title}</h2>
      <p>{description}</p>
      {actions ? <div className="ms-empty__actions">{actions}</div> : null}
      {children}
    </section>
  );
}
