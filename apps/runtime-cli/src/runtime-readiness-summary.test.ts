import assert from 'node:assert/strict';

import { formatRuntimeReadinessSummary } from './runtime-readiness-summary.js';

const summary = formatRuntimeReadinessSummary({
  status: 'blocked',
  summary: {
    lastTerminalTaskId: 'task_1',
    lastTerminalTaskStatus: 'failed'
  },
  runtimeHealthEvidence: {
    status: 'stale'
  },
  recoveryEvidence: {
    primaryAction: 'Set api_key=secret-value and retry with mrt_should_not_print.'
  },
  supportSummary: {
    overallStatus: 'blocked',
    runbookProgress: '3/5'
  },
  providerCoverage: [
    {
      providerId: 'doubao_voice',
      configured: true,
      credentialAvailable: false
    },
    {
      providerId: 'hyperframes',
      configured: true,
      credentialAvailable: true
    }
  ]
});

assert.equal(summary.includes('Local runtime readiness: blocked'), true);
assert.equal(summary.includes('Runtime health: stale'), true);
assert.equal(summary.includes('Support summary: blocked (3/5)'), true);
assert.equal(summary.includes('Provider coverage: doubao_voice=blocked, hyperframes=ready'), true);
assert.equal(summary.includes('Last terminal task: task_1 failed'), true);
assert.equal(summary.includes('api_key=secret-value'), false);
assert.equal(summary.includes('mrt_should_not_print'), false);
assert.equal(summary.includes('api_key=[redacted]'), true);
assert.equal(summary.includes('mrt_[redacted]'), true);

console.log('runtime readiness summary tests passed');
