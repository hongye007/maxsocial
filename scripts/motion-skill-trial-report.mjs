// Aggregates a P3 trial run into the comparison report required by docs/02-domain/maxsocial-motion-skill.md §9.
// Usage: node scripts/motion-skill-trial-report.mjs <results-dir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import console from 'node:console';

const directory = process.argv[2];
if (!directory) { console.error('usage: node scripts/motion-skill-trial-report.mjs <results-dir>'); process.exit(1); }
const results = JSON.parse(readFileSync(join(directory, 'results.json'), 'utf8'));
const by = route => results.filter(item => item.route === route);
const pct = (part, total) => total ? `${Math.round(part / total * 100)}%` : '—';
const avg = values => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10 : 0;

const thresholds = [
  ['首次渲染成功率（无需修复）', 'firstPass', 60],
  ['渲染成功率', 'rendered', 95],
  ['独立验收通过率', 'reviewPass', 80],
  ['平均验收轮次', 'rounds', 2, 'max'],
  ['平均制作耗时 / 模板路线', 'timeRatio', 4, 'max']
];

function metrics(route) {
  const items = by(route).filter(item => item.status !== 'error' || item.renderStatus);
  const attempted = items.length;
  const rendered = items.filter(item => item.status === 'rendered').length;
  const firstPass = items.filter(item => item.status === 'rendered' && !item.repairHistory).length;
  const reviewPass = items.filter(item => item.quality === 'passed').length;
  return { attempted, rendered, firstPass, reviewPass,
    rounds: avg(items.filter(item => item.status === 'rendered').map(item => item.repairHistory + 1)),
    seconds: avg(items.filter(item => item.elapsedSeconds).map(item => item.elapsedSeconds)),
    findings: avg(items.map(item => item.reviseFindings ?? 0)) };
}
const template = metrics('template');
const skill = metrics('skill');

function verdict(key, value) {
  const row = thresholds.find(item => item[1] === key);
  if (!row || !skill.attempted) return '—';
  return row[3] === 'max' ? (value <= row[2] ? `达标（≤ ${row[2]}）` : `未达标（> ${row[2]}）`)
    : (value >= row[2] ? `达标（≥ ${row[2]}%）` : `未达标（< ${row[2]}%）`);
}

const thresholdLabel = key => {
  const row = thresholds.find(item => item[1] === key);
  return row ? (row[3] === 'max' ? `≤ ${row[2]}` : `≥ ${row[2]}%`) : '';
};
const rows = [
  ['尝试次数', template.attempted, skill.attempted, ''],
  ['渲染成功', `${template.rendered}（${pct(template.rendered, template.attempted)}）`, `${skill.rendered}（${pct(skill.rendered, skill.attempted)}）`, thresholdLabel('rendered')],
  ['首次渲染成功（无需修复）', `${template.firstPass}（${pct(template.firstPass, template.attempted)}）`, `${skill.firstPass}（${pct(skill.firstPass, skill.attempted)}）`, thresholdLabel('firstPass')],
  ['独立验收通过', `${template.reviewPass}（${pct(template.reviewPass, template.attempted)}）`, `${skill.reviewPass}（${pct(skill.reviewPass, skill.attempted)}）`, thresholdLabel('reviewPass')],
  ['平均验收轮次', template.rounds, skill.rounds, thresholdLabel('rounds')],
  ['平均验收意见数', template.findings, skill.findings, ''],
  ['平均耗时（秒，含写稿与渲染）', template.seconds, skill.seconds, ''],
  ['耗时比（Skill / 模板）', template.seconds ? Math.round(skill.seconds / template.seconds * 10) / 10 : '—', '', thresholdLabel('timeRatio')]
];

const samples = [...new Set(results.map(item => item.sample))].map(id => {
  const items = results.filter(item => item.sample === id);
  const pick = route => items.find(item => item.route === route);
  const cell = item => item ? `${item.status}${item.routeChosen ? ' · ' + item.routeChosen : ''}${item.quality ? ' · ' + item.quality : ''}${item.renderFailure ? ' · ' + String(item.renderFailure).slice(0, 60) : ''}` : '—';
  return `| ${items[0]?.label ?? id} | ${cell(pick('template'))} | ${cell(pick('skill'))} |`;
}).join('\n');

const report = `# 内置制作 Skill 试跑报告

数据目录：\`${directory}\`。生成时间：${new Date().toISOString()}。指标定义见 \`docs/02-domain/maxsocial-motion-skill.md\` 第 9 节。

## 汇总

| 指标 | 标准模板 | 内置 Skill（受限模式） | 门槛 |
| --- | --- | --- | --- |
${rows.map(([name, a, b, c]) => `| ${name} | ${a} | ${b} | ${c ?? ""} |`).join('\n')}

## 门槛判断

| 指标 | 结果 | 判断 |
| --- | --- | --- |
${thresholds.map(([name, key, value, kind]) => {
  const actual = key === 'rounds' ? skill.rounds : key === 'timeRatio' ? (template.seconds ? skill.seconds / template.seconds : 0)
    : key === 'reviewPass' ? skill.reviewPass / (skill.attempted || 1) * 100 : key === 'firstPass' ? skill.firstPass / (skill.attempted || 1) * 100
    : skill.rendered / (skill.attempted || 1) * 100;
  return `| ${name} | ${Math.round(actual * 10) / 10} | ${verdict(key, actual)} |`;
}).join('\n')}

## 逐样本

| 样本 | 标准模板 | 内置 Skill |
| --- | --- | --- |
${samples}

## 人工盲评

待人工填写：把同一份 brief 的两版成片打乱顺序交给评审，记录"更贴合内容"的一版。

## 结论

- 未达门槛的指标对应的失败样本应整理进 \`skills/maxsocial-motion/guides/failures.md\`，迭代后再跑一轮。
- 本报告的数值只覆盖本次样本；样本量增加后需重新计算。
`;
mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, 'report.md'), report);
console.log(report);
