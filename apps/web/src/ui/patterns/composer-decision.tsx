'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type DecisionContext = {
  currentKey: string | null;
  host: HTMLElement | null;
  execute: (key: string, action: () => Promise<unknown>) => Promise<void>;
};
const Context = createContext<DecisionContext | null>(null);

export function ComposerDecisionProvider({ value, children }: { value: DecisionContext; children: ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Keep state with the message; put only its current decision controls in the dock. */
export function ComposerDecisionActions({ decisionKey, children }: { decisionKey: string; children: ReactNode }) {
  const context = useContext(Context);
  if (!context) return <>{children}</>;
  if (!context.host || context.currentKey !== decisionKey) return null;
  return createPortal(<div className="ms-composer-decision__actions">{children}</div>, context.host);
}

export function useComposerDecision() {
  const context = useContext(Context);
  return { execute: context?.execute ?? (async (_key: string, action: () => Promise<unknown>) => { await action(); }) };
}
