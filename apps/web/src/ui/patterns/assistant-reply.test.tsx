import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { AssistantReply, replyExcerpt, replySections } from './assistant-reply';

const structured = '## 结论\n\n资料已核验。\n\n## 建议\n\n保留真实操作。\n\n## 下一步\n\n等待口播确认。';
const rendered = renderToStaticMarkup(<AssistantReply content={structured} fullTextLabel="完整回复" />);
assert.ok(rendered.includes('资料已核验。'));
assert.ok(rendered.includes('保留真实操作。'), 'Recommendation must no longer be hidden');
assert.ok(rendered.includes('等待口播确认。'));
assert.ok(!rendered.includes('<details'), 'Core sections must be visible without disclosures');

const prose = '这是已查到的结论。下一步需要用户确认。' + '这是很长的补充说明。'.repeat(45);
assert.equal(replyExcerpt(prose), '这是已查到的结论。下一步需要用户确认。');
const longReply = renderToStaticMarkup(<AssistantReply content={prose} fullTextLabel="完整回复" />);
assert.ok(longReply.indexOf('这是已查到的结论。') < longReply.indexOf('<details'));
assert.ok(longReply.includes(prose), 'Original evidence must remain available');
const canonicalSummary = renderToStaticMarkup(<AssistantReply content={prose} summary="- 需补充官方来源。" fullTextLabel="完整回复" />);
assert.ok(canonicalSummary.indexOf('需补充官方来源。') < canonicalSummary.indexOf('<details'));
assert.ok(canonicalSummary.indexOf(prose) > canonicalSummary.indexOf('<details'), 'History should use its structured core points without repeating the long response');

const table = '| 方案 | 输出 |\n| --- | --- |\n| 单图 | 1 张 |\n| 轮播 | 4 张 |';
assert.equal(replyExcerpt(table), table);
assert.ok(renderToStaticMarkup(<AssistantReply content={table} fullTextLabel="Full reply" />).includes('<table>'));
const code = '```md\n## 结论\nkeep code\n```';
assert.deepEqual(replySections(code), [{ label: '', content: code }]);
const unknown = '## 结论\nA\n## 具体事实\nB';
assert.deepEqual(replySections(unknown), [{ label: '', content: unknown }], 'Unknown sections must not be dropped');
const link = '[官方页面](https://example.com/a?q=x&x=1) ' + '完整内容。'.repeat(100);
assert.equal(replyExcerpt(link), link, 'Never truncate a link or rich structure');
assert.equal(replySections('## Summary\nComplete.\n## Next steps\nReview.').length, 2);
console.log('assistant reply tests passed');
