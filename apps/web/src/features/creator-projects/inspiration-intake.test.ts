import assert from 'node:assert/strict';
import { buildInspirationBrief, buildInspirationProjectName } from './inspiration-intake';

const brief = buildInspirationBrief([
  { title: '内容工作流', content: '核心观点。 https://example.com/source', tags: ['workflow', 'research:hidden'], platform: 'x' },
  { title: '发布闭环', content: '补充案例', tags: ['publishing', 'workflow'], platform: 'youtube' }
], 'zh-CN');

assert.equal(brief.topic, '内容工作流等 2 条素材');
assert.equal(brief.coreArgument, '核心观点。');
assert.equal(brief.angle, '从 workflow、publishing 的关联切入。');
assert.equal(brief.creationPreset, undefined);
assert.equal(brief.openQuestions.length, 3);
assert.equal(brief.openQuestions[2], '是否优先适配素材来源平台（x、youtube）？');
assert.equal(brief.constraints.some(item => item.includes('来源链接')), true);
const chineseName = buildInspirationProjectName([
  { title: 'Demo: why content workflows need an operating loop', content: '', tags: ['workflow', 'publishing'], platform: 'x' }
], 'zh-CN');
assert.match(chineseName, /[\u3400-\u9fff]/);
assert.equal(Array.from(chineseName).length <= 8, true);
assert.equal(buildInspirationProjectName([
  { title: 'One two three four five six seven eight nine ten', content: '', tags: [], platform: null }
], 'en-US'), 'One two three four five six seven eight');
assert.equal(buildInspirationProjectName([
  { title: '这是一个非常长的中文项目名称', content: '', tags: [], platform: null }
], 'zh-CN'), '这是一个非常长的');

const fallback = buildInspirationBrief([{ title: '', content: 'https://example.com', tags: [], platform: null }], 'en-US');
assert.equal(fallback.topic, 'Untitled inspiration project');
assert.equal(fallback.language, 'en-US');
assert.equal(fallback.coreArgument, '');

console.log('PASS inspiration intake Brief');
