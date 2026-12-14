import assert from 'node:assert/strict';
import { allowsMixedSourceProduction, readMixedSourceRoute } from './mixed-source-routing.js';
import {canonicalDigest} from './creator-contract.js';
import { isDefaultGithubTrendingRequest, isRuntimeSkillSampleRequest, readRuntimeSkillMention } from '@maxsocial/shared';
import { creatorIntakeSchema, readRemotionProjectSelection, readRemotionRanking, readRemotionTemplate, remotionEditorialPolicy,
  remotionEditorialReview, remotionProjectSelection } from '@maxsocial/shared';
assert.equal(canonicalDigest({b:2,a:[{z:3,x:1}]}),canonicalDigest({a:[{x:1,z:3}],b:2}));
assert.notEqual(canonicalDigest([1,2]),canonicalDigest([2,1]));
assert.throws(()=>canonicalDigest({a:undefined}));
assert.throws(()=>canonicalDigest({a:Infinity}));
const comic = readRemotionTemplate('comic-product-comparison', '0.3.0');
assert(comic);
const comicPin = remotionProjectSelection(comic);
assert.equal(readRemotionProjectSelection(comicPin)?.archiveSha256, comic.archiveSha256);
assert.equal(readRemotionProjectSelection({ ...comicPin, templateDigest: '0'.repeat(64) }), undefined);
assert.equal(readRemotionTemplate(comic.id, '0.2.0'), undefined);
const review = { policy: remotionEditorialPolicy, reviewer: 'codex_cli', candidateSha256: '0'.repeat(64),
  summary: '成片验收', findings: [{ category: 'motion_gap', severity: 'revise', start: 8, end: 12,
    observation: '只看到待审批。', remedy: '展示确认后的下游执行。', subtitle: '确认后继续执行。' }] };
assert(remotionEditorialReview.safeParse({ ...review, verdict: 'revision_required' }).success);
assert(!remotionEditorialReview.safeParse({ ...review, verdict: 'passed' }).success);
assert(!remotionEditorialReview.safeParse({ ...review, verdict: 'revision_required', findings: [] }).success);
assert(remotionEditorialReview.safeParse({ ...review, verdict: 'passed', findings: [] }).success);
const comicIntake = { sources: [], remotionTemplate: { id: comic.id, version: comic.version }, briefDraft: { topic: '模板验收', platforms: ['youtube'] } };
assert(creatorIntakeSchema.safeParse(comicIntake).success);
assert(!creatorIntakeSchema.safeParse({ ...comicIntake, managedTemplateVersionId: 'removed-option' }).success);
const rankingSources = ['https://github.com/example/one', 'https://github.com/example/two'];
const rankingSnapshots = rankingSources.map((url, i) => ({ url, title: url.split('/').at(-1)!, githubRank: 3 - i }));
assert.deepEqual(readRemotionRanking(rankingSnapshots, rankingSources)?.map(entry => entry.rank), [2, 3]);
assert.equal(readRemotionRanking(rankingSnapshots, rankingSources.slice(0, 1)), undefined);
assert.equal(readRemotionRanking(rankingSnapshots.map(item => ({ ...item, githubRank: 1 })), rankingSources), undefined);
assert(isDefaultGithubTrendingRequest('做一期 GitHub 开源热榜视频'));
assert(!isDefaultGithubTrendingRequest('介绍一个 GitHub 上的热门工具'));
assert(!isDefaultGithubTrendingRequest('做一期 GitHub 开源热榜视频，只看 Rust'));
const skillQuestion = readRuntimeSkillMention('@Lemo-Opuscar 你能做什么？');
assert.equal(skillQuestion?.id, 'lemo-opuscar');
for (const prompt of [skillQuestion!.prompt, '', '支持哪些风格？', '能做白板风样片吗？', '如何制作一段动画？',
  '制作一个样片需要准备什么？', '做什么动画比较好？', '帮我做一份视频脚本', 'What kinds of videos can you make?']) {
  assert.equal(isRuntimeSkillSampleRequest(prompt), false, prompt);
}
for (const prompt of ['做一段六秒的白板手绘样片，演示想法如何变成视频。', '用水彩风做一段样片', '能帮我做一段白板动画吗？',
  '把这些素材剪成一条短片', 'Make a six-second hand-drawn whiteboard sample.']) {
  assert.equal(isRuntimeSkillSampleRequest(prompt), true, prompt);
}
console.log('PASS creator contract canonical digests');

assert.equal(allowsMixedSourceProduction('先分析\nhttps://example.test/成片待审'), false);
assert.equal(allowsMixedSourceProduction('做到成片待审，不发布'), true);
assert.equal(allowsMixedSourceProduction('不要发布，做到成片待审'), true);
assert.equal(allowsMixedSourceProduction('先分析，暂不做到成片待审'), false);
assert.equal(allowsMixedSourceProduction('分析是否能做到成片待审'), false);
const proposal = { intent: 'produce_to_review', skillId: 'video-direction',
  templateId: 'mixed-source-showcase', audience: '开发者', angle: '展示工具用途', reason: '兼容来源',
  steps: ['核验五个来源', '输出待审视频'] };
assert.deepEqual(readMixedSourceRoute(JSON.stringify(proposal)), proposal);
assert.equal(readMixedSourceRoute(JSON.stringify({ ...proposal, templateId: 'unknown-template' })), null);
assert.equal(readMixedSourceRoute(JSON.stringify({ ...proposal, templateId: 'mixed-source-briefing' }))?.templateId, 'mixed-source-briefing');
assert.equal(readMixedSourceRoute(JSON.stringify({ ...proposal, intent: 'publish' })), null);

assert.equal(readMixedSourceRoute(JSON.stringify({ ...proposal, steps: Array(6).fill('制作步骤') }))?.steps.length, 6);
