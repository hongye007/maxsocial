import { createHash } from 'node:crypto';
import type {
  RetrospectiveDimensions,
  RetrospectiveEvidenceSnapshot,
  RetrospectiveProposal,
  RetrospectiveTrigger,
  RetrospectiveVerdict
} from '@maxsocial/shared';

export type RetrospectiveEvidenceInput = {
  projectTitle: string;
  trigger: RetrospectiveTrigger;
  templateSlug?: string | null;
  taskId?: string | null;
  taskKind?: string | null;
  taskStatus?: string | null;
  failureCode?: string | null;
  failureReason?: string | null;
  taskDurationSec?: number | null;
  eventCount?: number;
  retryWarningCount?: number;
  scriptText?: string | null;
  videoDurationSec?: number | null;
  videoWidth?: number | null;
  videoHeight?: number | null;
  previewDurationSec?: number | null;
  qaVerdict?: string | null;
  qaIssues?: string[];
  reviewAction?: string | null;
  reviewReason?: string | null;
};

export type RetrospectiveAnalysisOutput = {
  verdict: RetrospectiveVerdict;
  summary: string;
  dimensions: RetrospectiveDimensions;
  proposals: RetrospectiveProposal[];
  evidenceSnapshot: RetrospectiveEvidenceSnapshot;
  analyzerMode: 'rules_only' | 'rules_plus_llm';
};

const OPENING_CLICHE_PATTERN = /^(大家好|哈喽大家好|各位好|欢迎来到|今天给大家分享|今天我们来聊聊)/u;

function proposalId(seed: string): string {
  return `prop_${createHash('sha256').update(seed).digest('hex').slice(0, 12)}`;
}

function splitScriptLines(text: string): string[] {
  return text
    .split(/\r?\n|(?<=[。！？!?])/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function analyzeRetrospectiveDeterministic(input: RetrospectiveEvidenceInput): RetrospectiveAnalysisOutput {
  const scope = input.templateSlug?.trim() || 'all';
  const proposals: RetrospectiveProposal[] = [];

  // 1. Script dimension
  const rawScript = (input.scriptText ?? '').trim();
  const lines = rawScript ? splitScriptLines(rawScript) : [];
  const charCount = rawScript.replace(/\s+/g, '').length;
  const maxLineChars = lines.reduce((max, line) => Math.max(max, line.length), 0);
  const longLines = lines.filter((line) => line.length > 36);
  const hasOpeningCliche = lines.length > 0 && OPENING_CLICHE_PATTERN.test(lines[0]!);
  const reviewLower = (input.reviewReason ?? '').toLowerCase();
  const reviewMentionsScript = /口播|脚本|文案|太长|节奏|啰嗦|script|pacing|hook/u.test(reviewLower);

  const scriptFindings: string[] = [];
  let scriptScore = 92;
  let scriptStatus: RetrospectiveDimensions['script']['status'] = rawScript ? 'good' : 'not_applicable';

  if (rawScript) {
    if (hasOpeningCliche) {
      scriptScore -= 12;
      scriptFindings.push(`开头首句含寒暄套话（“${lines[0]!.slice(0, 14)}…”），前 3 秒钩子力度偏弱。`);
      proposals.push({
        id: proposalId(`script_hook:${scope}`),
        category: 'script',
        scope,
        title: '开头前 3 秒去掉寒暄，直接抛结论或反常识冲突',
        rationale: `本次口播首句以寒暄开场（“${lines[0]!.slice(0, 16)}…”），短视频前 3 秒易流失。`,
        action: '将开场规则写入工作区创作约束，要求首句直接给核心观点、数据或痛点场景。',
        ruleInstruction: '口播稿严禁以“大家好/欢迎来到/今天给大家分享”等寒暄开场，第一句必须在 3 秒内直接抛出反常识观点、具体结果或核心痛点。',
        decision: 'pending'
      });
    }
    if (longLines.length >= 2 || maxLineChars > 46) {
      scriptScore -= 14;
      scriptFindings.push(`有 ${longLines.length} 句超过 36 字（最长 ${maxLineChars} 字），口播停顿少、字幕易多行拥挤。`);
      proposals.push({
        id: proposalId(`script_concise:${scope}`),
        category: 'script',
        scope,
        title: '口播单句控制在 24 字以内，增强短句节奏感',
        rationale: `本次口播最长单句达 ${maxLineChars} 字，共有 ${longLines.length} 句偏长，影响口播气口与字幕观感。`,
        action: '启用短句断句约束，自动拆分长复合句，保持每句 12–24 字。',
        ruleInstruction: '口播稿采用短视频口语短句风格，单句尽量控制在 12–24 字（最长不超过 30 字），避免书面长难句，每句留出自然换气停顿。',
        decision: 'pending'
      });
    }
    if (input.videoDurationSec && input.videoDurationSec > 0 && charCount > 0) {
      const charsPerSec = charCount / input.videoDurationSec;
      if (charsPerSec > 5.4) {
        scriptScore -= 10;
        scriptFindings.push(`平均语速约 ${charsPerSec.toFixed(1)} 字/秒，信息密度偏高，观众消化压力大。`);
      } else if (charsPerSec < 2.2 && input.videoDurationSec >= 15) {
        scriptScore -= 8;
        scriptFindings.push(`平均语速约 ${charsPerSec.toFixed(1)} 字/秒，留白偏长，整体节奏偏慢。`);
      }
    }
    if (reviewMentionsScript && input.reviewReason) {
      scriptScore -= 18;
      scriptFindings.push(`人工审阅指出口播/脚本问题：${input.reviewReason.slice(0, 120)}`);
    }
    scriptScore = Math.max(0, Math.min(100, scriptScore));
    scriptStatus = scriptScore >= 82 ? 'good' : scriptScore >= 55 ? 'needs_attention' : 'failed';
  } else {
    scriptScore = 0;
    scriptFindings.push('本次任务未产出可读口播稿文本。');
  }

  // 2. Video dimension
  const qaIssues = (input.qaIssues ?? []).filter(Boolean);
  const hasVideo = Boolean(input.videoDurationSec && input.videoDurationSec > 0);
  const durationDrift =
    hasVideo && input.previewDurationSec && input.previewDurationSec > 0
      ? Math.abs(input.videoDurationSec! - input.previewDurationSec)
      : 0;
  const reviewMentionsVideo = /画面|素材|字幕|遮挡|裁切|黑屏|声音|配音|音色|video|subtitle|b-roll|audio/u.test(reviewLower);

  const videoFindings: string[] = [];
  let videoScore = hasVideo ? 94 : 0;
  let videoStatus: RetrospectiveDimensions['video']['status'] = hasVideo ? 'good' : 'failed';

  if (!hasVideo) {
    videoFindings.push('本次运行未生成可用成片视频。');
  } else {
    if (qaIssues.length > 0) {
      videoScore -= Math.min(35, qaIssues.length * 12);
      videoFindings.push(`自动质检发现 ${qaIssues.length} 项提醒：${qaIssues.slice(0, 2).join('；')}`);
      proposals.push({
        id: proposalId(`video_qa:${scope}:${qaIssues[0]!.slice(0, 32)}`),
        category: 'visual',
        scope,
        title: '强化镜头排版与素材匹配，消除质检告警',
        rationale: `成片自动质检出现 ${qaIssues.length} 条告警（首条：${qaIssues[0]!.slice(0, 80)}）。`,
        action: '在镜头规划阶段收紧单屏文字密度，并优先选用与画面比例一致的高清实拍 B-roll。',
        ruleInstruction: '分镜排版保持克制留白，单屏主标题不超过 16 字、避免元素遮挡字幕安全区；优先选用与画幅方向一致的高清实拍素材。',
        decision: 'pending'
      });
    }
    if (durationDrift > 0.3) {
      videoScore -= 12;
      videoFindings.push(`成片与预览时长存在 ${durationDrift.toFixed(2)}s 偏差。`);
    }
    if (reviewMentionsVideo && input.reviewReason) {
      videoScore -= 20;
      videoFindings.push(`人工审阅指出画面/视听问题：${input.reviewReason.slice(0, 120)}`);
    }
    videoScore = Math.max(0, Math.min(100, videoScore));
    videoStatus = videoScore >= 82 ? 'good' : videoScore >= 55 ? 'needs_attention' : 'failed';
  }

  // 3. Process dimension
  const processFindings: string[] = [];
  let processScore = 95;
  let processStatus: RetrospectiveDimensions['process']['status'] = 'good';
  const taskFailed = input.taskStatus === 'failed' || input.trigger === 'task_failed';

  if (taskFailed) {
    processScore = 25;
    processStatus = 'failed';
    const reason = input.failureReason || input.failureCode || '未知执行错误';
    processFindings.push(`任务执行失败（${input.failureCode ?? 'failed'}）：${reason.slice(0, 140)}`);

    if (/timeout|timed out|abort|upload|chunk/iu.test(reason)) {
      proposals.push({
        id: proposalId(`process_timeout:${scope}`),
        category: 'process',
        scope,
        title: '缩短单次成片素材体量并优先使用轻量实拍源，降低超时风险',
        rationale: `本次任务因网络/上传或渲染超时中断：${reason.slice(0, 100)}`,
        action: '控制单条视频镜头数在 6–8 镜以内，减少大体积远程视频重复拉取。',
        ruleInstruction: '规划分镜时将单条短视频控制在 5–8 个核心镜头，优先复用轻量高质量素材，避免单镜拉取超大远程视频导致渲染或上传超时。',
        decision: 'pending'
      });
    } else {
      proposals.push({
        id: proposalId(`process_fail:${scope}:${input.failureCode ?? 'generic'}`),
        category: 'process',
        scope,
        title: '制作前强化素材与参数预检，减少中途失败',
        rationale: `本次生产中途失败：${reason.slice(0, 120)}`,
        action: '开拍前确认必要素材链接可达、模板与当前内置 MIT HTML Player 管线匹配。',
        ruleInstruction: '发起制作前优先确认口播时长、目标画幅与外部链接可访问性，避免依赖已下线模板或不可达链接。',
        decision: 'pending'
      });
    }
  } else {
    if (input.taskDurationSec && input.taskDurationSec > 300) {
      processScore -= 18;
      processFindings.push(`总制作耗时 ${Math.round(input.taskDurationSec / 60)} 分钟，超过 5 分钟常规阈值。`);
      proposals.push({
        id: proposalId(`process_slow:${scope}`),
        category: 'process',
        scope,
        title: '精简镜头数量与高耗时素材，压缩端到端出片耗时',
        rationale: `本次端到端耗时约 ${Math.round(input.taskDurationSec)} 秒，偏长。`,
        action: '减少非必要重型动态素材，控制在 60 秒以内的紧凑结构。',
        ruleInstruction: '保持紧凑制作节奏：优先控制在 45–60 秒与 6–8 个核心镜头内，避免过多重型素材拖慢渲染与上传。',
        decision: 'pending'
      });
    }
    if ((input.retryWarningCount ?? 0) >= 3) {
      processScore -= 12;
      processFindings.push(`执行过程中出现 ${input.retryWarningCount} 次重试或告警事件。`);
    }
    if (input.trigger === 'review_changes_requested' && input.reviewReason) {
      processScore -= 15;
      processFindings.push(`成片被打回返工：${input.reviewReason.slice(0, 120)}`);
      if (!reviewMentionsScript && !reviewMentionsVideo) {
        proposals.push({
          id: proposalId(`review_feedback:${scope}:${input.reviewReason.slice(0, 24)}`),
          category: 'script',
          scope,
          title: '将本次审阅修改意见沉淀为后续默认偏好',
          rationale: `人工审阅打回原因：${input.reviewReason.slice(0, 120)}`,
          action: '将此条偏好写入工作区进化规则，后续生成简报与脚本时自动遵守。',
          ruleInstruction: `遵守审阅沉淀要求：${input.reviewReason.slice(0, 200)}`,
          decision: 'pending'
        });
      }
    }
    processScore = Math.max(0, Math.min(100, processScore));
    processStatus = processScore >= 82 ? 'good' : processScore >= 55 ? 'needs_attention' : 'failed';
  }

  // Keep at most 3 highest-signal unique proposals
  const dedupedProposals = proposals.slice(0, 3);

  const verdict: RetrospectiveVerdict =
    taskFailed || videoStatus === 'failed'
      ? 'blocked'
      : dedupedProposals.length > 0 || scriptStatus === 'needs_attention' || videoStatus === 'needs_attention' || processStatus === 'needs_attention'
        ? 'improvable'
        : 'optimal';

  const summary =
    verdict === 'optimal'
      ? '本次项目的口播节奏、成片质量与生产过程均表现良好，暂无需要调整的优化点。'
      : verdict === 'blocked'
        ? `本次制作未产出可用成片（${input.failureCode ?? '执行受阻'}），已定位根因并给出 ${dedupedProposals.length} 条改进建议。`
        : `成片已产出，但发现 ${dedupedProposals.length} 项可优化点，采纳后可在下次创作自动生效。`;

  const scriptSummary =
    scriptStatus === 'not_applicable'
      ? '未采集到口播文本。'
      : scriptStatus === 'good'
        ? `口播共 ${charCount} 字（${lines.length} 句），结构与节奏整体合适。`
        : scriptFindings[0] ?? '口播节奏或开场钩子有提升空间。';

  const videoSummary =
    videoStatus === 'failed'
      ? videoFindings[0] ?? '成片未生成或不可用。'
      : videoStatus === 'good'
        ? `成片可用（${input.videoWidth ?? '?'}×${input.videoHeight ?? '?'}，${input.videoDurationSec?.toFixed(1) ?? '?'}s），自动质检通过。`
        : videoFindings[0] ?? '成片可用，但部分视听或质检细节可优化。';

  const processSummary =
    processStatus === 'failed'
      ? processFindings[0] ?? '生产过程执行失败。'
      : processStatus === 'good'
        ? `生产流程顺畅${input.taskDurationSec ? `（耗时 ${Math.round(input.taskDurationSec)}s）` : ''}，无明显瓶颈。`
        : processFindings[0] ?? '生产过程存在耗时或返工优化空间。';

  return {
    verdict,
    summary,
    dimensions: {
      script: { status: scriptStatus, score: scriptScore, summary: scriptSummary, findings: scriptFindings },
      video: { status: videoStatus, score: videoScore, summary: videoSummary, findings: videoFindings },
      process: { status: processStatus, score: processScore, summary: processSummary, findings: processFindings }
    },
    proposals: dedupedProposals,
    evidenceSnapshot: {
      taskId: input.taskId ?? null,
      taskKind: input.taskKind ?? null,
      taskStatus: input.taskStatus ?? null,
      failureCode: input.failureCode ?? null,
      failureReason: input.failureReason ?? null,
      durationSec: input.taskDurationSec ?? null,
      scriptCharCount: rawScript ? charCount : null,
      scriptLineCount: rawScript ? lines.length : null,
      maxLineChars: rawScript ? maxLineChars : null,
      videoDurationSec: input.videoDurationSec ?? null,
      videoWidth: input.videoWidth ?? null,
      videoHeight: input.videoHeight ?? null,
      qaIssueCount: qaIssues.length,
      eventCount: input.eventCount ?? null,
      reviewReason: input.reviewReason ?? null,
      templateSlug: input.templateSlug ?? null
    },
    analyzerMode: 'rules_only'
  };
}
