export function formatRuntimeReadinessSummary(readiness: Record<string, unknown>): string {
  const summary = readRecord(readiness.summary);
  const runtimeHealth = readRecord(readiness.runtimeHealthEvidence);
  const recovery = readRecord(readiness.recoveryEvidence);
  const supportSummary = readRecord(readiness.supportSummary);
  const providers = Array.isArray(readiness.providerCoverage)
    ? readiness.providerCoverage
        .map((provider) => readRecord(provider))
        .filter((provider): provider is Record<string, unknown> => Boolean(provider))
    : [];
  const providerSummary = providers.length
    ? providers
        .map((provider) => {
          const providerId = sanitizeSummaryText(readString(provider.providerId) ?? 'unknown');
          const configured = provider.configured === true;
          const credentialAvailable = provider.credentialAvailable !== false;
          return `${providerId}=${configured && credentialAvailable ? 'ready' : 'blocked'}`;
        })
        .join(', ')
    : 'none';
  const lastTerminalTaskId = readString(summary?.lastTerminalTaskId);
  const lastTerminalTaskStatus = readString(summary?.lastTerminalTaskStatus);
  const lastTerminalTask = lastTerminalTaskId
    ? `${sanitizeSummaryText(lastTerminalTaskId)} ${sanitizeSummaryText(lastTerminalTaskStatus ?? 'unknown')}`
    : 'none';
  const nextAction = sanitizeSummaryText(
    readString(recovery?.primaryAction) ?? 'Review local runtime readiness.'
  );

  return [
    `Local runtime readiness: ${sanitizeSummaryText(readString(readiness.status) ?? 'unknown')}`,
    `Runtime health: ${sanitizeSummaryText(readString(runtimeHealth?.status) ?? 'unknown')}`,
    `Support summary: ${sanitizeSummaryText(readString(supportSummary?.overallStatus) ?? 'unknown')} (${sanitizeSummaryText(
      readString(supportSummary?.runbookProgress) ?? '0/0'
    )})`,
    `Provider coverage: ${providerSummary}`,
    `Last terminal task: ${lastTerminalTask}`,
    `Next action: ${nextAction}`
  ].join('\n');
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function sanitizeSummaryText(value: string): string {
  return value
    .replace(/mrt_[A-Za-z0-9_-]+/g, 'mrt_[redacted]')
    .replace(/\b(api[_-]?key|token|secret|password)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]');
}
