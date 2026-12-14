import type { MotionBeat, RemotionDeliveryGate } from '@maxsocial/shared';

type Shot = {
  start: number; end: number; status?: string;
  materials: ReadonlyArray<{ kind: string; path?: string; title?: string }>;
  motionAssets?: readonly MotionBeat[];
};
type Caption = { text: string; startMs: number; endMs: number };
export type RuleFinding = {
  category: 'material_gap' | 'motion_gap' | 'static_hold'; severity: 'revise' | 'note';
  start: number; end: number; observation: string; remedy: string; rule: string;
};

const round = (value: number) => Math.round(value * 100) / 100;

/** Normalized 9:16 mobile platform UI chrome safe-zone boundaries (Douyin / Xiaohongshu / Reels). */
export const mobileVerticalSafeZone = {
  minTop: 0.11,
  maxBottom: 0.80,
  maxRightInActionBand: 0.84,
  actionBandTop: 0.45
} as const;

export const maxStaticHoldRatio = 0.30;

/** Computes the fraction of total duration occupied by static intervals (merged to avoid double-counting). */
export function computeStaticHoldRatio(intervals: ReadonlyArray<{ start: number; end: number }>, duration: number): number {
  if (!(duration > 0) || !intervals.length) return 0;
  const clamped = intervals
    .map(interval => ({ start: Math.max(0, interval.start), end: Math.min(duration, interval.end) }))
    .filter(interval => interval.end > interval.start)
    .sort((a, b) => a.start - b.start);
  if (!clamped.length) return 0;
  let total = 0;
  let current = { ...clamped[0]! };
  for (const next of clamped.slice(1)) {
    if (next.start <= current.end) current.end = Math.max(current.end, next.end);
    else {
      total += current.end - current.start;
      current = { ...next };
    }
  }
  total += current.end - current.start;
  return round(Math.min(1, total / duration));
}

/** Deterministic editorial checks that do not need a visual model. */
export function checkEditorialRules(input: {
  storyboard: readonly Shot[];
  duration: number;
  language: 'zh' | 'en';
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:5';
}): RuleFinding[] {
  const zh = input.language === 'zh';
  const t = (cn: string, en: string) => (zh ? cn : en);
  const findings: RuleFinding[] = [];
  const shots = input.storyboard.filter(shot => shot.end > shot.start);
  const staticIntervals: Array<{ start: number; end: number }> = [];

  for (const shot of shots) {
    const length = shot.end - shot.start;
    for (const beat of shot.motionAssets ?? []) {
      if (beat.at >= length - .05 || beat.until > length + .05) {
        findings.push({ rule: 'motion_overrun', category: 'motion_gap', severity: 'revise', start: round(shot.start), end: round(shot.end),
          observation: t(`动效「${beat.label}」在 ${round(shot.start + beat.at)}–${round(shot.start + beat.until)} 秒，超出本镜头结尾。`,
            `Motion "${beat.label}" runs past the end of its shot.`),
          remedy: t('把动效结束时间收进本镜头，或把镜头延长到动效结束。', 'Trim the motion to the shot or extend the shot.') });
      }
      const area = beat.target.width * beat.target.height;
      if (area < .004) findings.push({ rule: 'tiny_target', category: 'motion_gap', severity: 'note', start: round(shot.start + beat.at),
        end: round(Math.min(shot.end, shot.start + Math.max(beat.until, beat.at + .5))),
        observation: t(`动效「${beat.label}」的目标区域过小，观众难以看清。`, `The target of "${beat.label}" is too small to read.`),
        remedy: t('放大目标区域或先推近画面再高亮。', 'Enlarge the target or push in before highlighting.') });
      if (input.aspectRatio === '9:16') {
        const right = beat.target.left + beat.target.width;
        const bottom = beat.target.top + beat.target.height;
        const hitsTop = beat.target.top < mobileVerticalSafeZone.minTop;
        const hitsBottom = bottom > mobileVerticalSafeZone.maxBottom;
        const hitsRightRail = right > mobileVerticalSafeZone.maxRightInActionBand && bottom > mobileVerticalSafeZone.actionBandTop;
        if (hitsTop || hitsBottom || hitsRightRail) {
          const zone = hitsBottom ? t('底部字幕/作者区', 'bottom caption/UI zone')
            : hitsRightRail ? t('右侧互动按钮区', 'right-hand action rail')
              : t('顶部状态栏区', 'top status bar zone');
          findings.push({
            rule: 'safe_zone_intrusion', category: 'motion_gap', severity: 'revise',
            start: round(shot.start + beat.at),
            end: round(Math.min(shot.end, shot.start + Math.max(beat.until, beat.at + .5))),
            observation: t(`9:16 竖屏下动效「${beat.label}」落入${zone}，易被平台界面遮挡。`,
              `Motion "${beat.label}" intrudes into the 9:16 ${zone} and risks UI occlusion.`),
            remedy: t('将重点目标与标注收进安全区（上≥11%、下≤80%、右≤84%）。',
              'Move the highlight inside the 9:16 safe zone (top >=11%, bottom <=80%, right <=84%).')
          });
        }
      }
    }
    const moving = shot.materials.some(material => /video|demo/u.test(material.kind)) || Boolean(shot.motionAssets?.length);
    if (!moving) {
      staticIntervals.push({ start: shot.start, end: shot.end });
      if (length > 4.5) findings.push({ rule: 'long_static_shot', category: 'static_hold', severity: length > 6.5 ? 'revise' : 'note',
        start: round(shot.start), end: round(shot.end),
        observation: t(`静态画面持续 ${round(length)} 秒，没有动效或画面变化。`, `A static picture holds for ${round(length)} s without motion.`),
        remedy: t('在口播转折处切到下一张素材，或加一处聚焦或高亮。', 'Cut at the narration turn or add a focus or highlight.') });
    }
  }

  const staticRatio = computeStaticHoldRatio(staticIntervals, input.duration);
  if (shots.length >= 2 && staticRatio > maxStaticHoldRatio) {
    findings.push({
      rule: 'static_hold_ratio', category: 'static_hold', severity: 'revise',
      start: 0, end: round(input.duration),
      observation: t(`整片静态无动效画面占比 ${Math.round(staticRatio * 100)}%，超过 30% 反 PPT 红线。`,
        `Static unmoving shots account for ${Math.round(staticRatio * 100)}% of the film, above the 30% anti-PPT cap.`),
      remedy: t('为长静态镜头补充推近聚焦、高亮标注或切分动态素材，将静止占比压到 30% 以内。',
        'Add push-in focus, highlights, or motion footage to bring static hold ratio under 30%.')
    });
  }

  if (shots.length >= 6) {
    const lengths = shots.map(shot => shot.end - shot.start);
    const mean = lengths.reduce((sum, value) => sum + value, 0) / lengths.length;
    const deviation = Math.sqrt(lengths.reduce((sum, value) => sum + (value - mean) ** 2, 0) / lengths.length);
    if (deviation < .35) findings.push({ rule: 'monotone_pacing', category: 'static_hold', severity: 'note', start: 0, end: round(input.duration),
      observation: t(`${shots.length} 个镜头时长几乎相同（约 ${round(mean)} 秒），节奏单调。`, `All ${shots.length} shots last about ${round(mean)} s; the pacing is monotone.`),
      remedy: t('让信息卡更短、演示镜头更长，形成快慢交替。', 'Shorten information cards and lengthen demonstrations.') });
  }

  let run: Shot[] = [];
  const flush = () => {
    if (run.length >= 3) findings.push({ rule: 'repeated_material', category: 'material_gap', severity: 'note', start: round(run[0]!.start), end: round(run.at(-1)!.end),
      observation: t(`连续 ${run.length} 个镜头使用同一素材，不同观点缺少不同画面。`, `${run.length} consecutive shots reuse the same material.`),
      remedy: t('为后续镜头换用对应的截图或局部特写。', 'Use matching captures or close-ups for the later shots.') });
    run = [];
  };
  for (const shot of shots) {
    const key = shot.materials[0]?.path;
    if (key && run.length && run[0]!.materials[0]?.path === key) run.push(shot);
    else { flush(); if (key) run = [shot]; }
  }
  flush();
  return findings.sort((a, b) => a.start - b.start);
}

/** Builds structured hard-gate summary cards for the pending review surface; unmeasured gates stay explicit. */
export function evaluateDeliveryGates(input: {
  language: 'zh' | 'en';
  staticHoldRatio?: number;
  openingFrameOk?: boolean;
  loudness?: { integratedLufs: number; truePeakDb: number; targetLufs?: number; tolerance?: number; maxTruePeakDb?: number };
  ruleFindings: ReadonlyArray<{ rule?: string; severity: 'revise' | 'note' }>;
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:5';
}): RemotionDeliveryGate[] {
  const zh = input.language === 'zh';
  const t = (cn: string, en: string) => (zh ? cn : en);
  const gates: RemotionDeliveryGate[] = [];

  if (typeof input.staticHoldRatio === 'number') {
    const pct = Math.round(input.staticHoldRatio * 100);
    gates.push({
      id: 'static_ratio',
      label: t('画面静止占比', 'Static hold ratio'),
      status: input.staticHoldRatio <= maxStaticHoldRatio ? 'pass' : 'fail',
      measured: `${pct}%`,
      threshold: '≤ 30%'
    });
  } else {
    gates.push({
      id: 'static_ratio',
      label: t('画面静止占比', 'Static hold ratio'),
      status: 'unmeasured',
      measured: t('未检测', 'Unmeasured'),
      threshold: '≤ 30%'
    });
  }

  gates.push({
    id: 'opening_frame',
    label: t('首帧可见性', 'Opening frame'),
    status: typeof input.openingFrameOk === 'boolean' ? (input.openingFrameOk ? 'pass' : 'fail') : 'unmeasured',
    measured: typeof input.openingFrameOk === 'boolean'
      ? (input.openingFrameOk ? t('首帧正常', 'Visible') : t('首帧黑屏/空白', 'Blank/black'))
      : t('未检测', 'Unmeasured'),
    threshold: t('非黑屏/非空白', 'Non-blank frame 0')
  });

  if (input.loudness) {
    const target = input.loudness.targetLufs ?? -15;
    const tol = input.loudness.tolerance ?? 1.5;
    const maxPeak = input.loudness.maxTruePeakDb ?? -1;
    const ok = Math.abs(input.loudness.integratedLufs - target) <= tol && input.loudness.truePeakDb <= maxPeak;
    gates.push({
      id: 'loudness',
      label: t('成片响度', 'Loudness'),
      status: ok ? 'pass' : 'fail',
      measured: `${input.loudness.integratedLufs.toFixed(1)} LUFS / ${input.loudness.truePeakDb.toFixed(1)} dBTP`,
      threshold: `${target}±${tol} LUFS, ≤ ${maxPeak} dBTP`
    });
  } else {
    gates.push({
      id: 'loudness',
      label: t('成片响度', 'Loudness'),
      status: 'unmeasured',
      measured: t('未检测', 'Unmeasured'),
      threshold: '-15±1.5 LUFS, ≤ -1 dBTP'
    });
  }

  const safeZoneIssues = input.ruleFindings.filter(issue => issue.rule === 'safe_zone_intrusion').length;
  gates.push({
    id: 'safe_zone',
    label: input.aspectRatio === '9:16' ? t('9:16 安全区', '9:16 safe zone') : t('画面安全区', 'Safe zone'),
    status: safeZoneIssues === 0 ? 'pass' : 'fail',
    measured: safeZoneIssues === 0 ? t('无遮挡冲突', 'Clear') : t(`${safeZoneIssues} 处越界`, `${safeZoneIssues} intrusions`),
    threshold: t('0 处越界', '0 intrusions')
  });

  const pacingBlockers = input.ruleFindings.filter(
    issue => issue.severity === 'revise' && issue.rule !== 'safe_zone_intrusion' && issue.rule !== 'static_hold_ratio'
  ).length;
  gates.push({
    id: 'motion_pacing',
    label: t('动效与节奏', 'Motion & pacing'),
    status: pacingBlockers === 0 ? 'pass' : 'fail',
    measured: pacingBlockers === 0 ? t('无阻塞项', 'No blockers') : t(`${pacingBlockers} 处需修改`, `${pacingBlockers} blockers`),
    threshold: t('0 处阻塞', '0 blockers')
  });

  return gates;
}

/** Frame times for cut boundaries (just before and after each cut) and the longest caption. */
export function eventSampleTimes(input: { storyboard: readonly Shot[]; captions: readonly Caption[]; window: { start: number; end: number }; fps: number }) {
  const inside = (time: number) => time >= input.window.start && time < input.window.end;
  const offset = 2 / input.fps;
  const samples: Array<{ time: number; kind: 'before_cut' | 'after_cut' | 'longest_caption' }> = [];
  for (const shot of input.storyboard.slice(1)) {
    if (inside(shot.start - offset)) samples.push({ time: round(shot.start - offset), kind: 'before_cut' });
    if (inside(shot.start + offset)) samples.push({ time: round(shot.start + offset), kind: 'after_cut' });
  }
  const longest = input.captions.filter(cue => inside(cue.startMs / 1000))
    .sort((a, b) => Array.from(b.text).length - Array.from(a.text).length)[0];
  if (longest) samples.push({ time: round((longest.startMs + longest.endMs) / 2000), kind: 'longest_caption' });
  const seen = new Set<number>();
  return samples.sort((a, b) => a.time - b.time).filter(sample => {
    const frame = Math.round(sample.time * input.fps);
    if (seen.has(frame)) return false;
    seen.add(frame);
    return true;
  }).slice(0, 16);
}
