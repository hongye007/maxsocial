import assert from 'node:assert/strict';

import { parseGithubTrendingHtml, parseTl1Bootstrap, parseTl1Items } from './github-trending.parsers.js';

const githubItems = parseGithubTrendingHtml(`
  <article class="Box-row">
    <h2><a href="/openai/example">openai / example</a></h2>
    <p>An AI agent toolkit &amp; runtime.</p>
    <div class="f6">
      <span itemprop="programmingLanguage">TypeScript</span>
      <a href="/openai/example/stargazers">12,345</a>
      <a href="/openai/example/forks">678</a>
      <span>1,234 stars today</span>
    </div>
  </article>
`);

assert.equal(githubItems.length, 1);
assert.deepEqual(githubItems[0], {
  rank: 1,
  owner: 'openai',
  name: 'example',
  url: 'https://github.com/openai/example',
  description: 'An AI agent toolkit & runtime.',
  language: 'TypeScript',
  totalStars: 12345,
  forks: 678,
  starsPeriod: 1234,
  date: null,
  mainFunction: null,
  techFeatures: null,
  useCases: null,
  isAi: true,
  importedAt: null,
  sources: ['github']
});

const bootstrap = parseTl1Bootstrap(`
  <html><body><script>window.__BOOTSTRAP__={"stats":{"total":99,"dates":2,"latestDate":"2026-09-27","aiCount":40,"languages":[]},"dates":[{"date":"2026-09-27","count":20,"aiCount":8}]};</script></body></html>
`);
assert.equal(bootstrap.stats.latestDate, '2026-09-27');
assert.equal(bootstrap.dates[0]?.aiCount, 8);

const tl1Items = parseTl1Items({
  items: [
    {
      date: '2026-09-27',
      owner: 'openai',
      name: 'example',
      url: 'https://github.com/openai/example',
      description: 'Example',
      starsPeriod: 1234,
      language: 'typescript',
      mainFunction: '中文功能摘要',
      isAi: 'yes'
    }
  ]
});
assert.equal(tl1Items[0]?.mainFunction, '中文功能摘要');
assert.equal(tl1Items[0]?.isAi, true);

console.log('GitHub Trending parsers passed.');
