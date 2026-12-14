import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

type Timing = { start: number; end: number };
type Character = Timing & { text: string };
type Caption = Timing & { text: string; characters: Character[] };
type Section = { id: string; lines: string[] };

export type GithubNarration = {
  audio: string;
  timing: Timing[];
  provenance: {
    provider: 'elevenlabs';
    model: string;
    voiceName: string;
    providerRequestId: string | null;
    alignmentSource: 'provider';
  };
};

const wordSegmenter = new Intl.Segmenter('zh', { granularity: 'word' });
const spoken = /[\p{L}\p{N}]/u;
const punctuation = /[。！？；.!?;]$/u;
const milliseconds = (time: number) => Math.round(time * 1000);
const timecode = (time: number) => new Date(milliseconds(time)).toISOString().slice(11, 23).replace('.', ',');

function toSrt(cues: Array<Timing & { text: string }>) {
  return cues.map(({ start, end, text }, i) => [i + 1, timecode(start) + ' --> ' + timecode(end), text].join('\n')).join('\n\n') + '\n';
}

function captionCues(characters: Character[], audioEnd: number): Caption[] {
  const cues: Caption[] = [];
  let pending: Character[] = [];
  let width = 0;
  const flush = () => {
    const first = pending.find(char => spoken.test(char.text));
    const end = Math.min(pending.at(-1)?.end ?? 0, audioEnd);
    if (first && milliseconds(end) > milliseconds(first.start)) {
      cues.push({ start: first.start, end, text: pending.map(char => char.text).join('').trim(), characters: pending });
    }
    pending = [];
    width = 0;
  };
  let index = 0;
  for (const word of wordSegmenter.segment(characters.map(char => char.text).join(''))) {
    const length = [...word.segment].length;
    const token = characters.slice(index, index + length);
    index += length;
    const tokenWidth = token.reduce(
      (sum, char) => sum + (char.text.length === 1 && char.text.charCodeAt(0) <= 0x7f ? 0.58 : 1),
      0
    );
    if (width + tokenWidth > 22 && spoken.test(word.segment)) flush();
    pending.push(...token);
    width += tokenWidth;
    if (punctuation.test(word.segment)) flush();
  }
  flush();
  return cues;
}

export function buildGithubNarration(sections: Section[], voice: GithubNarration, duration: number) {
  const lines = sections.flatMap(section => section.lines);
  const text = lines.join(' ');
  const glyphs = [...text];
  if (!Number.isFinite(duration) || duration <= 0 || voice.provenance?.provider !== 'elevenlabs' ||
      voice.provenance.alignmentSource !== 'provider' || voice.timing?.length !== glyphs.length ||
      voice.timing.some(({ start, end }, i) => !Number.isFinite(start + end) || start < 0 || end < start ||
        (spoken.test(glyphs[i]) && end > duration) ||
        (i > 0 && (start < voice.timing[i - 1].start || end < voice.timing[i - 1].end)))) {
    throw new Error('ElevenLabs 逐字时间戳与锁定稿件或音轨长度不符。');
  }
  const characters = glyphs.map((text, i) => ({ ...voice.timing[i], text }));
  const anchors: Array<Timing & { text: string }> = [];
  const captions: Caption[] = [];
  let offset = 0;
  const scenes = sections.map(section => {
    const firstLine = anchors.length;
    for (const line of section.lines) {
      const count = [...line].length;
      const range = characters.slice(offset, offset + count);
      offset += count + 1;
      const first = range.find(char => spoken.test(char.text));
      const last = range.at(-1);
      const end = Math.min(last?.end ?? 0, duration);
      if (!first || milliseconds(end) <= milliseconds(first.start)) {
        throw new Error('ElevenLabs 时间戳缺少有效的口播段。');
      }
      anchors.push({ start: first.start, end, text: line });
      captions.push(...captionCues(range, duration));
    }
    return { id: section.id, start: anchors[firstLine].start, end: 0 };
  });
  if (!captions.length || captions[0].start > 1 || captions.some((cue, i) => i > 0 && milliseconds(cue.start) < milliseconds(captions[i - 1].end)) ||
      captions.map(cue => cue.text).join('').replace(/\s/gu, '') !== text.replace(/\s/gu, '')) {
    throw new Error('字幕无法完整覆盖锁定口播或存在时间重叠。');
  }
  scenes[0].start = 0;
  scenes.forEach((scene, i) => { scene.end = scenes[i + 1]?.start ?? duration; });
  return { timeline: { cues: scenes, audio_duration: duration, composition_duration: duration },
    captions, srt: toSrt(captions), motionSrt: toSrt(anchors),
    timing: { ...voice.provenance, text, duration, characters, cues: captions.map(({ start, end, text }) => ({ start, end, text })) } };
}

const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const timeArgument = (time: number) => Math.max(0, time).toFixed(3);

export async function addGithubCaptions(project: string, captions: Caption[]) {
  const path = join(project, 'index.html');
  const html = await readFile(path, 'utf8');
  const marker = '<audio data-hf-id="hf-narration"';
  const timelineMarker = 'window.__timelines.main = tl;';
  if (!html.includes(marker) || !html.includes(timelineMarker)) throw new Error('锁定的榜单模板缺少字幕挂载位置。');
  const commands: string[] = [];
  const bars = captions.map(({ start, end, characters }, i) => {
    const id = 'grid-caption-' + i;
    commands.push('tl.set("#' + id + '",{opacity:1},' + timeArgument(start) + ');');
    commands.push('tl.set("#' + id + '",{opacity:0},' + timeArgument(end) + ');');
    const spans = characters.map((character, j) => {
      const key = id + '-' + j;
      if (character.text.trim()) {
        commands.push('tl.set("#' + key + '",{color:"#91efe2"},' + timeArgument(character.start) + ');');
      }
      return '<span id="' + key + '">' + escapeHtml(character.text) + '</span>';
    }).join('');
    return '<div class="grid-caption" id="' + id + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zm12 0a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/></svg><span class="grid-caption-copy">' + spans + '</span></div>';
  }).join('');
  const css = '<style>.grid-caption{position:absolute;z-index:30;left:50%;bottom:84px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;max-width:944px;padding:10px 19px;border-radius:10px;background:#163b47;color:#fff;font:700 35px/1.32 "HF CJK",sans-serif;opacity:0;pointer-events:none}.grid-caption-copy{white-space:pre-wrap}.grid-caption svg{flex:0 0 24px;width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}</style>';
  await writeFile(path, html.replace('</head>', () => css + '</head>')
    .replace(marker, () => '<div data-layout-ignore="" aria-hidden="true">' + bars + '</div>' + marker)
    .replace(timelineMarker, () => commands.join('') + timelineMarker));
}
