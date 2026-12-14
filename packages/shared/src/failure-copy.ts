// Turns a raw executor failure into a short, actionable message. Runtime errors come from different CLIs and
// providers in their own wording (for example Codex "You've hit your usage limit…"), so the UI should never print
// them verbatim as the main text: classify, explain, and keep the original in a details block.

export type FailureKind = 'usage_limit' | 'rate_limit' | 'auth' | 'model_unavailable' | 'timeout' | 'network' | 'other';

export type FailureCopy = {
  kind: FailureKind;
  titleZh: string;
  titleEn: string;
  detailZh: string;
  detailEn: string;
  /** ISO timestamp parsed from a provider "try again at …" hint, when present. */
  retryAt?: string;
  /** Link the provider suggests (for example a usage settings page). */
  url?: string;
};

const patterns: Array<[FailureKind, RegExp]> = [
  ['usage_limit', /usage limit|credits|quota|insufficient[_ ]quota|billing|额度|配额|用量上限/iu],
  ['rate_limit', /rate limit|too many requests|\b429\b|限流|请求过于频繁/iu],
  ['auth', /unauthori[sz]ed|invalid api key|authentication|not logged in|please (?:run )?log ?in|\b401\b|\b403\b|未授权|登录已失效|请先登录/iu],
  ['model_unavailable', /model(?:'s)?\s+(?:is\s+)?not\s+(?:supported|available|found)|unknown model|invalid model|not supported when using codex|不支持该模型/iu],
  ['timeout', /timed out|timeout|deadline exceeded|超时/iu],
  ['network', /fetch failed|econnrefused|enotfound|eai_again|network|socket hang up|temporarily unavailable|连接失败|无法连接/iu]
];

const urlPattern = /https?:\/\/[^\s)）]+/u;
const trailingPunctuation = /[。，；、,.!！?？:：;]+$/u;
const retryPattern = /try again (?:at|on)\s+([A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s*\d{4}(?:\s+\d{1,2}:\d{2}\s*(?:[AP]M)?)?)/iu;
const retryPatternSimple = /try again (?:at|on)\s+([^.;]+)/iu;

/** "Nov 23rd, 2026 12:45 AM" → ISO. Returns undefined when the date cannot be read. */
function parseRetryHint(hint: string | undefined) {
  if (!hint) return;
  const cleaned = hint.replace(/(\d)(?:st|nd|rd|th)\b/iu, '$1').replace(/\s+/gu, ' ').trim();
  const stamp = new Date(cleaned);
  return Number.isNaN(stamp.getTime()) ? undefined : stamp.toISOString();
}

export function explainFailure(reason: string | null | undefined): FailureCopy {
  const text = (reason ?? '').trim();
  if (!text) return { kind: 'other', titleZh: '制作未完成', titleEn: 'Production did not complete',
    detailZh: '没有拿到具体的失败原因。可以重试，或查看执行过程里的日志。',
    detailEn: 'No failure reason was returned. Retry, or check the execution log.' };
  if (/lease expired|lease_lost/i.test(text)) {
    return { kind: 'network', titleZh: '上传或连接租约超时', titleEn: 'Task lease expired',
      detailZh: '成片上传或长耗时执行期间与服务端的连接租约超时，本地产物已保留，点击「再次运行」可从断点继续。',
      detailEn: 'The task lease expired during execution or upload. Local outputs were preserved; click Run again to resume from checkpoint.' };
  }
  const kind = patterns.find(([, pattern]) => pattern.test(text))?.[0] ?? 'other';
  const url = urlPattern.exec(text)?.[0]?.replace(trailingPunctuation, '');
  const retryAt = parseRetryHint(retryPattern.exec(text)?.[1] ?? retryPatternSimple.exec(text)?.[1]);
  const base = { kind, ...(retryAt ? { retryAt } : {}), ...(url ? { url } : {}) };
  switch (kind) {
    case 'usage_limit':
      return { ...base, titleZh: 'AI 额度已用完', titleEn: 'AI usage limit reached',
        detailZh: retryAt ? '本月的执行额度已经用完，额度恢复后重试即可。' : '当前执行服务的额度已经用完，补充额度后重试即可。',
        detailEn: 'The executor has no usage left. Top up or wait for the limit to reset, then retry.' };
    case 'rate_limit':
      return { ...base, titleZh: '请求过于频繁', titleEn: 'Too many requests',
        detailZh: '执行服务暂时限流，稍等几分钟再重试。',
        detailEn: 'The executor is rate limiting. Wait a few minutes and retry.' };
    case 'auth':
      return { ...base, titleZh: '执行服务未授权', titleEn: 'Executor not authorized',
        detailZh: '本地执行 CLI 的登录已失效或未登录，重新登录后再试。',
        detailEn: 'The local CLI is not signed in or its session expired. Sign in again, then retry.' };
    case 'model_unavailable':
      return { ...base, titleZh: '所选模型当前不可用', titleEn: 'Selected model is not available',
        detailZh: '当前执行引擎或账号不支持所配置的模型。请到「设置 → 设备与执行服务」清空或更换模型后重试。',
        detailEn: 'The configured model is not supported by this executor or account. Clear or change the model in Settings, then retry.' };
    case 'timeout':
      return { ...base, titleZh: '执行超时', titleEn: 'Execution timed out',
        detailZh: '这次执行超过了时限。可以直接重试；反复超时的话，把任务拆小一些。',
        detailEn: 'This run exceeded its time limit. Retry; if it keeps timing out, split the task.' };
    case 'network':
      return { ...base, titleZh: '连不上执行服务', titleEn: 'Cannot reach the executor',
        detailZh: '本地 API 或执行服务暂时不可用。确认服务在线后重试。',
        detailEn: 'The local API or executor is unreachable. Make sure it is online, then retry.' };
    default:
      return { ...base, titleZh: '制作未完成', titleEn: 'Production did not complete',
        detailZh: '执行服务返回了错误，具体原因见下方原始信息。',
        detailEn: 'The executor returned an error; the original message is shown below.' };
  }
}
