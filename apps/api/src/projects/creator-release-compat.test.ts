import assert from 'node:assert/strict';

import {
  buildPlatformCopyStyles,
  contentVersionContentDigest,
  contentVersionDependencyDigest,
  createManagedPlatformDraft
} from './creator-release-compat.js';

const brief = {
  topic: '运镜参考宣传片',
  objective: '展示创作者如何快速找到可复用的运镜提示词',
  audience: '短视频创作者',
  coreArgument: '用真实界面和成片对照，让运镜选择更直观。',
  angle: '从选择运镜到复制提示词，再到生成宣传视频。',
  outline: ['先展示运镜库', '再展示选择和复制', '最后展示成片结果'],
  platforms: ['youtube', 'tiktok'] as const,
  language: 'zh-CN'
};

const youtube = createManagedPlatformDraft({ ...brief, platforms: [...brief.platforms] }, 'youtube');
const tiktok = createManagedPlatformDraft({ ...brief, platforms: [...brief.platforms] }, 'tiktok');
assert.equal(youtube.title, brief.topic);
assert.ok(Array.from(youtube.body).length >= 80);
assert.match(tiktok.body, /#视频创作/);

const financeStyles = buildPlatformCopyStyles(
  {
    ...brief,
    topic: '2022 年纳指跌 33%：加息如何压低科技股估值',
    coreArgument: '美联储连加 7 次息，十年期美债收益率冲破 3.8%，把科技股估值倍数压低。',
    platforms: ['tiktok', 'xiaohongshu']
  },
  'tiktok',
  {
    title: '2022 年纳指跌 33%：加息如何压低科技股估值',
    narration: [
      '不是公司业绩崩了，而是加息把估值倍数压低了。',
      '2022 年美联储连加 7 次息，基准利率冲上 4.25% 到 4.5%。',
      '十年期美债收益率冲破 3.8%，科技股估值承压。'
    ]
  }
);
assert.match(financeStyles[0].body, /#美联储|#加息|#纳指|#科技股/);
assert.ok(!financeStyles.some((s) => /#效率工具|#灵感工具|#AI创作/.test(s.body)), 'Finance copy must not include generic AI/tool hashtags');

const styles = buildPlatformCopyStyles(
  { ...brief, topic: '帮我制作一期 openwego.com 网站介绍的短视频', audience: '', platforms: [...brief.platforms] },
  'xiaohongshu',
  {
    title: 'OpenWeGo：看中喜欢的画面，直接带走创作配方',
    narration: [
      '你给咖啡店做新品海报，总卡在第一句提示词？',
      '打开 OpenWeGo，先挑一张打动你的参考图。',
      '点开创作配方，直接拿走提示词和运镜拆法。',
      'OpenWeGo，把好灵感变成你的作品。'
    ],
    sources: ['https://openwego.com/']
  }
);
assert.equal(styles.length, 3);
assert.deepEqual(styles.map((s) => s.styleId), ['hook', 'direct', 'conversational']);
assert.ok(!styles.some((s) => s.title.includes('帮我制作一期')));
assert.ok(!styles.some((s) => s.body.includes('适合 。')));
assert.ok(Array.from(styles[0].title).length <= 20, 'Xiaohongshu titles stay within 20 chars');

const motionBrief = {
  topic: '动作复刻作品 · 12-03 15:19',
  objective: '发布工具库「动作复刻」生成的成片视频',
  audience: '短视频与社交媒体观众',
  angle: '工具库「动作复刻」直出成片',
  coreArgument: '由工具库「动作复刻」生成，直接进入审片与多平台发布准备',
  outline: ['导入工具库「动作复刻」成片', '选择发布平台并生成标题文案', '确认发布'],
  platforms: ['douyin', 'tiktok'] as const,
  language: 'zh-CN'
};
const douyinMotion = createManagedPlatformDraft({ ...motionBrief, platforms: [...motionBrief.platforms] }, 'douyin');
const tiktokMotion = createManagedPlatformDraft({ ...motionBrief, platforms: [...motionBrief.platforms] }, 'tiktok');
assert.ok(!douyinMotion.title.includes('动作复刻作品'), 'Must not leak default timestamp title');
assert.ok(!douyinMotion.body.includes('工具库'), 'Must not leak internal tool boilerplate');
assert.ok(Array.from(douyinMotion.body).length <= 80, 'Short-video Douyin copy should stay concise');
assert.match(douyinMotion.body, /#氛围感/);
assert.ok(!tiktokMotion.body.includes('工具库'), 'TikTok short-video copy must not leak internal boilerplate');
assert.match(tiktokMotion.body, /#fyp/);

const ytStyles = buildPlatformCopyStyles(
  { ...brief, topic: '帮我制作一期 openwego.com 网站介绍的短视频', audience: '', platforms: [...brief.platforms] },
  'youtube',
  {
    title: 'OpenWeGo：看中喜欢的画面，直接带走创作配方',
    narration: [
      '你给咖啡店做新品海报，总卡在第一句提示词？',
      '打开 OpenWeGo，先挑一张打动你的参考图。',
      '点开创作配方，直接拿走提示词和运镜拆法。',
      'OpenWeGo，把好灵感变成你的作品。'
    ],
    sources: ['https://openwego.com/']
  }
);
const xStyles = buildPlatformCopyStyles(
  { ...brief, topic: '帮我制作一期 openwego.com 网站介绍的短视频', audience: '', platforms: [...brief.platforms] },
  'x',
  {
    title: 'OpenWeGo：看中喜欢的画面，直接带走创作配方',
    narration: [
      '你给咖啡店做新品海报，总卡在第一句提示词？',
      '打开 OpenWeGo，先挑一张打动你的参考图。',
      '点开创作配方，直接拿走提示词和运镜拆法。',
      'OpenWeGo，把好灵感变成你的作品。'
    ],
    sources: ['https://openwego.com/']
  }
);
assert.notEqual(styles[0].body, ytStyles[0].body, 'Different platforms generate genuinely different copy structures');
assert.ok(Array.from(xStyles[0].body).length <= 130, 'X post stays compact');
assert.match(ytStyles[0].body, /【本期看点】/);
assert.equal(contentVersionContentDigest({ title: 'A', body: 'B' }), contentVersionContentDigest({ title: 'A', body: 'B' }));
assert.notEqual(contentVersionContentDigest({ title: 'A', body: 'B' }), contentVersionContentDigest({ title: 'A', body: 'C' }));
assert.equal(
  contentVersionDependencyDigest({ contentRevisionId: 'revision-1', platform: 'youtube', fileVersionIds: ['file-b', 'file-a', 'file-a'] }),
  contentVersionDependencyDigest({ contentRevisionId: 'revision-1', platform: 'youtube', fileVersionIds: ['file-a', 'file-b'] })
);
assert.notEqual(
  contentVersionDependencyDigest({ contentRevisionId: 'revision-1', platform: 'youtube', fileVersionIds: ['file-a'] }),
  contentVersionDependencyDigest({ contentRevisionId: 'revision-2', platform: 'youtube', fileVersionIds: ['file-a'] })
);

console.log('managed creator release compatibility tests passed');
