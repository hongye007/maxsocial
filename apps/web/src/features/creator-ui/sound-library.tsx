'use client';

import { useEffect, useRef, useState } from 'react';
import { AudioLines, Pause, Play, Square } from 'lucide-react';
import {
  motionAssets,
  motionSoundCues,
  soundCueCatalog,
  soundDesignLoudness,
  soundMoodCatalog,
  type SoundCueCategory
} from '@maxsocial/shared';
import type { Media } from './asset-preview';

const cueCategoryLabels: Record<SoundCueCategory, readonly [string, string]> = {
  transition: ['转场', 'Transition'],
  focus: ['聚焦', 'Focus'],
  ui: ['交互', 'UI'],
  emphasis: ['强调', 'Emphasis']
};

export function SoundLibrary({
  zh,
  query = '',
  section = 'all',
  customAudioFiles = [],
  onPreviewCustom
}: {
  zh: boolean;
  query?: string;
  section?: string;
  customAudioFiles?: Media[];
  onPreviewCustom?: (file: Media) => void;
}) {
  const locale = zh ? 0 : 1;
  const text = (cn: string, en: string) => (zh ? cn : en);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  function togglePlay(id: string, src: string) {
    if (playingId === id && audioRef.current) {
      audioRef.current.pause();
      setPlayingId(null);
      setProgress(0);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const el = new Audio(src);
    audioRef.current = el;
    setPlayingId(id);
    setProgress(0);
    el.addEventListener('timeupdate', () => {
      if (el.duration && Number.isFinite(el.duration)) {
        setProgress(Math.min(1, el.currentTime / el.duration));
      }
    });
    el.addEventListener('ended', () => {
      setPlayingId((cur) => (cur === id ? null : cur));
      setProgress(0);
    });
    el.addEventListener('error', () => {
      setPlayingId((cur) => (cur === id ? null : cur));
      setProgress(0);
    });
    void el.play().catch(() => {
      setPlayingId((cur) => (cur === id ? null : cur));
    });
  }

  const q = query.trim().toLocaleLowerCase();
  const matches = (haystack: string) => !q || haystack.toLocaleLowerCase().includes(q);

  const moods =
    section === 'all' || section === 'bgm'
      ? soundMoodCatalog.filter((m) =>
          matches([m.id, ...m.name, ...m.description, ...m.matchedStyles].join(' '))
        )
      : [];

  const cues =
    section === 'all' || section === 'sfx'
      ? soundCueCatalog.filter((c) =>
          matches([c.id, ...c.name, ...c.description, ...cueCategoryLabels[c.category]].join(' '))
        )
      : [];

  const customAudios =
    section === 'all' || section === 'custom'
      ? customAudioFiles.filter((f) => matches(f.version.filename))
      : [];

  const motionsByCue = (cueId: string) =>
    motionAssets
      .filter((asset) => motionSoundCues[asset.id] === cueId)
      .map((asset) => asset.name[locale]);

  const totalShown = moods.length + cues.length + customAudios.length;

  if (totalShown === 0) {
    return (
      <p className="cw-empty">
        {text('没有匹配的声音资产，试试其他关键词或重置筛选。', 'No matching sound assets. Try another keyword or reset filters.')}
      </p>
    );
  }

  return (
    <section className="cw-motion-guide cw-sound-library" aria-label={text('声音库', 'Sound library')}>
      <p className="cw-asset-count" role="status">
        {text(
          `内置 ${soundMoodCatalog.length} 套免版权氛围配乐 + ${soundCueCatalog.length} 种动效拟音 · 自动人声闪避与 ${soundDesignLoudness.integratedLufs} LUFS 广播响度标准`,
          `${soundMoodCatalog.length} licence-free BGM beds + ${soundCueCatalog.length} motion SFX cues · Auto voice ducking & ${soundDesignLoudness.integratedLufs} LUFS broadcast loudness`
        )}
      </p>

      {moods.length > 0 && (
        <div className="cw-motion-group">
          <header className="cw-motion-group__header">
            <h2>{text('内置配乐（BGM）', 'Built-in BGM beds')}</h2>
            <span>{moods.length}</span>
          </header>
          <div className="cw-sound-grid">
            {moods.map((mood) => {
              const id = `bgm:${mood.id}`;
              const isPlaying = playingId === id;
              const styleTags = mood.matchedStyles[locale].split(/[、,，/]/).map(s => s.trim()).filter(Boolean);
              return (
                <article key={mood.id} className="cw-sound-card" data-playing={isPlaying || undefined}>
                  <div className="cw-sound-card__head">
                    <div className="cw-sound-card__title">
                      <strong>{mood.name[locale]}</strong>
                      <span className="cw-sound-card__meta">
                        <span>BGM</span>
                        <span>·</span>
                        <code>{mood.id}</code>
                      </span>
                    </div>
                    <button
                      type="button"
                      className="cw-sound-card__play"
                      data-playing={isPlaying || undefined}
                      onClick={() => togglePlay(id, mood.sample)}
                      aria-label={isPlaying ? text(`暂停试听：${mood.name[0]}`, `Pause ${mood.name[1]}`) : text(`试听配乐：${mood.name[0]}`, `Preview ${mood.name[1]}`)}
                      title={isPlaying ? text('暂停', 'Pause') : text('试听', 'Preview')}
                    >
                      {isPlaying ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
                    </button>
                  </div>
                  <p className="cw-sound-card__desc">{mood.description[locale]}</p>
                  {styleTags.length > 0 && (
                    <div className="cw-sound-card__tags" aria-label={text('适配样式', 'Matched styles')}>
                      {styleTags.slice(0, 3).map(tag => <span key={tag}>{tag}</span>)}
                    </div>
                  )}
                  <div className="cw-sound-card__bar" aria-hidden="true">
                    <i style={{ width: `${(isPlaying ? progress * 100 : 0).toFixed(1)}%` }} />
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {cues.length > 0 && (
        <div className="cw-motion-group">
          <header className="cw-motion-group__header">
            <h2>{text('动效拟音（SFX）', 'Motion SFX cues')}</h2>
            <span>{cues.length}</span>
          </header>
          <div className="cw-sound-grid">
            {cues.map((cue) => {
              const id = `sfx:${cue.id}`;
              const isPlaying = playingId === id;
              const boundMotions = motionsByCue(cue.id);
              const visibleTags = boundMotions.slice(0, 3);
              const extraCount = boundMotions.length - visibleTags.length;
              return (
                <article key={cue.id} className="cw-sound-card" data-playing={isPlaying || undefined}>
                  <div className="cw-sound-card__head">
                    <div className="cw-sound-card__title">
                      <strong>{cue.name[locale]}</strong>
                      <span className="cw-sound-card__meta">
                        <span>{cueCategoryLabels[cue.category][locale]}</span>
                        <span>·</span>
                        <code>{cue.id}</code>
                      </span>
                    </div>
                    <button
                      type="button"
                      className="cw-sound-card__play"
                      data-playing={isPlaying || undefined}
                      onClick={() => togglePlay(id, cue.sample)}
                      aria-label={isPlaying ? text(`停止试听：${cue.name[0]}`, `Stop ${cue.name[1]}`) : text(`试听音效：${cue.name[0]}`, `Preview ${cue.name[1]}`)}
                      title={isPlaying ? text('停止', 'Stop') : text('试听', 'Preview')}
                    >
                      {isPlaying ? <Square size={11} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
                    </button>
                  </div>
                  <p className="cw-sound-card__desc">{cue.description[locale]}</p>
                  {visibleTags.length > 0 && (
                    <div className="cw-sound-card__tags" aria-label={text('默认搭配动效', 'Bound motions')}>
                      {visibleTags.map(tag => <span key={tag}>{tag}</span>)}
                      {extraCount > 0 && <span className="cw-sound-card__tag-more">+{extraCount}</span>}
                    </div>
                  )}
                  <div className="cw-sound-card__bar" aria-hidden="true">
                    <i style={{ width: `${(isPlaying ? progress * 100 : 0).toFixed(1)}%` }} />
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {customAudios.length > 0 && (
        <div className="cw-motion-group">
          <header className="cw-motion-group__header">
            <h2>{text('工作区自传音频', 'Workspace custom audio')}</h2>
            <span>{customAudios.length}</span>
          </header>
          <div className="cw-sound-grid">
            {customAudios.map((file) => (
              <button
                key={file.id}
                type="button"
                className="cw-sound-card cw-sound-card--clickable"
                onClick={() => onPreviewCustom?.(file)}
              >
                <div className="cw-sound-card__head">
                  <div className="cw-sound-card__title">
                    <strong>{file.version.filename}</strong>
                    <span className="cw-sound-card__meta">
                      <span>{text('自传音频', 'Custom audio')}</span>
                    </span>
                  </div>
                  <span className="cw-sound-card__play" aria-hidden="true">
                    <AudioLines size={13} />
                  </span>
                </div>
                <p className="cw-sound-card__desc">
                  {text('工作区已上传音频，可在项目配乐中选择使用。', 'Uploaded workspace audio; selectable as custom BGM in projects.')}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
