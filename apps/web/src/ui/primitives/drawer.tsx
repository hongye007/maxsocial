'use client';

import { X } from 'lucide-react';
import { useEffect, useId, type ReactNode } from 'react';

import { cn } from '../../lib/utils';

export type DrawerProps = {
  children: ReactNode;
  className?: string;
  description?: string;
  isOpen: boolean;
  onClose: () => void;
  title: string;
};

export function Drawer({ children, className, description, isOpen, onClose, title }: DrawerProps) {
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div className="ms-drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={titleId}
        aria-modal="true"
        className={cn('ms-drawer', className)}
        role="dialog"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="ms-drawer__header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          <button className="ms-drawer__close" type="button" aria-label="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="ms-drawer__body">{children}</div>
      </section>
    </div>
  );
}
