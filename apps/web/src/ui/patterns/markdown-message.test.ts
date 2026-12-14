import assert from 'node:assert/strict';

import { normalizeMarkdownForChat } from './markdown-message';

const malformedContent =
  '发布前请核对数据源。**推荐选题**《WorldMonitor》核心判断：>它把新闻和实时信号组织成工作台。**60秒口播稿**```text第一段口播。第二段口播。```**画面顺序**1.0-3秒：地图出现2.3-12秒：展示仓库3.12-25秒：事件筛选。**X帖子建议做成Thread**```text第一条帖子。``````text第二条帖子。```**封面文案**-`世界正在发生什么？`-`一个开源项目`';

const normalized = normalizeMarkdownForChat(malformedContent);

assert.match(normalized, /数据源。\n\n\*\*推荐选题\*\*\n\n《WorldMonitor》/);
assert.match(normalized, /核心判断：\n\n> 它把新闻和实时信号组织成工作台。/);
assert.match(normalized, /\*\*60秒口播稿\*\*\n\n第一段口播。第二段口播。/);
assert.match(normalized, /\*\*画面顺序\*\*\n\n1\. 0-3秒：地图出现\n2\. 3-12秒：展示仓库\n3\. 12-25秒：事件筛选。/);
assert.match(normalized, /\*\*X帖子建议做成Thread\*\*\n\n第一条帖子。\n\n第二条帖子。/);
assert.match(normalized, /\*\*封面文案\*\*\n\n- `世界正在发生什么？`\n- `一个开源项目`/);
assert.equal(normalized.includes('```text'), false);

assert.equal(
  normalizeMarkdownForChat('保留真正的代码：\n\n```ts\nconst answer = 42;\n```'),
  '保留真正的代码：\n\n```ts\nconst answer = 42;\n```'
);

console.log('markdown message tests passed');
