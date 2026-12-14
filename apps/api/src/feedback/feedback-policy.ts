export const feedbackPolicyVersion = 'publish-feedback/1.0.0';
export function recommendFeedback(input: { impressions: number; engagements: number; measuredJobs: number; requiredJobs: number }) {
  if (input.requiredJobs === 0 || input.measuredJobs < input.requiredJobs || input.impressions === 0) return { action: 'hold' as const, reason: 'insufficient_metric_coverage', engagementRate: input.impressions > 0 ? Number((input.engagements / input.impressions).toFixed(4)) : 0 };
  const rate = input.engagements / input.impressions;
  return { action: rate >= 0.08 ? 'amplify' as const : rate >= 0.03 ? 'stabilize' as const : 'test' as const,
    reason: rate >= 0.08 ? 'strong_directional_signal' : rate >= 0.03 ? 'repeat_with_control' : 'test_one_variable', engagementRate: Number(rate.toFixed(4)) };
}
