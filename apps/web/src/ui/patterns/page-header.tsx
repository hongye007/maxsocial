import type { ReactNode } from 'react';

export type PageHeaderProps = {
  actions?: ReactNode;
  description?: string;
  eyebrow?: string;
  status?: ReactNode;
  title: string;
};

export function PageHeader({ actions, description, eyebrow, status, title }: PageHeaderProps) {
  return (
    <header className="ms-page-header">
      <div className="ms-page-header__content">
        {eyebrow ? <p className="ms-page-header__eyebrow">{eyebrow}</p> : null}
        <div className="ms-page-header__title-row">
          <h1>{title}</h1>
          {status ? <div className="ms-page-header__status">{status}</div> : null}
        </div>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="ms-page-header__actions">{actions}</div> : null}
    </header>
  );
}
