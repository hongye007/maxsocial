import assert from 'node:assert/strict';
import { inferNarrationDensity, reviewVideoDraft, videoDirectionSkill } from '@maxsocial/shared';
import { loadVideoDirectionSkill, narrationPatternReference } from './video-direction.js';

const text = await loadVideoDirectionSkill({ id: videoDirectionSkill.id, version: videoDirectionSkill.version, sha256: videoDirectionSkill.sha256 });
assert.match(text, /^---\nname: video-direction/);
assert.match(text, /先定体裁/);
assert.equal(await loadVideoDirectionSkill(), text);
await assert.rejects(loadVideoDirectionSkill({ id: videoDirectionSkill.id, version: '0.0.1', sha256: videoDirectionSkill.sha256 }), /not supported/);

const zh = narrationPatternReference(true) as Record<string, Array<{ id: string; title: string; method: string }>>;
const en = narrationPatternReference(false) as Record<string, Array<{ id: string; title: string }>>;
assert.ok(zh.hooks?.some(item => item.id === 'result-first' && item.title === '先看结果'));
assert.ok(en.hooks?.some(item => item.id === 'result-first' && item.title === 'Result first'));
assert.equal(inferNarrationDensity('做一条30秒高能产品宣传片', 'promo'), 'sparse');
assert.equal(inferNarrationDensity('做一条无口播纯音乐产品展示', 'promo'), 'none');
assert.equal(inferNarrationDensity('做一期本周 GitHub 热榜盘点', 'roundup'), 'full');
const sparseCheck = reviewVideoDraft({
  direction: { genre: 'promo', audience: '开发者', promise: '一行命令管住多 Agent', targetSeconds: 30, basis: '少口播留白', narrationDensity: 'sparse', narrationTone: 'minimal' },
  narration: ['十个终端切到怀疑人生？', '一个桌面，全自动汇报。', '一行命令立即上手。'],
  visual: ['痛点卡片堆叠', '原生桌面并行演示', '命令行入口'],
  beats: [
    { role: 'hook', narration: '十个终端切到怀疑人生？', visual: '痛点卡片堆叠' },
    { role: 'proof', narration: '一个桌面，全自动汇报。', visual: '原生桌面并行演示' },
    { role: 'cta', narration: '一行命令立即上手。', visual: '命令行入口' },
  ],
});
assert.equal(sparseCheck.issues.filter(i => i.severity === 'error').length, 0);
const closingCheck = reviewVideoDraft({
  direction: { genre: 'roundup', audience: '开发者', promise: '管住 AI', targetSeconds: 45, basis: '4.2字/秒', narrationDensity: 'full', narrationTone: 'conversational' },
  narration: ['第五名工具A。', '第四名工具B。', '第三名工具C。', '以上就是今天分享，记得点赞关注下期见。'],
  visual: ['a', 'b', 'c', 'd'],
  beats: [
    { role: 'item', narration: '第五名工具A。', visual: 'a' },
    { role: 'item', narration: '第四名工具B。', visual: 'b' },
    { role: 'item', narration: '第三名工具C。', visual: 'c' },
    { role: 'cta', narration: '以上就是今天分享，记得点赞关注下期见。', visual: 'd' },
  ],
});
assert.ok(closingCheck.issues.some(i => i.code === 'closing_filler' && i.severity === 'warning'));
assert.ok(closingCheck.issues.some(i => i.code === 'robotic_parallelism'));
console.log('video direction runtime tests passed');
