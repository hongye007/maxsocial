import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { narrationPatterns, videoDirectionSkill } from '@maxsocial/shared';
import { bundledSkillPath } from './bundled-skills.js';

let cached: string | undefined;

/** Loads the bundled, hash-pinned Video Direction Skill used as writing guidance. */
export async function loadVideoDirectionSkill(expected?: { id: string; version: string; sha256: string }) {
  if (expected && (expected.id !== videoDirectionSkill.id || expected.version !== videoDirectionSkill.version || expected.sha256 !== videoDirectionSkill.sha256)) {
    throw Error('The video direction Skill version is not supported by this Runtime.');
  }
  if (cached) return cached;
  const bytes = await readFile(bundledSkillPath('video-direction'));
  if (createHash('sha256').update(bytes).digest('hex') !== videoDirectionSkill.sha256) throw Error('Bundled video direction Skill hash mismatch.');
  cached = bytes.toString('utf8');
  return cached;
}

/** Compact, language-specific narration pattern references for the writer. */
export function narrationPatternReference(chinese: boolean) {
  const pick = chinese ? 0 : 1;
  const map = (items: ReadonlyArray<{ id: string; title: readonly [string, string]; method: readonly [string, string] }>) =>
    items.map(item => ({ id: item.id, title: item.title[pick], method: item.method[pick] }));
  const library = narrationPatterns as unknown as Record<string, ReadonlyArray<{ id: string; title: readonly [string, string]; method: readonly [string, string] }>>;
  return Object.fromEntries(Object.entries(library).map(([group, items]) => [group, map(items)]));
}

export interface GenreEditorialPlaybook {
  genre: string;
  viewerMotivation: string;
  narrativeArc: string;
  antiPatterns: string[];
  badExample: string;
  goodExample: string;
}

/**
 * Genre-specific editorial strategy & contrastive BAD-vs-GOOD benchmark.
 * Injected selectively for the active genre so different video styles never pollute each other.
 */
export function genreEditorialPlaybook(genre: string | undefined, chinese: boolean): GenreEditorialPlaybook {
  const normalized = (genre || '').toLowerCase();
  if (normalized === 'roundup') {
    return chinese
      ? {
          genre: 'roundup',
          viewerMotivation: '观众想在 60–75 秒内高效扫完本周最值得收藏/Star 的硬核项目，立刻听懂「解决什么痛点 + 为什么能火 + 和付费/旧方案比强在哪」。',
          narrativeArc: '3 秒王炸前置钩子（<=28 字，把 #1 榜首最反常识的卖点或最高热度提前抛成悬念） → 逐项槽位轮换展开（每项 45–60 字，交替使用痛点切入/价格平替/极端结果切入；第 3 拍埋中段二次钩子） → 1 秒低门槛互动收尾（<=22 字，给数字代号或二选一，不让观众打长英文名）。全片紧致控制在 260–340 字（~60–75 秒）。',
          antiPatterns: [
            '严禁凭空编造「打工人熬夜赶工小剧场」（如“访谈还没剪、明天页面要交、今晚还要追选题”）。',
            '严禁在第 2 拍念枯燥的分类目录（如“做界面、查近况、剪视频各有一个，还有两个分别是…”）。',
            '严禁把主卖点写成边角功能（例如把“85 个红队安全技能 + 681 条漏洞模式”写成“给截图里的邮箱打码”），也严禁漏掉仓库名或最硬的数字/知名平替对标。',
            '严禁连续 3 拍以上重复 `[第X名+英文名+星标]` 同一开头槽位或等长三短句节拍器；结尾严禁泛泛问“你最想 Star 哪个英文名”，改用数字代号或二选一。'
          ],
          badExample: '你刷完热榜，访谈还没剪，明天页面也要交。这期热榜倒着数，做界面、查近况、剪视频各有一个。第五名 awesome-design-md，里面拆出了上百份规范。',
          goodExample: '4.5 万星！拿游戏本一下午就能治好 AI 拒答——这周 GitHub 前五一个比一个狠。先看做网页的痛点：AI 写页面总一股廉价味？awesome-design-md 直接拆了 Linear、Stripe 等 134 个顶级官网，丢进项目就能让 Cursor 照抄大厂作业。'
        }
      : {
          genre: 'roundup',
          viewerMotivation: 'Viewers want a fast, high-signal 60s scan of this week\'s standout projects: what pain it kills, why it blew up, and why it deserves a Star.',
          narrativeArc: '3s #1 blockbuster teaser hook (<=20 words) → varied-slot per-item beats (alternate pain shock, paid-tool replacement, extreme result; mid-roll re-hook around beat 3) → 1-second low-friction choice CTA (numbers or A/B, never asking viewers to type long repo names). Target ~60–75s.',
          antiPatterns: [
            'Never invent a fake "busy developer with 3 chores tonight" skit.',
            'Never waste Beat 2 reciting a dry category table of contents.',
            'Never repeat the same [rank + repo + stars] opening slot 3+ times in a row or replace flagship value with a trivial edge feature.'
          ],
          badExample: 'You have an interview to edit and a page due tomorrow. Counting down, we have one tool for UI, one for search, one for clipping.',
          goodExample: '45k stars—fixing AI refusals on a gaming PC in one afternoon. This week\'s GitHub Top 5 is stacked. Tired of generic AI web UI? awesome-design-md distills 134 sites like Linear and Stripe so Cursor copies top-tier design out of the box.'
        };
  }
  if (normalized === 'promo') {
    return chinese
      ? {
          genre: 'promo',
          viewerMotivation: '观众停下来是为了「极低投入换来极高体面/极强结果」的欲望反差，再看一眼硬核细节打破怀疑。',
          narrativeArc: '口播型宣传片默认走 full + sharp/conversational（仅纯视觉卡点无主口播片才用 sparse）：短-长-短戏剧曲线——0–3 秒高反差欲望钩子（<=24 字） → 具象前后对比 + 挑 1–2 个最有画面记忆点的样式展开验证（45–65 字） → 低门槛零压力行动收尾（<=24 字）。',
          antiPatterns: [
            '严禁用技术架构词替代用户感知（禁说“把生图和排版拆开”，改说“底图不糊脸、大字像设计师精排，放大看零乱码”）。',
            '严禁用顿号一口气报 3 个以上风格/功能菜名；必须挑 1–2 个最有画面感的展开，再用总数收口。',
            '口播型宣传片严禁写成 6 拍等长 18 字广告牌字幕体，也不能留 >1 秒无意义静默空拍。'
          ],
          badExample: 'AI 生成人像封面文字总乱码。本工具把生图和排版拆开。支持 Vogue 刊头、撕纸露眼、千禧拼贴、光学聚光灯。15 秒直出大片。',
          goodExample: '相册里最普通的一张自拍，15 秒直接变 Vogue 级杂志封面，放大看一个乱码都没有。不管是暗调聚光灯只打亮眼神，还是撕纸露眼的高定视觉切片，4 大流派 16 套模板直接套，底图不糊脸、大字像设计师手排。挑张最素的自拍试一次，看看你上封面长啥样。'
        }
      : {
          genre: 'promo',
          viewerMotivation: 'Viewers stop for a dramatic low-effort -> high-status result contrast, then look for one concrete proof detail.',
          narrativeArc: 'Spoken promos use full + sharp/conversational (reserve sparse for BGM-led visual montages): short-long-short arc — 3s desire/contrast hook (<=18 words) → vivid before/after + 1–2 visual highlights → frictionless close.',
          antiPatterns: ['No architecture jargon ("separates generation from layout"); describe visible user result.', 'Never list 3+ styles/features in one flat comma chain.', 'Never write uniform 15-word billboard cards for spoken promos.'],
          badExample: 'This powerful AI platform separates rendering from typography and supports 4 genres and 16 templates.',
          goodExample: 'One ordinary phone selfie turned into a Vogue-grade cover in 15 seconds—zoom in, zero garbled letters. From tight eye-spotlight chiaroscuro to torn-paper magazine slices, pick any of 16 editorial looks and see your own cover in seconds.'
        };
  }
  if (normalized === 'explainer') {
    return chinese
      ? {
          genre: 'explainer',
          viewerMotivation: '观众想在 1 分钟内一听就懂一个新变化或底层机制：它到底是什么、最狠的能力/原因是什么、现实边界在哪。',
          narrativeArc: 'Beat 1 零谜语开场（直接点出让人眼前一亮的新变化或反差） → Beat 2–3 沿同一条主线痛快讲透核心能力或底层原理（允许用有画面感的排比直接说透，再落 1 个具体画面） → 自然点透 1–2 个真实边界或坑 → 1 句干净的行动判断收尾（全片约 230–340 字 / 55–75 秒）。',
          antiPatterns: [
            '严禁开场说谜语或生硬跳切（让陌生观众问出“XX 是啥意思？”）。',
            '严禁中段跑偏去演无关窄小剧场，末尾再突兀硬塞功能/限制清单。',
            '严禁教科书定义开场和“以上就是/点赞关注”式收尾。'
          ],
          badExample: '抖音让 AI 发片了，我建议先翻评论。拿安装教程打个比方，鼠标停在下载按钮上点给他看。另外它也能投稿、一天授权、查不到播放量。',
          goodExample: '以后运营抖音，可能真的不用打开 App 了。抖音开放平台刚上线了官方命令行工具 douyin-open-cli，扫个码就能把个人账号接进 Claude Code、Codex 这些 AI 助手。接上之后，一句话就能让 AI 翻历史作品、拉逐字稿、读评论区大家在问什么，甚至直接拟回复、上传投稿——以前切好几个页面干的杂活，现在对话框里一次走完。不过首发版有两个现实边界：扫码授权只管一天，想定时跑得每天重扫；目前也查不到播放量，看数据还得回创作者中心。做内容运营的，现在就能先拿它当复盘和发片助手试一轮。'
        }
      : {
          genre: 'explainer',
          viewerMotivation: 'Viewers want a genuine "aha" causal insight, not a Wikipedia lecture.',
          narrativeArc: 'Beat 1 counter-intuitive tension WITHOUT spoiling the answer (<=22 words) → Beat 2 reveal core mechanism with 1 vivid analogy → mid-roll re-hook / counter-example → 1-line actionable rule (<=22 words). Target ~55–75s.',
          antiPatterns: ['Never spoil the core mechanism in Beat 1.', 'Never write uniform 70-word paragraphs; alternate short punchy turns with concrete beats.'],
          badExample: 'Reasoning models pause 8 seconds because they use chain-of-thought. Today we explain how they work.',
          goodExample: 'Same hard problem: a fast model fails in 1 second, while a reasoning model freezes for 8 seconds and nails it. Those 8 seconds aren\'t about being smarter—it\'s doing one thing fast models refuse to do.'
        };
  }
  if (normalized === 'story') {
    return chinese
      ? {
          genre: 'story',
          viewerMotivation: '观众想看真实的人、真实的危机反转和一句能直接迁移避坑的硬核复盘。',
          narrativeArc: '危机现场与第一反应误判（<=28 字，严禁第 1 拍剧透真凶！） → 真实排查反转（保留创作者全部一手数字与细节） → 一句话点透可迁移原理（为什么这么改有效） → 克制凌厉的 1 句收尾（<=28 字）。单点踩坑故事紧致控制在 240–320 字（~55–75 秒）。',
          antiPatterns: [
            '严禁第 1 拍直接剧透原因，把反转留到中段！',
            '严禁 AI 强行加戏的廉价情绪词（如“手机突然炸了”“冷汗直冒”“熬完这半小时我才彻底明白”）。',
            '严禁每拍等长 70 字匀速流水账，也严禁删掉创作者自己的一手细节。'
          ],
          badExample: '昨晚凌晨一点手机突然炸了，冷汗直冒，排查发现是因为参考图 2.2MB 超时了。熬完这半小时我才彻底明白细节决定成败。',
          goodExample: '昨晚凌晨一点，客户连发三条语音说 AI 复刻视频衣服压根没换，我差点通宵把整个视频大模型全换掉。'
        }
      : {
          genre: 'story',
          viewerMotivation: 'Viewers want a real human crisis, genuine turning point, and one transferable engineering/life insight.',
          narrativeArc: 'Crisis & initial misdiagnosis (<=22 words, NO spoiler in Beat 1) → concrete turning point preserving all first-party numbers/details → 1-line transferable principle → restrained 1-line close (<=22 words). Target ~55–75s.',
          antiPatterns: ['Never spoil the root cause in Beat 1.', 'No cheap AI melodrama ("my phone exploded", "cold sweat").'],
          badExample: 'At 1 a.m. my phone exploded and I realized a 2.2MB image timed out. This taught me details matter.',
          goodExample: 'At 1 a.m. a client sent three voice notes saying our AI video swap never changed the outfit—and I nearly spent the whole night swapping out the wrong model.'
        };
  }
  if (normalized === 'review' || normalized === 'opinion') {
    return chinese
      ? {
          genre: normalized,
          viewerMotivation: normalized === 'opinion' ? '观众想要一个一听就懂的清晰判断和扎实论据，拒绝装玄乎和端水。' : '观众想知道真实能力、优缺点和边界，到底值不值得花时间/花钱，拒绝软广。',
          narrativeArc: '前 3 秒零谜语直接点出核心变化或明确立场（<=28 字，陌生人 1 秒听懂） → 沿同一主线用 2–3 个具体能力/实测事实支撑（自然带出 1–2 个真实短板或使用边界，不跑偏到无关细枝末节） → 1 句干脆利落的行动建议收尾（<=25 字）。',
          antiPatterns: [
            '严禁为了显得“反直觉”而把开头写成陌生人听不懂的谜语，或绕去一个和产品主价值脱节的偏门小切口。',
            '严禁端水两头讨好（“各有优缺点，看个人需求”），必须用具体事实或边界立住判断。'
          ],
          badExample: '这款工具整体表现还不错，功能很全面，虽然也有一些小问题，但总体来说还是值得尝试的。',
          goodExample: '实测一周直接说结论：如果你每天剪 3 条以上口播，它能省下 2 小时；但如果你只偶尔发一条，别交这笔月费。'
        }
      : {
          genre: normalized,
          viewerMotivation: 'Viewers want a clear, sharp verdict backed by concrete evidence—not fence-sitting.',
          narrativeArc: '3s sharp verdict hook (<=22 words) → 2–3 concrete tests/proofs including 1 honest boundary → crisp 1-line decision rule.',
          antiPatterns: ['No fence-sitting ("it depends on your needs").'],
          badExample: 'Overall this tool is quite good with minor flaws and worth trying.',
          goodExample: 'After a week of real tests, here is the verdict: if you cut 3+ talking-head videos a day it saves 2 hours; otherwise skip the subscription.'
        };
  }
  return chinese
    ? {
        genre: normalized || 'tutorial',
        viewerMotivation: '观众想立刻看到结果、学到照做就能成功的 2–3 个关键步骤，并避开最常见的坑。',
        narrativeArc: '先亮最终效果或最常见翻车点（<=28 字） → 按顺序给出可照做的核心动作与具体参数/话术（长短拍交替） → 一句避坑提醒收尾（<=25 字）。',
        antiPatterns: [
          '严禁空泛概括（如“把需求聊清楚”“调整好参数就行”），必须给出具体可抄的动作或话术。',
          '严禁堆砌无关前置背景，前 3 秒直接进主题。'
        ],
        badExample: '首先打开软件，然后根据你的需要调整好各项参数，最后导出就能得到不错的效果。',
        goodExample: '做动作复刻总把原视频衣服也带过来？不用调一堆参数，只要把参考图压到 512 像素先让视觉模型写出对比提示词，成片立刻稳住。'
      }
    : {
        genre: normalized || 'tutorial',
        viewerMotivation: 'Viewers want to see the outcome immediately, learn 2–3 exact copyable steps, and avoid the #1 pitfall.',
        narrativeArc: 'Outcome/pitfall-first hook (<=22 words) → exact actionable steps with concrete phrasing/settings → 1 sharp pitfall reminder.',
        antiPatterns: ['No vague hand-waving ("adjust settings as needed"). Give exact copyable actions.'],
        badExample: 'First open the tool, configure the parameters to your liking, and export for great results.',
        goodExample: 'Motion transfer leaking the source outfit? Don\'t touch 10 sliders—run a 2-frame visual contrast prompt naming what to keep and what to discard.'
      };
}
