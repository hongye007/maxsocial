import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBackgroundSearchQueries, extractBackgroundQuery } from './project-research.js';

test('extractBackgroundQuery strips system preamble and video meta-words', () => {
  const prompt = 'For questions about configured AI tools, answer directly.\n\nUser request:\n做一期关于詹姆斯·韦伯太空望远镜如何看到 130 亿年前宇宙黎明的科普短视频，25 秒左右，节奏克制。';
  const cleaned = extractBackgroundQuery(prompt);
  assert.equal(cleaned.includes('For questions about'), false);
  assert.equal(cleaned.includes('詹姆斯·韦伯太空望远镜'), true);
});

test('buildBackgroundSearchQueries prioritizes core entity phrases before interrogative pivots', () => {
  const jwst = buildBackgroundSearchQueries('做一期关于詹姆斯·韦伯太空望远镜如何看到 130 亿年前宇宙黎明的科普短视频，25 秒左右。');
  assert.equal(jwst[0], '詹姆斯·韦伯太空望远镜');

  const apple = buildBackgroundSearchQueries('用 25 秒讲清楚：为什么苹果芯片的统一内存这么快？');
  assert.equal(apple[0], '苹果芯片 统一内存');

  const rust = buildBackgroundSearchQueries('为什么 Rust 正在接管前后端底层？做一期高信息密度的 25 秒技术解读');
  assert.equal(rust[0], 'Rust');

  const onigiri = buildBackgroundSearchQueries('竖屏 30 秒：为什么东京便利店能把一个饭团做到极致？');
  assert.equal(onigiri[0], '东京便利店');
});
