/**
 * MaxSocial HTML Motion Runtime v2 (Pure MIT, Zero External Dependencies)
 *
 * Deterministic time-scrubbed 6-layer stage engine:
 *   1. MediaLayer (full-bleed video/image, NO pointless whole-image zoom)
 *   2. CameraLayer (2.5D perspective + smooth scene transitions)
 *   3. VisualLayer (custom scene renderers + built-in live data/waveform/compression helpers)
 *   4. StepHudLayer (zero-lag top progress rail + step pills)
 *   5. PresenterLayer ('none' | 'cartoon-ip' | 'digital-human')
 *   6. CaptionLayer (zero trailing punctuation + balanced anti-orphan line wrap)
 *
 * Exposes window.MAXSOCIAL_PLAYER = { width, height, fps, duration, ready, seek(t) }.
 */
(function (global) {
  'use strict';

  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const easeInOutCubic = (x) => {
    const t = clamp(x);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };
  const easeOutBack = (x) => {
    const t = clamp(x);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };
  /** Deterministic critically/underdamped spring curve (0..1 over ~0.55s). */
  const springAt = (sec, delay = 0, stiffness = 170, damping = 15) => {
    const t = Math.max(0, sec - delay);
    if (t <= 0) return 0;
    const w0 = Math.sqrt(stiffness);
    const zeta = damping / (2 * w0);
    if (zeta < 1) {
      const wd = w0 * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
    }
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  };
  const progress = (sec, start, dur, ease = easeOutCubic) => ease(clamp((sec - start) / Math.max(0.001, dur)));
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cleanCaption = (s) => String(s ?? '').trim().replace(/[，,、。；;]+$/u, '');

  function isLightHex(hex) {
    if (!hex || !hex.startsWith('#') || hex.length < 7) return false;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 140;
  }

  async function seekVideoElement(video, targetSec) {
    if (!video || typeof targetSec !== 'number' || !Number.isFinite(targetSec)) return;
    if (video.readyState < 1) {
      await new Promise((resolve) => {
        const done = () => { video.removeEventListener('loadedmetadata', done); video.removeEventListener('error', done); resolve(); };
        video.addEventListener('loadedmetadata', done, { once: true });
        video.addEventListener('error', done, { once: true });
        setTimeout(done, 1200);
      });
    }
    const dur = Number.isFinite(video.duration) && video.duration > 0.05 ? video.duration : 0;
    const clamped = dur > 0 ? (targetSec % dur + dur) % dur : Math.max(0, targetSec);
    if (Math.abs((video.currentTime || 0) - clamped) < 0.008 && video.readyState >= 2) return;
    await new Promise((resolve) => {
      const done = () => { video.removeEventListener('seeked', done); video.removeEventListener('error', done); resolve(); };
      video.addEventListener('seeked', done, { once: true });
      video.addEventListener('error', done, { once: true });
      setTimeout(done, 800);
      try { video.currentTime = clamped; } catch { done(); }
    });
  }

  function applyThemeTokens(root, theme, width, height) {
    const c = theme?.color ?? {};
    root.style.setProperty('--ms-w', width + 'px');
    root.style.setProperty('--ms-h', height + 'px');
    root.style.setProperty('--ms-ground', c.ground ?? '#0E1015');
    root.style.setProperty('--ms-paper', c.paper ?? '#181C24');
    root.style.setProperty('--ms-ink', c.ink ?? '#F4F1EA');
    root.style.setProperty('--ms-muted', c.muted ?? '#9599A6');
    root.style.setProperty('--ms-line', c.line ?? '#262B38');
    root.style.setProperty('--ms-accent', c.accent ?? '#F2C14E');
    root.style.setProperty('--ms-accent-soft', c.accentSoft ?? '#2A220D');
    root.style.setProperty('--ms-on-accent', c.onAccent ?? '#050608');
    root.style.setProperty('--ms-caption-ink', c.captionInk ?? c.ink ?? '#F4F1EA');
    if (theme?.font?.display) root.style.setProperty('--ms-font-display', theme.font.display);
    if (theme?.font?.body) root.style.setProperty('--ms-font-body', theme.font.body);
  }

  /**
   * Boots a deterministic 6-layer MaxSocial HTML film.
   * config = {
   *   width, height, fps, duration, title, theme,
   *   stepTabs?: [{ code, label }],
   *   presenter?: { mode: 'none' | 'cartoon-ip' | 'digital-human', name?, position?, frames?: { idle, talk, blink?, emphasize? }, imageSrc?, videoSrc? },
   *   captions?: [{ start, end, text, highlight? }],
   *   scenes: [{ id, start, end, darkCaption?, transition?: 'slide'|'zoom'|'fade', render(ctx) => htmlString }]
   * }
   */
  function createFilm(config) {
    const width = config.width ?? 1080;
    const height = config.height ?? 1920;
    const fps = config.fps ?? 30;
    const duration = config.duration ?? 12;
    const theme = config.theme ?? {};
    const scenes = config.scenes ?? [];
    const captions = config.captions ?? [];
    const stepTabs = config.stepTabs ?? [];
    const presenter = config.presenter ?? { mode: 'none' };
    const defaultDarkCaption = !isLightHex(theme?.color?.ground ?? '#0E1015');

    document.body.innerHTML = [
      '<div id="ms-stage">',
      '  <div class="ms-backdrop ' + esc(theme.backdrop || 'grid') + '"></div>',
      '  <div class="ms-progress-rail"><div id="ms-progress-fill" class="ms-progress-fill"></div></div>',
      '  <div id="ms-hud"></div>',
      '  <div id="ms-camera"><div id="ms-scene"></div></div>',
      '  <div id="ms-presenter"></div>',
      '  <div id="ms-caption"></div>',
      '</div>'
    ].join('\n');

    const stage = document.getElementById('ms-stage');
    const fillEl = document.getElementById('ms-progress-fill');
    const hudEl = document.getElementById('ms-hud');
    const sceneEl = document.getElementById('ms-scene');
    const presenterEl = document.getElementById('ms-presenter');
    const captionEl = document.getElementById('ms-caption');

    applyThemeTokens(stage, theme, width, height);

    const params = new URLSearchParams(location.search);
    const isClean = params.get('clean') === '1';
    const isCleanPlate = params.get('clean_plate') === '1';
    if (isCleanPlate) {
      const rail = stage.querySelector('.ms-progress-rail');
      if (rail) rail.style.display = 'none';
      hudEl.style.display = 'none';
      captionEl.style.display = 'none';
    }
    function fit() {
      if (isClean) { stage.style.transform = 'none'; return; }
      const s = Math.min(window.innerWidth / width, window.innerHeight / height);
      stage.style.transform = 'scale(' + s.toFixed(4) + ')';
    }
    window.addEventListener('resize', fit);
    fit();

    async function seek(tRaw) {
      const t = Math.max(0, Math.min(duration, Number(tRaw) || 0));
      // Zero-lag exact boundary matching (using tiny epsilon to avoid float edge drift)
      let activeIdx = scenes.findIndex((s) => t >= s.start - 1e-4 && t < s.end - 1e-4);
      if (activeIdx < 0) activeIdx = Math.max(0, scenes.length - 1);
      const scene = scenes[activeIdx];

      // 1. Progress rail + Step HUD (omitted in clean_plate mode)
      if (!isCleanPlate) {
        fillEl.style.width = ((t / Math.max(0.01, duration)) * 100).toFixed(2) + '%';
        const sceneOnDark = scene?.darkCaption !== undefined ? scene.darkCaption : defaultDarkCaption;
        hudEl.className = sceneOnDark ? '' : 'on-light';
        if (stepTabs.length) {
          const tabsHtml = stepTabs.map((tab, i) => {
            const cls = i === activeIdx ? 'ms-hud-tab active' : (i < activeIdx ? 'ms-hud-tab done' : 'ms-hud-tab');
            return '<span class="' + cls + '"><span>' + esc(tab.code) + '</span><span>' + esc(tab.label) + '</span></span>';
          }).join('');
          hudEl.innerHTML = '<span class="ms-hud-brand">' + esc(config.title || '') + '</span><div class="ms-hud-tabs">' + tabsHtml + '</div>';
        } else {
          hudEl.innerHTML = '';
        }
      }

      // 2. Scene render + smooth spatial transition (eliminates jarring hard cuts)
      if (scene) {
        const local = Math.max(0, t - scene.start);
        const len = Math.max(0.1, scene.end - scene.start);
        const p = clamp(local / len);
        const enter = springAt(local, 0, 190, 18);
        const tr = scene.transition ?? 'slide';
        if (tr === 'slide') {
          sceneEl.style.transform = 'translate3d(0,' + ((1 - enter) * 34).toFixed(1) + 'px,0)';
          sceneEl.style.opacity = String(Math.min(1, 0.35 + enter * 0.65));
        } else if (tr === 'zoom') {
          sceneEl.style.transform = 'scale(' + (0.94 + enter * 0.06).toFixed(4) + ')';
          sceneEl.style.opacity = String(Math.min(1, 0.35 + enter * 0.65));
        } else {
          sceneEl.style.transform = 'none';
          sceneEl.style.opacity = '1';
        }
        sceneEl.innerHTML = scene.render({ t, local, len, p, fps, width, height, theme, utils: MaxSocial.utils, helpers: MaxSocial.helpers, voiceEnvelope: config.voiceEnvelope || [] });
        const sceneVideos = sceneEl.querySelectorAll('video[data-ms-video]');
        for (const vid of sceneVideos) {
          const explicit = Number(vid.getAttribute('data-ms-time'));
          const offset = Number(vid.getAttribute('data-ms-offset') || 0);
          const rate = Number(vid.getAttribute('data-ms-rate') || 1) || 1;
          await seekVideoElement(vid, Number.isFinite(explicit) ? explicit : Math.max(0, (local + offset) * rate));
        }
      }

      // 3. Caption Layer (zero trailing weak punctuation + anti-orphan balanced wrap; hidden in clean_plate mode)
      const cue = captions.find((c) => t >= c.start - 1e-4 && t < c.end - 1e-4) || (t >= duration - 0.05 ? captions[captions.length - 1] : null);
      if (cue && !isCleanPlate) {
        const cleaned = cleanCaption(cue.text);
        const html = cue.highlight && cleaned.includes(cue.highlight)
          ? esc(cleaned).replace(esc(cue.highlight), '<mark>' + esc(cue.highlight) + '</mark>')
          : esc(cleaned);
        const onDark = scene?.darkCaption !== undefined ? scene.darkCaption : defaultDarkCaption;
        captionEl.innerHTML = '<div class="ms-caption-text' + (onDark ? ' on-dark' : '') + '">' + html + '</div>';
      } else {
        captionEl.innerHTML = '';
      }

      // 4. Unified 3-Mode PresenterLayer (strictly above captions, reactive to speech)
      const showHere = scene?.hidePresenter ? false : (presenter.mode && presenter.mode !== 'none');
      if (showHere) {
        presenterEl.style.display = 'flex';
        presenterEl.className = presenter.position === 'bottom-right' ? 'pos-right' : 'pos-left';
        const isSpeaking = Boolean(cue);
        const localShot = scene ? Math.max(0, t - scene.start) : 0;
        const isEmphasize = localShot < 0.7;
        const talkOpen = isSpeaking && (Math.floor(t * 7) % 2 === 0);
        const bobY = isSpeaking ? Math.sin(t * 9) * 4.5 : Math.sin(t * 2.5) * 1.5;
        const tilt = isEmphasize ? -3.2 : (isSpeaking ? Math.sin(t * 4) * 2.0 : 0);

        if (presenter.mode === 'video-loop' || presenter.mode === 'digital-human') {
          const emotion = scene?.presenterEmotion || 'idle';
          const clipSrc = (presenter.clips && (presenter.clips[emotion] || presenter.clips.idle)) || presenter.videoSrc;
          if (clipSrc) {
            let vid = presenterEl.querySelector('video[data-ms-presenter-video]');
            if (!vid || vid.getAttribute('data-src') !== clipSrc) {
              presenterEl.innerHTML = '<div class="ms-ip-cutout" style="overflow:hidden;border-radius:20px;box-shadow:0 18px 44px rgba(0,0,0,0.28);">'
                + '<video data-ms-presenter-video data-src="' + esc(clipSrc) + '" src="' + esc(clipSrc) + '" muted playsinline preload="auto" style="width:100%;height:100%;object-fit:cover;display:block;"></video></div>'
                + (presenter.name ? '<div class="ms-ip-badge">' + esc(presenter.name) + '</div>' : '');
              vid = presenterEl.querySelector('video[data-ms-presenter-video]');
            }
            if (vid) await seekVideoElement(vid, t);
          }
        } else if (presenter.mode === 'cartoon-ip') {
          const imgSrc = presenter.frames
            ? (isEmphasize && presenter.frames.emphasize ? presenter.frames.emphasize : talkOpen ? presenter.frames.talk : presenter.frames.idle)
            : presenter.imageSrc;
          if (imgSrc) {
            const pulseScale = isSpeaking ? (1 + 0.038 * Math.abs(Math.sin(t * 10))) : 1;
            const ringPx = isSpeaking ? (6 + 10 * Math.abs(Math.sin(t * 9))).toFixed(1) : '0';
            const ringAlpha = isSpeaking ? (0.22 + 0.36 * Math.abs(Math.sin(t * 9))).toFixed(2) : '0';
            presenterEl.innerHTML = '<div class="ms-ip-cutout" style="transform:translate3d(0,' + bobY.toFixed(1) + 'px,0) rotate(' + tilt.toFixed(2) + 'deg) scale(' + pulseScale.toFixed(3) + ');box-shadow:0 0 0 ' + ringPx + 'px rgba(245,194,73,' + ringAlpha + '),0 18px 44px rgba(0,0,0,0.28);">'
              + '<img src="' + esc(imgSrc) + '" alt="IP"/></div>'
              + (presenter.name ? '<div class="ms-ip-badge">' + esc(presenter.name) + '</div>' : '');
          }
        }
      } else {
        presenterEl.style.display = 'none';
      }
    }

    let cur = 0;
    let playing = !isClean;
    let lastTs = null;
    function tick(ts) {
      if (playing) {
        if (lastTs !== null) {
          cur += Math.min(0.1, (ts - lastTs) / 1000);
          if (cur >= duration) cur = 0;
        }
        lastTs = ts;
        void seek(cur);
      }
      requestAnimationFrame(tick);
    }

    global.MAXSOCIAL_PLAYER = {
      width, height, fps, duration, ready: true,
      async seek(t) { playing = false; cur = t; await seek(t); }
    };
    global.renderAt = global.MAXSOCIAL_PLAYER.seek;
    void seek(0);
    if (!isClean) requestAnimationFrame(tick);
  }

  /** Built-in Live Visual Helpers (semantic animation — never static PPT boxes!) */
  function renderWaveform(local, barCount = 28, accent = 'var(--ms-accent)', muted = 'var(--ms-line)') {
    const playhead = clamp(local / 2.6);
    const activeBars = Math.floor(playhead * barCount);
    let bars = '';
    for (let i = 0; i < barCount; i++) {
      const h = Math.round(22 + 54 * Math.abs(Math.sin(i * 0.72 + 0.5) * Math.cos(i * 0.31)));
      const pulse = i === activeBars ? 1.25 : 1.0;
      const color = i <= activeBars ? accent : muted;
      bars += '<span style="display:inline-block;width:14px;height:' + Math.round(h * pulse) + 'px;border-radius:99px;background:' + color + ';"></span>';
    }
    return '<div style="display:flex;align-items:center;justify-content:space-between;height:110px;padding:0 8px;">' + bars + '</div>';
  }

  /** Real-time audio-envelope equalizer bars driven by production-input.json voiceEnvelope (30fps). */
  function voiceEqualizer(t, envelope = [], opts = {}) {
    const barCount = opts.barCount ?? 18;
    const color = opts.color ?? 'var(--ms-accent)';
    const height = opts.height ?? 56;
    const fps = opts.fps ?? 30;
    const frame = Math.max(0, Math.floor(t * fps));
    const hasEnv = Array.isArray(envelope) && envelope.length > 0;
    let bars = '';
    for (let i = 0; i < barCount; i++) {
      const sample = hasEnv ? (envelope[Math.min(envelope.length - 1, Math.max(0, frame - Math.floor(barCount / 2) + i))] ?? 0.15) : (0.25 + 0.55 * Math.abs(Math.sin(t * 7 + i * 0.65)));
      const shape = 0.55 + 0.45 * Math.sin((i / Math.max(1, barCount - 1)) * Math.PI);
      const h = Math.max(6, Math.round(height * clamp(sample * shape * 1.15, 0.12, 1)));
      bars += '<span style="display:inline-block;width:6px;height:' + h + 'px;border-radius:99px;background:' + color + ';opacity:' + (0.45 + 0.55 * clamp(sample)).toFixed(2) + ';"></span>';
    }
    return '<div style="display:inline-flex;align-items:center;gap:5px;height:' + height + 'px;">' + bars + '</div>';
  }

  /** Hand-drawn SVG wavy underline driven by 0..1 progress. */
  function sketchUnderline(p, opts = {}) {
    const w = opts.width ?? 260;
    const color = opts.color ?? '#E11D48';
    const sw = opts.strokeWidth ?? 6;
    const prog = clamp(p);
    const len = w * 1.15;
    const dash = (len * (1 - prog)).toFixed(1);
    const mid = Math.round(w / 2);
    return '<svg width="' + w + '" height="18" viewBox="0 0 ' + w + ' 18" fill="none" style="display:block;overflow:visible;">'
      + '<path d="M2 12 Q ' + Math.round(w * 0.25) + ' 3, ' + mid + ' 10 T ' + (w - 2) + ' 9" stroke="' + esc(color) + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + len.toFixed(1) + '" stroke-dashoffset="' + dash + '"/>'
      + '</svg>';
  }

  /** Hand-drawn two-stroke SVG cross (ideal for exclusion/rejection beats). */
  function sketchCross(p, opts = {}) {
    const size = opts.size ?? 96;
    const color = opts.color ?? '#DC2626';
    const sw = opts.strokeWidth ?? 9;
    const p1 = clamp(p * 2);
    const p2 = clamp(p * 2 - 1);
    const len = size * 1.45;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" fill="none" style="display:block;overflow:visible;">'
      + '<path d="M12 14 Q ' + Math.round(size * 0.52) + ' ' + Math.round(size * 0.48) + ', ' + (size - 12) + ' ' + (size - 14) + '" stroke="' + esc(color) + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + len.toFixed(1) + '" stroke-dashoffset="' + (len * (1 - p1)).toFixed(1) + '"/>'
      + '<path d="M' + (size - 14) + ' 12 Q ' + Math.round(size * 0.48) + ' ' + Math.round(size * 0.52) + ', 14 ' + (size - 12) + '" stroke="' + esc(color) + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + len.toFixed(1) + '" stroke-dashoffset="' + (len * (1 - p2)).toFixed(1) + '"/>'
      + '</svg>';
  }

  /** Hand-drawn organic oval highlight circle driven by 0..1 progress. */
  function sketchCircle(p, opts = {}) {
    const w = opts.width ?? 220;
    const h = opts.height ?? 92;
    const color = opts.color ?? '#D97706';
    const sw = opts.strokeWidth ?? 5;
    const rx = (w - 14) / 2;
    const ry = (h - 14) / 2;
    const len = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" fill="none" style="display:block;overflow:visible;">'
      + '<ellipse cx="' + (w / 2) + '" cy="' + (h / 2) + '" rx="' + rx.toFixed(1) + '" ry="' + ry.toFixed(1) + '" stroke="' + esc(color) + '" stroke-width="' + sw + '" stroke-linecap="round" transform="rotate(-2 ' + (w / 2) + ' ' + (h / 2) + ')" stroke-dasharray="' + len.toFixed(1) + '" stroke-dashoffset="' + (len * (1 - clamp(p))).toFixed(1) + '"/>'
      + '</svg>';
  }

  /** Hand-drawn curved arrow (ideal for comparison / overtaking / detour beats). */
  function sketchArrow(p, opts = {}) {
    const w = opts.width ?? 200;
    const h = opts.height ?? 90;
    const color = opts.color ?? '#059669';
    const sw = opts.strokeWidth ?? 6;
    const prog = clamp(p);
    const len = w * 1.4;
    const headOpacity = prog > 0.78 ? clamp((prog - 0.78) / 0.22) : 0;
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" fill="none" style="display:block;overflow:visible;">'
      + '<path d="M10 ' + (h - 16) + ' Q ' + Math.round(w * 0.45) + ' ' + Math.round(h * 0.12) + ', ' + (w - 18) + ' 22" stroke="' + esc(color) + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + len.toFixed(1) + '" stroke-dashoffset="' + (len * (1 - prog)).toFixed(1) + '"/>'
      + '<path d="M' + (w - 34) + ' 14 L' + (w - 14) + ' 21 L' + (w - 28) + ' 38" stroke="' + esc(color) + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round" opacity="' + headOpacity.toFixed(2) + '"/>'
      + '</svg>';
  }

  /** Smooth highlighter marker sweep behind key text (zero text occlusion). */
  function highlighterSweep(text, p, opts = {}) {
    const bg = opts.bgColor ?? 'rgba(250, 204, 21, 0.55)';
    const color = opts.textColor ?? 'inherit';
    const pct = Math.round(clamp(p) * 100);
    return '<span style="position:relative;display:inline-block;padding:0 8px;color:' + esc(color) + ';background:linear-gradient(90deg,' + bg + ' 0%,' + bg + ' ' + pct + '%,transparent ' + pct + '%,transparent 100%);border-radius:6px;">' + esc(text) + '</span>';
  }

  /** Physics-spring editorial stamp badge (with deterministic scale slam). */
  function stampBadge(text, local, opts = {}) {
    const delay = opts.delay ?? 0.15;
    const color = opts.color ?? '#DC2626';
    const rotate = opts.rotate ?? -7;
    const sp = springAt(local, delay, 260, 14);
    if (local < delay) return '';
    const scale = lerp(2.1, 1.0, clamp(sp, 0, 1.15));
    const opacity = clamp((local - delay) / 0.08);
    return '<div style="display:inline-block;padding:10px 24px;border:5px solid ' + esc(color) + ';border-radius:10px;color:' + esc(color) + ';font-weight:900;font-size:32px;letter-spacing:0.06em;transform:rotate(' + rotate + 'deg) scale(' + scale.toFixed(3) + ');opacity:' + opacity.toFixed(2) + ';box-shadow:0 6px 20px rgba(0,0,0,0.12);">' + esc(text) + '</div>';
  }

  /** Deterministic damped camera micro-shake CSS transform string (lasts ~0.35s from delay). */
  function cameraShake(local, delay = 0, intensity = 7) {
    const dt = local - delay;
    if (dt < 0 || dt > 0.36) return '';
    const decay = Math.exp(-dt * 11);
    const dx = Math.sin(dt * 85) * intensity * decay;
    const dy = Math.cos(dt * 67) * intensity * 0.7 * decay;
    return 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0)';
  }

  /** Deterministic vector sparkle/confetti celebration burst (pure MIT SVG, zero external JSON/CDN). */
  function sparkleBurst(local, delay = 0, opts = {}) {
    const dt = local - delay;
    if (dt < 0 || dt > 1.1) return '';
    const size = opts.size ?? 140;
    const colors = opts.colors ?? ['#F59E0B', '#10B981', '#EC4899', '#3B82F6', '#F97316'];
    const p = clamp(dt / 0.85);
    const alpha = p < 0.7 ? 1 : clamp(1 - (p - 0.7) / 0.3);
    const cx = size / 2;
    const cy = size / 2;
    let shapes = '';
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2 + 0.25;
      const dist = easeOutCubic(p) * (size * 0.42) * (0.75 + (i % 3) * 0.14);
      const x = (cx + Math.cos(ang) * dist).toFixed(1);
      const y = (cy + Math.sin(ang) * dist).toFixed(1);
      const r = (4 + (i % 3) * 2.2) * (1 - p * 0.45);
      shapes += '<circle cx="' + x + '" cy="' + y + '" r="' + r.toFixed(1) + '" fill="' + colors[i % colors.length] + '" opacity="' + alpha.toFixed(2) + '"/>';
    }
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" style="pointer-events:none;overflow:visible;">' + shapes + '</svg>';
  }

  /** Locates exact { start, end } seconds of a keyword in production-input.json character timings. */
  function wordTime(timing, script, keyword, fromCharIndex = 0) {
    if (!Array.isArray(timing) || !script || !keyword) return null;
    const chars = Array.from(script);
    const target = Array.from(keyword);
    for (let i = Math.max(0, fromCharIndex); i <= chars.length - target.length; i++) {
      let ok = true;
      for (let j = 0; j < target.length; j++) {
        if (chars[i + j] !== target[j]) { ok = false; break; }
      }
      if (ok) {
        const first = timing[i];
        const last = timing[i + target.length - 1];
        if (first && last) return { start: first.start, end: last.end, charIndex: i };
      }
    }
    return null;
  }

  const MaxSocial = {
    createFilm,
    utils: { clamp, lerp, easeOutCubic, easeInOutCubic, easeOutBack, springAt, progress, esc, cleanCaption },
    helpers: {
      renderWaveform,
      voiceEqualizer,
      sketchUnderline,
      sketchCross,
      sketchCircle,
      sketchArrow,
      highlighterSweep,
      stampBadge,
      cameraShake,
      sparkleBurst,
      wordTime
    }
  };

  global.MaxSocial = MaxSocial;
})(window);
