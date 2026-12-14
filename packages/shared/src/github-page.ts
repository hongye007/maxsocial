export function publicGitHubPage(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://github.com' || url.username || url.password || url.search) return;
    const match = /^\/([a-z\d][a-z\d-]{0,38})\/([a-z\d_.-]{1,100})(\/(?:releases|commits))?\/?$/iu.exec(url.pathname);
    if (!match || (url.hash && (url.hash !== '#readme' || match[3]))) return;
    return `https://github.com/${match[1]}/${match[2]}${match[3] ?? ''}${url.hash}`;
  } catch {
    return undefined;
  }
}

export function publicGitHubRepository(value: string): string | undefined {
  const page = publicGitHubPage(value.trim());
  return page && /^https:\/\/github\.com\/[^/]+\/[^/#]+$/.test(page) ? page : undefined;
}

export function requiresGitHubRoundupSources(brief: { topic?: string; objective?: string; coreArgument?: string; format?: string }) {
  const text = [brief.topic, brief.objective, brief.coreArgument].join(' ');
  return brief.format === 'video' && /github/i.test(text) && /热榜|榜单|盘点|精选|排行|trending|roundup|ranking|top\s*5/i.test(text);
}

export function isDefaultGithubTrendingRequest(request: string) {
  // Auto-route the standard roundup. Explicit repository lists and custom ranking scopes stay editable.
  return /^(?:请)?(?:帮我)?(?:先分析|做|制作|生成|创作)(?:一条|一期|一个)?\s*(?:今日|今天的|本期)?\s*github\s*(?:开源)?(?:热榜|趋势榜|trending)\s*(?:短)?视频[。！!\s]*$/iu.test(request.trim())
    || /^(?:make|create|plan)\s+(?:a\s+)?github trending\s+(?:roundup\s+)?video[.!\s]*$/iu.test(request.trim());
}
