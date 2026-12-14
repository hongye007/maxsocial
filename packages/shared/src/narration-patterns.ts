type Localized = readonly [zh: string, en: string];

export type NarrationPattern = {
  id: string;
  title: Localized;
  method: Localized;
  example: Localized;
};

export const narrationPatternLibraryVersion = '1.0.0';

export const narrationPatterns = {
  hooks: [
    {
      id: 'result-first',
      title: ['先看结果', 'Result first'],
      method: ['先展示能验证的结果，用一个动作带出价值，再解释它是怎么做到的。', 'Show a verifiable result, tie it to one action, then explain how it happened.'],
      example: ['挑一个动作、选一套衣服，再放进人物图，一次就能看到组合效果。', 'Pick a pose and outfit, add a portrait, and see them combined in one result.'],
    },
    {
      id: 'specific-pain',
      title: ['具体痛点', 'Specific pain point'],
      method: ['让观众认出一个真实处境，说清哪里卡住，再给一个具体看下去的理由。', 'Describe a recognizable situation, identify the friction, and give a concrete reason to keep watching.'],
      example: ['AI 写完方案，你却得在几百行终端输出里找要改的那一句。', 'The AI drafted a plan. Now you have to find the one line that needs changing in a wall of terminal output.'],
    },
    {
      id: 'use-overview',
      title: ['直接报用途', 'Use overview'],
      method: ['用短动词说清观众会看到哪些能力，再点出谁用得上。', 'Use short verbs to preview the capabilities and say who can use them.'],
      example: ['今天看三个开源工具：查网页报错、批注方案、生成界面。', 'Three open-source tools today: debug a web page, annotate a plan, and generate an interface.'],
    },
    {
      id: 'concrete-question',
      title: ['可验证的问题', 'Testable question'],
      method: ['开头抛出一个有明确观察点的问题，后文用操作、数据或来源回答。', 'Ask a question with an observable outcome, then answer it with a demonstration, data, or sources.'],
      example: ['同一张参考图，调哪一步能让生成姿势更贴近原图？', 'With the same reference image, which step makes the generated pose match it more closely?'],
    },
    {
      id: 'pain-stack-snap',
      title: ['痛点堆叠爆破', 'Pain-stack snap'],
      method: ['前 3 秒密集列举 3–4 个真实高频摩擦点，用一句重锤定调后瞬间释压切入产品或解法。', 'Stack 3–4 recognizable frictions in the first 3 seconds, land one crisp verdict, then snap straight into the solution.'],
      example: ['复制、粘贴、切 5 个窗口、额度又用完——别再给 AI 打杂了。', 'Copy, paste, five terminals, quota gone—stop babysitting your AI tools.'],
    },
  ],
  bodies: [
    {
      id: 'single-project',
      title: ['单项目讲透', 'Single-project walkthrough'],
      method: ['说清它是什么，选一个代表场景，讲操作与可见结果，再补适用人群或限制。', 'Introduce the project, pick a representative use case, show the action and visible result, then name the audience or limitation.'],
      example: ['这是一个本地审阅工具。打开方案、标出要改的位置，反馈会回到原来的开发会话。', 'This is a local review tool. Open the plan, mark what needs changing, and send the feedback back to the original development session.'],
    },
    {
      id: 'same-test-comparison',
      title: ['同题对照', 'Compare on the same task'],
      method: ['用同一个任务和评价维度比较各方案。每项给可见证据，落到具体取舍。', 'Compare the options on the same task and criteria. Show evidence for each, then explain the trade-offs.'],
      example: ['同样是查一个页面报错，我们看两套方案分别怎么定位请求，谁更容易复现。', 'For the same page error, see how each option traces the request and how easily you can reproduce it.'],
    },
    {
      id: 'use-case-roundup',
      title: ['按用途逐项展开', 'Roundup by use case'],
      method: ['每项用一个场景讲清能做什么。按用途差异或工作顺序衔接，无需固定句数。', 'Use one scenario to explain each capability. Transition by use or workflow sequence and let the content determine length.'],
      example: ['先用第一个找到问题，再用第二个把修改意见交回原会话。', 'Use the first tool to find the issue, then use the second to send your edits back to the original session.'],
    },
    {
      id: 'explain-with-change',
      title: ['用变化讲原理', 'Explain through a change'],
      method: ['先给可观察现象，再只改一个变量。解释变化的原因，并交代结论适用的范围。', 'Start with something observable, change one variable, and explain the result and its scope.'],
      example: ['把这一站的加工时间拉长，队列开始堆积。现在就能看到瓶颈移到了哪里。', 'Increase the processing time at this station and the queue builds up. Now you can see where the bottleneck moved.'],
    },
    {
      id: 'launch-demo-proof',
      title: ['提炼演示 + 真实证据补刀', 'Focused demo + real UI proof'],
      method: ['先用局部抽离的高清晰交互演示 2–3 个核心卖点，后段补短促的真实界面/代码画面建立可信度。', 'Demonstrate 2–3 signature workflows with clean isolated focus, then cut briefly to real UI/code evidence to prove it ships.'],
      example: ['输入框打个 # 同时派活给三个 Agent，额度告急直接拖给下一个续跑——最后看真实 Diff 审查界面。', 'Type # to delegate across three agents, drag a session to hand off when quota runs low, then show the real diff review UI.'],
    },
  ],
  endings: [
    {
      id: 'selection-advice',
      title: ['给出选择依据', 'Give a decision rule'],
      method: ['按观众的目标给一句能执行的选择建议，并点出关键条件。', 'Give one actionable choice based on the viewer’s goal, including the key condition.'],
      example: ['要先查哪里出错就看浏览器调试工具。要过方案和改动，就试批注工具。', 'For tracing a failure, start with browser debugging. For reviewing plans or changes, try the annotation tool.'],
    },
    {
      id: 'next-action',
      title: ['给一个下一步', 'Give one next action'],
      method: ['给一件小而明确的实操，让观众可以立刻验证前面讲的内容。', 'Suggest a small, concrete action the viewer can use to verify the claim.'],
      example: ['找一份待审方案，圈一句想改的内容，看看意见能不能回到原会话。', 'Take a plan awaiting review, mark one line, and see whether the feedback reaches the original session.'],
    },
    {
      id: 'return-to-hook',
      title: ['呼应开场', 'Return to the opening'],
      method: ['用刚展示的结果回答开头的问题，留下一句能复述的结论。', 'Answer the opening question with the evidence you showed and leave one memorable conclusion.'],
      example: ['回到刚才的排队问题，自部署给你更多控制权，运行成本依然要自己算。', 'Back to the queue: self-hosting gives you more control, and you still have to account for operating costs.'],
    },
    {
      id: 'pivot-cta',
      title: ['反转金句 + 零门槛入口', 'Strikethrough pivot + CTA'],
      method: ['先点出常见误区并果断划掉，亮出一句高记忆点的新主张，最后落到一行命令或明确体验入口。', 'Cross out the conventional assumption, land one memorable thesis pivot, and close with a frictionless install or try-now cue.'],
      example: ['与其选一个最强 Agent，不如让 19 个各自上场。一行命令即可启动体验。', 'Stop hunting for one best agent—let 19 work side by side. One command to start.'],
    },
  ],
} satisfies Record<'hooks' | 'bodies' | 'endings', NarrationPattern[]>;

export const narrationCombinations = [
  {title: ['GitHub 热门项目介绍', 'GitHub project spotlight'], hook: 'result-first', body: 'single-project', ending: 'next-action'},
  {title: ['产品或方案对照', 'Product or approach comparison'], hook: 'specific-pain', body: 'same-test-comparison', ending: 'selection-advice'},
  {title: ['开源项目精选', 'Open-source roundup'], hook: 'use-overview', body: 'use-case-roundup', ending: 'selection-advice'},
  {title: ['产品发布 / 30 秒高能宣传片', 'Product launch 30s promo'], hook: 'pain-stack-snap', body: 'launch-demo-proof', ending: 'pivot-cta'},
] as const;
