'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle, Mic, Square } from 'lucide-react';
import { apiRequest } from '../../lib/api/client';

const maxRecordingSeconds = 180;
const waveBarCount = 20;
const idleWaveLevels = Array.from({ length: waveBarCount }, () => 0.16);

export type VoicePhase = 'idle' | 'recording' | 'transcribing';

function pickAudioMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
  return [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus'
  ].find(candidate => MediaRecorder.isTypeSupported(candidate)) ?? '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('audio_read_failed'));
    reader.readAsDataURL(blob);
  });
}

function formatDuration(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function transcriptionErrorMessage(reason: string, zh: boolean) {
  if (reason === 'missing_key') {
    return zh
      ? '尚未配置语音转写密钥，请前往「设置 → 创作能力 → 语音转写」配置 ElevenLabs 密钥。'
      : 'Voice transcription is not configured. Add an ElevenLabs key in Settings → Creation → Transcription.';
  }
  if (reason === 'elevenlabs_missing_permissions' || reason === 'http_403') {
    return zh
      ? 'ElevenLabs 密钥缺少语音转写（Speech to Text）权限，请在 ElevenLabs 控制台开启后重试。'
      : 'Your ElevenLabs key is missing Speech to Text permission. Enable it in ElevenLabs and try again.';
  }
  if (reason === 'elevenlabs_invalid_api_key' || reason === 'http_401') {
    return zh
      ? 'ElevenLabs 密钥无效，请在「设置 → 创作能力 → 语音转写」核对后重试。'
      : 'Your ElevenLabs API key is invalid. Check it in Settings → Creation → Transcription.';
  }
  if (reason === 'audio_too_large') {
    return zh ? '录音文件过大，请缩短单次录音时长。' : 'Recording is too large. Keep each recording shorter.';
  }
  if (reason === 'http_429') {
    return zh ? '转写请求过于频繁或额度不足，请稍后重试。' : 'Transcription rate limit or quota reached. Try again later.';
  }
  if (reason === 'unsupported_provider') {
    return zh ? '当前配置的转写服务商暂不支持。' : 'The configured transcription provider is not supported.';
  }
  return zh ? '语音转写失败，请检查网络与转写配置后重试。' : 'Voice transcription failed. Check your network and transcription settings.';
}

export function useVoiceTranscription({
  workspaceId,
  zh,
  onTranscript,
  onError
}: {
  workspaceId: string;
  zh: boolean;
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
}) {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>(idleWaveLevels);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const peakLevelRef = useRef(0);
  const recordingStartRef = useRef(0);
  const mountedRef = useRef(true);
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);
  onTranscriptRef.current = onTranscript;
  onErrorRef.current = onError;

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setLevels(idleWaveLevels);
  }, []);

  const stopTracks = useCallback(() => {
    stopAudioMeter();
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  }, [stopAudioMeter]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (audioCtxRef.current) void audioCtxRef.current.close().catch(() => undefined);
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      recorderRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = window.setInterval(() => {
      setElapsed(prev => {
        const next = prev + 1;
        if (next >= maxRecordingSeconds) {
          recorderRef.current?.stop();
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const startAudioMeter = useCallback((stream: MediaStream) => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount);
      let lastUpdate = 0;

      const sample = (now: number) => {
        if (!mountedRef.current || !audioCtxRef.current) return;
        if (now - lastUpdate >= 55) {
          lastUpdate = now;
          analyser.getByteFrequencyData(bins);
          const next: number[] = [];
          const step = Math.max(1, Math.floor(bins.length / waveBarCount));
          for (let i = 0; i < waveBarCount; i += 1) {
            const binValue = bins[Math.min(bins.length - 1, i * step)] ?? 0;
            if (binValue > peakLevelRef.current) peakLevelRef.current = binValue;
            const normalized = Math.min(1, Math.max(0.16, (binValue / 255) * 1.35 + 0.14));
            next.push(normalized);
          }
          setLevels(next);
        }
        rafRef.current = window.requestAnimationFrame(sample);
      };
      rafRef.current = window.requestAnimationFrame(sample);
    } catch {
      // Fall back silently to static baseline bars if AudioContext is unavailable.
    }
  }, []);

  const startRecording = useCallback(async () => {
    if (!workspaceId) return;
    onErrorRef.current?.('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onErrorRef.current?.(zh ? '当前浏览器不支持录音功能。' : 'Audio recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = pickAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        stopTracks();
        recorderRef.current = null;
        if (!mountedRef.current) return;
        setPhase('idle');
        setElapsed(0);
        onErrorRef.current?.(zh ? '录音中断，请重试。' : 'Recording interrupted. Please try again.');
      };

      recorder.onstop = () => {
        const chunks = chunksRef.current;
        chunksRef.current = [];
        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        stopTracks();
        recorderRef.current = null;
        if (!mountedRef.current) return;
        const blob = new Blob(chunks, { type: finalType });
        if (blob.size === 0) {
          setPhase('idle');
          setElapsed(0);
          onErrorRef.current?.(zh ? '没有录到有效音频，请再试一次。' : 'No audio captured. Please try again.');
          return;
        }
        setPhase('transcribing');
        void blobToBase64(blob)
          .then(audioBase64 =>
            apiRequest<{ text: string }>(`/workspaces/${workspaceId}/creation-channels/transcription/transcribe`, {
              method: 'POST',
              body: { audioBase64, contentType: finalType },
              timeoutMs: 60000
            })
          )
          .then(result => {
            if (!mountedRef.current) return;
            const transcript = result.text?.trim() ?? '';
            if (transcript) {
              onTranscriptRef.current(transcript);
            } else {
              const durationMs = Date.now() - recordingStartRef.current;
              const isSilentMic = durationMs >= 800 && peakLevelRef.current < 3;
              onErrorRef.current?.(
                isSilentMic
                  ? (zh
                      ? '未检测到麦克风声音输入，请检查系统麦克风权限（设置 → 隐私与安全性 → 麦克风）并确保桌面端已更新到最新版本。'
                      : 'No microphone audio signal detected. Check macOS Microphone permissions and ensure the desktop app is up to date.')
                  : (zh ? '没有识别到语音内容，请再试一次。' : 'No speech detected. Please try again.')
              );
            }
          })
          .catch(error => {
            if (!mountedRef.current) return;
            const reason = error instanceof Error ? error.message : String(error);
            onErrorRef.current?.(transcriptionErrorMessage(reason, zh));
          })
          .finally(() => {
            if (!mountedRef.current) return;
            setPhase('idle');
            setElapsed(0);
          });
      };

      peakLevelRef.current = 0;
      recordingStartRef.current = Date.now();
      recorder.start();
      startAudioMeter(stream);
      setElapsed(0);
      setPhase('recording');
    } catch (error) {
      stopTracks();
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        onErrorRef.current?.(zh ? '麦克风权限被拒绝，请在浏览器中允许访问麦克风。' : 'Microphone permission denied. Allow microphone access in your browser.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        onErrorRef.current?.(zh ? '未检测到可用的麦克风设备。' : 'No microphone device found.');
      } else {
        onErrorRef.current?.(zh ? '无法启动麦克风录音，请检查设备后重试。' : 'Could not start microphone recording. Check your device and try again.');
      }
    }
  }, [workspaceId, zh, startAudioMeter, stopTracks]);

  const toggle = useCallback(() => {
    if (phase === 'recording') {
      recorderRef.current?.stop();
    } else if (phase === 'idle') {
      void startRecording();
    }
  }, [phase, startRecording]);

  return { phase, elapsed, levels, toggle, isBusy: phase !== 'idle' };
}

export function VoiceWaveformBar({
  phase,
  elapsed,
  levels,
  zh
}: {
  phase: VoicePhase;
  elapsed: number;
  levels: number[];
  zh: boolean;
}) {
  if (phase === 'transcribing') {
    return (
      <div className="cw-conversation-voice-wave is-transcribing" role="status" aria-live="polite">
        <LoaderCircle className="cw-conversation-voice__spinner" aria-hidden="true" />
        <span className="cw-conversation-voice-wave__status">
          {zh ? '正在转写并整理…' : 'Transcribing & polishing…'}
        </span>
      </div>
    );
  }
  return (
    <div className="cw-conversation-voice-wave is-recording" role="status" aria-live="polite" aria-label={zh ? '正在录音' : 'Recording audio'}>
      <span className="cw-conversation-voice-wave__dot" aria-hidden="true" />
      <span className="cw-conversation-voice-wave__bars" aria-hidden="true">
        {levels.map((level, index) => (
          <span
            key={index}
            className="cw-conversation-voice-wave__bar"
            style={{ transform: `scaleY(${level.toFixed(2)})` }}
          />
        ))}
      </span>
      <span className="cw-conversation-voice-wave__timer">{formatDuration(elapsed)}</span>
    </div>
  );
}

export function VoiceToggleButton({
  phase,
  disabled,
  zh,
  onClick,
  className = 'cw-conversation-voice'
}: {
  phase: VoicePhase;
  disabled?: boolean;
  zh: boolean;
  onClick: () => void;
  className?: string;
}) {
  const label = phase === 'recording'
    ? (zh ? '停止录音并转写' : 'Stop recording and transcribe')
    : phase === 'transcribing'
      ? (zh ? '正在转写语音…' : 'Transcribing voice…')
      : (zh ? '语音输入' : 'Voice input');

  return (
    <button
      type="button"
      className={`${className}${phase === 'recording' ? ' is-recording' : ''}${phase === 'transcribing' ? ' is-transcribing' : ''}`}
      aria-label={label}
      aria-pressed={phase === 'recording'}
      aria-busy={phase === 'transcribing'}
      title={label}
      disabled={disabled || phase === 'transcribing'}
      onClick={onClick}
    >
      {phase === 'recording' ? (
        <Square aria-hidden="true" />
      ) : phase === 'transcribing' ? (
        <LoaderCircle className="cw-conversation-voice__spinner" aria-hidden="true" />
      ) : (
        <Mic aria-hidden="true" />
      )}
    </button>
  );
}

export function VoiceInputButton({
  workspaceId,
  zh,
  disabled,
  onTranscript,
  onError,
  onPhaseChange,
  className = 'cw-conversation-voice'
}: {
  workspaceId: string;
  zh: boolean;
  disabled?: boolean;
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
  onPhaseChange?: (phase: VoicePhase) => void;
  className?: string;
}) {
  const voice = useVoiceTranscription({ workspaceId, zh, onTranscript, onError });
  useEffect(() => { onPhaseChange?.(voice.phase); }, [voice.phase, onPhaseChange]);
  return (
    <VoiceToggleButton
      phase={voice.phase}
      disabled={disabled || !workspaceId}
      zh={zh}
      onClick={voice.toggle}
      className={className}
    />
  );
}
