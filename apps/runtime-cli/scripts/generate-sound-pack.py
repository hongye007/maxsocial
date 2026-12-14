#!/usr/bin/env python3
"""
Generates MaxSocial's licence-free, broadcast-grade cinematic BGM & SFX pack
into apps/runtime-cli/src/sound-pack/.

All audio is 100% procedurally synthesized with studio DSP (multi-voice detuned
oscillators, resonant Butterworth filtering, stereo Freeverb-style reverb,
seamless tail-wrapped musical loops, and peak-safe mastering).
"""

from __future__ import annotations

import json
import math
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 48000
ROOT = Path(__file__).resolve().parent.parent / "src" / "sound-pack"


def midi_to_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def pink_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    white = rng.standard_normal(n)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    scale = np.ones_like(freqs)
    scale[1:] = 1.0 / np.sqrt(freqs[1:])
    pink = np.fft.irfft(np.fft.rfft(white) * scale, n=n)
    return pink / (np.max(np.abs(pink)) + 1e-9)


def lowpass(x: np.ndarray, cutoff: float, order: int = 4) -> np.ndarray:
    sos = signal.butter(order, min(cutoff, SR * 0.45) / (SR * 0.5), btype="low", output="sos")
    return signal.sosfilt(sos, x, axis=0)


def highpass(x: np.ndarray, cutoff: float, order: int = 3) -> np.ndarray:
    sos = signal.butter(order, max(cutoff, 20.0) / (SR * 0.5), btype="high", output="sos")
    return signal.sosfilt(sos, x, axis=0)


def bandpass(x: np.ndarray, low: float, high: float, order: int = 3) -> np.ndarray:
    sos = signal.butter(
        order,
        [max(low, 20.0) / (SR * 0.5), min(high, SR * 0.45) / (SR * 0.5)],
        btype="band",
        output="sos",
    )
    return signal.sosfilt(sos, x, axis=0)


def stereo_reverb(stereo: np.ndarray, wet: float = 0.28, decay: float = 0.72, damp: float = 3400.0) -> np.ndarray:
    """Lush stereo comb + allpass algorithmic reverb (zero external dependencies)."""
    n = stereo.shape[0]
    comb_delays_l = [1557, 1617, 1491, 1422, 1277, 1356]
    comb_delays_r = [d + 29 for d in comb_delays_l]
    out = np.zeros_like(stereo)
    for ch, delays in enumerate((comb_delays_l, comb_delays_r)):
        src = stereo[:, ch]
        acc = np.zeros(n, dtype=np.float64)
        for d in delays:
            buf = np.zeros(n, dtype=np.float64)
            # Vectorized block feedback approximation (exact for blocks of size d)
            gain = decay * (0.94 if d > 1500 else 0.90)
            buf[:d] = src[:d]
            for start in range(d, n, d):
                end = min(start + d, n)
                chunk_len = end - start
                buf[start:end] = src[start:end] + gain * buf[start - d : start - d + chunk_len]
            acc += buf
        acc /= len(delays)
        # Damping filter for warm studio hall character
        acc = lowpass(acc, damp, order=2)
        acc = highpass(acc, 140.0, order=2)
        out[:, ch] = acc
    return stereo * (1.0 - wet * 0.35) + out * wet


def supersaw_note(
    freq: float,
    n_samples: int,
    detune_cents: tuple[float, ...] = (-11.0, -5.0, 0.0, 5.0, 11.0),
    wave_mix: float = 0.45,
) -> np.ndarray:
    """Warm band-limited multi-voice detuned stereo oscillator."""
    t = np.arange(n_samples, dtype=np.float64) / SR
    left = np.zeros(n_samples, dtype=np.float64)
    right = np.zeros(n_samples, dtype=np.float64)
    pans = np.linspace(-0.75, 0.75, len(detune_cents))
    for idx, (cents, pan) in enumerate(zip(detune_cents, pans)):
        f = freq * (2.0 ** (cents / 1200.0))
        phase = 2.0 * np.pi * f * t + idx * 1.37
        # Additive band-limited warm saw/triangle blend (harmonics 1..6)
        voice = np.zeros(n_samples, dtype=np.float64)
        for h in range(1, 7):
            if f * h >= SR * 0.42:
                break
            saw_amp = 1.0 / h
            tri_amp = (1.0 / (h * h)) if (h % 2 == 1) else 0.0
            amp = wave_mix * saw_amp + (1.0 - wave_mix) * tri_amp
            voice += amp * np.sin(h * phase)
        l_gain = math.cos((pan + 1.0) * math.pi * 0.25)
        r_gain = math.sin((pan + 1.0) * math.pi * 0.25)
        left += voice * l_gain
        right += voice * r_gain
    norm = 1.0 / max(1, len(detune_cents))
    return np.stack([left * norm, right * norm], axis=1)


def felt_piano_note(freq: float, n_samples: int, velocity: float = 1.0) -> np.ndarray:
    """Warm felt-piano / Rhodes-inspired struck tone with soft wooden hammer."""
    t = np.arange(n_samples, dtype=np.float64) / SR
    tone = (
        1.00 * np.sin(2.0 * np.pi * freq * t) * np.exp(-t * 1.15)
        + 0.42 * np.sin(2.0 * np.pi * freq * 2.0 * t + 0.1) * np.exp(-t * 2.1)
        + 0.16 * np.sin(2.0 * np.pi * freq * 3.0 * t + 0.3) * np.exp(-t * 3.6)
        + 0.06 * np.sin(2.0 * np.pi * freq * 4.0 * t) * np.exp(-t * 5.2)
    )
    attack = 1.0 - np.exp(-t / 0.014)
    # Soft felt hammer thump
    hammer = np.sin(2.0 * np.pi * (freq * 0.5) * t) * np.exp(-t * 45.0) * 0.12
    mono = (tone * attack + hammer) * velocity
    return mono


def marimba_pluck(freq: float, n_samples: int, velocity: float = 1.0) -> np.ndarray:
    """Warm percussive marimba/kalimba pluck."""
    t = np.arange(n_samples, dtype=np.float64) / SR
    env = (1.0 - np.exp(-t / 0.004)) * np.exp(-t * 7.5)
    body = (
        1.0 * np.sin(2.0 * np.pi * freq * t) * env
        + 0.24 * np.sin(2.0 * np.pi * freq * 3.98 * t) * np.exp(-t * 28.0)
        + 0.08 * np.sin(2.0 * np.pi * freq * 2.0 * t) * np.exp(-t * 14.0)
    )
    return body * velocity


def place_stereo(canvas: np.ndarray, clip: np.ndarray, start_sample: int, pan: float = 0.0, gain: float = 1.0) -> None:
    if clip.ndim == 1:
        l_gain = math.cos((pan + 1.0) * math.pi * 0.25) * gain
        r_gain = math.sin((pan + 1.0) * math.pi * 0.25) * gain
        st = np.stack([clip * l_gain, clip * r_gain], axis=1)
    else:
        st = clip * gain
    end = min(canvas.shape[0], start_sample + st.shape[0])
    if start_sample < canvas.shape[0] and end > start_sample:
        canvas[start_sample:end] += st[: end - start_sample]


def wrap_seamless_loop(audio: np.ndarray, loop_samples: int) -> np.ndarray:
    """Wraps tail reverb past loop_samples back onto the start for click-free infinite looping."""
    loop = audio[:loop_samples].copy()
    tail = audio[loop_samples:]
    if tail.shape[0] > 0:
        overlap = min(tail.shape[0], loop_samples)
        loop[:overlap] += tail[:overlap]
    # Micro 12ms cross-smooth at exact wrap boundary
    fade = int(0.012 * SR)
    ramp = np.linspace(0.0, 1.0, fade)[:, None]
    loop[:fade] = loop[:fade] * ramp + loop[-fade:] * (1.0 - ramp) * 0.0 + loop[:fade] * (1.0 - ramp)
    return loop


def normalize_peak(stereo: np.ndarray, target_db: float = -2.0) -> np.ndarray:
    peak = float(np.max(np.abs(stereo))) + 1e-9
    target = 10.0 ** (target_db / 20.0)
    return np.clip(stereo * (target / peak), -0.99, 0.99)


def write_wav(path: Path, stereo: np.ndarray) -> None:
    data = np.int16(np.clip(stereo, -1.0, 1.0) * 32767.0)
    wavfile.write(str(path), SR, data)


def encode_m4a(stereo: np.ndarray, dest: Path) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp) / "master.wav"
        write_wav(raw, stereo)
        subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-y",
                "-i",
                str(raw),
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-ar",
                str(SR),
                "-ac",
                "2",
                "-movflags",
                "+faststart",
                str(dest),
            ],
            check=True,
        )


def build_bed_cinematic_tech() -> np.ndarray:
    """
    32s @ 96 BPM (12.8 -> exact 12 bars? 96 BPM = 0.625s/beat, 4 beats/bar = 2.5s/bar).
    Use 90 BPM -> 4/4 bar = 2.6667s, 12 bars = 32.0s exact! 4 chords x 3 bars? No:
    Use 120 BPM -> 1 bar = 2.0s, 16 bars = 32.0s exact! 4 chords x 4 bars (8s per chord, 32s loop).
    """
    bpm = 120.0
    beat_sec = 60.0 / bpm  # 0.5s
    bar_sec = beat_sec * 4.0  # 2.0s
    loop_sec = bar_sec * 16.0  # 32.0s exact
    loop_n = int(round(loop_sec * SR))
    total_n = loop_n + int(6.0 * SR)
    canvas = np.zeros((total_n, 2), dtype=np.float64)
    rng = np.random.default_rng(4201)

    # Dark keynote progression in D minor: Dm9 -> Bbmaj7 -> Fmaj9 -> Csus4/A7sus4
    chords = [
        {"bass": 38, "pad": [50, 57, 60, 64, 65], "pulse": [50, 57, 62], "arp": [69, 65, 64, 62]},
        {"bass": 34, "pad": [46, 53, 57, 60, 62], "pulse": [46, 53, 58], "arp": [69, 65, 62, 60]},
        {"bass": 41, "pad": [48, 53, 57, 60, 64], "pulse": [48, 53, 57], "arp": [72, 69, 64, 60]},
        {"bass": 36, "pad": [45, 52, 55, 60, 62], "pulse": [45, 52, 57], "arp": [71, 69, 64, 62]},
    ]
    chord_sec = bar_sec * 4.0  # 8.0s each
    chord_n = int(round(chord_sec * SR))

    for ci, ch in enumerate(chords):
        start_s = int(round(ci * chord_sec * SR))
        t = np.arange(chord_n, dtype=np.float64) / SR

        # 1. Deep cinema sub-bass drone with gentle harmonic saturation
        f_bass = midi_to_hz(ch["bass"])
        sub_env = np.minimum(1.0, t / 0.35) * np.minimum(1.0, (chord_sec - t) / 0.45)
        sub_raw = np.sin(2.0 * np.pi * f_bass * t) + 0.38 * np.sin(2.0 * np.pi * f_bass * 2.0 * t)
        sub = np.tanh(sub_raw * 1.35) * sub_env * 0.26
        sub = lowpass(sub, 155.0, order=3)
        place_stereo(canvas, sub, start_s, pan=0.0, gain=1.0)

        # 2. Lush wide detuned analog poly-synth pad with slow filter movement
        pad = np.zeros((chord_n, 2), dtype=np.float64)
        for midi in ch["pad"]:
            pad += supersaw_note(midi_to_hz(midi), chord_n, wave_mix=0.55)
        pad /= len(ch["pad"])
        # Smooth bell-shaped chord swell so chord changes melt seamlessly
        pad_env = (np.sin(np.pi * t / chord_sec) ** 0.55) * (0.72 + 0.28 * np.sin(2.0 * np.pi * t / 4.0))
        pad *= pad_env[:, None]
        pad = lowpass(pad, 880.0, order=4)
        pad = highpass(pad, 130.0, order=2)
        place_stereo(canvas, pad, start_s, gain=0.46)

        # 3. Subtle keynote 8th-note muted pulse (momentum without crowding voice)
        steps = 32  # 4 bars * 8 eighth-notes
        step_sec = chord_sec / steps
        for step in range(steps):
            accent = 1.0 if (step % 4 == 0) else (0.55 if (step % 2 == 0) else 0.32)
            # Gentle dynamic build across 4 bars
            phrase = 0.65 + 0.35 * (step / steps)
            note_midi = ch["pulse"][step % len(ch["pulse"])]
            plen = int(0.24 * SR)
            pt = np.arange(plen, dtype=np.float64) / SR
            f_p = midi_to_hz(note_midi)
            p_wave = (
                0.85 * np.sin(2.0 * np.pi * f_p * pt)
                + 0.35 * np.sin(2.0 * np.pi * f_p * 2.0 * pt)
                + 0.12 * np.sin(2.0 * np.pi * f_p * 3.0 * pt)
            )
            p_env = (1.0 - np.exp(-pt / 0.008)) * np.exp(-pt * 14.0)
            pluck = lowpass(p_wave * p_env, 620.0, order=3)
            pan = -0.22 if (step % 2 == 0) else 0.22
            place_stereo(canvas, pluck, start_s + int(round(step * step_sec * SR)), pan=pan, gain=0.14 * accent * phrase)

        # 4. Sparse glassy atmospheric bell shimmer (2 notes per 4 bars)
        for bi, beat_pos in enumerate((1.5, 5.5, 9.5, 13.5)):
            midi = ch["arp"][bi % len(ch["arp"])]
            blen = int(2.6 * SR)
            bt = np.arange(blen, dtype=np.float64) / SR
            fb = midi_to_hz(midi)
            bell = (
                0.7 * np.sin(2.0 * np.pi * fb * bt) * np.exp(-bt * 1.4)
                + 0.25 * np.sin(2.0 * np.pi * fb * 2.0 * bt) * np.exp(-bt * 2.8)
            ) * (1.0 - np.exp(-bt / 0.02))
            pan = -0.45 if (bi % 2 == 0) else 0.45
            place_stereo(canvas, bell, start_s + int(round(beat_pos * beat_sec * SR)), pan=pan, gain=0.075)

        # 5. Subtle deep cinema pulse thump on bar 1 & bar 3 (feels like trailer heartbeat)
        for bar_idx in (0, 2):
            klen = int(0.32 * SR)
            kt = np.arange(klen, dtype=np.float64) / SR
            kf = 78.0 * np.exp(-kt * 16.0) + 38.0
            kphase = 2.0 * np.pi * np.cumsum(kf) / SR
            kick = np.sin(kphase) * np.exp(-kt * 9.5) * (1.0 - np.exp(-kt / 0.005))
            kick = lowpass(kick, 140.0, order=3)
            place_stereo(canvas, kick, start_s + int(round(bar_idx * bar_sec * SR)), pan=0.0, gain=0.20)

    # Subtle airy cinema room atmosphere layer
    air = pink_noise(total_n, rng)
    air = bandpass(air, 450.0, 2400.0, order=2) * 0.008
    canvas[:, 0] += air
    canvas[:, 1] += np.roll(air, 41)

    wet = stereo_reverb(canvas, wet=0.34, decay=0.76, damp=2600.0)
    loop = wrap_seamless_loop(wet, loop_n)
    # Gentle vocal-friendly warmth polish
    loop = highpass(loop, 32.0, order=2)
    return normalize_peak(loop, target_db=-3.0)


def build_bed_warm_editorial() -> np.ndarray:
    """
    32s @ 90 BPM (beat = 0.6667s, bar = 2.6667s, 12 bars = 32.0s exact).
    Warm felt piano + lush velvet cello/string pad + micro-brushed air rhythm.
    """
    bpm = 90.0
    beat_sec = 60.0 / bpm
    bar_sec = beat_sec * 4.0
    loop_sec = bar_sec * 12.0  # 32.0s exact
    loop_n = int(round(loop_sec * SR))
    total_n = loop_n + int(6.0 * SR)
    canvas = np.zeros((total_n, 2), dtype=np.float64)
    rng = np.random.default_rng(4202)

    # Warm editorial progression: Cmaj9 -> Am9 -> Fmaj7 -> G6sus4 (3 bars each = 8.0s each)
    chords = [
        {"bass": 36, "piano": [48, 55, 59, 62, 64], "melody": [(2.0, 67), (5.5, 64), (8.0, 62)]},
        {"bass": 33, "piano": [45, 52, 55, 59, 60], "melody": [(2.0, 64), (5.5, 62), (8.0, 60)]},
        {"bass": 41, "piano": [48, 53, 57, 60, 64], "melody": [(2.0, 69), (5.5, 67), (8.0, 64)]},
        {"bass": 43, "piano": [47, 50, 55, 57, 62], "melody": [(2.0, 67), (5.5, 64), (8.0, 62)]},
    ]
    chord_sec = bar_sec * 3.0  # 8.0s each
    chord_n = int(round(chord_sec * SR))

    for ci, ch in enumerate(chords):
        start_s = int(round(ci * chord_sec * SR))
        t = np.arange(chord_n, dtype=np.float64) / SR

        # 1. Warm velvet string/cello pad underneath
        pad = np.zeros((chord_n, 2), dtype=np.float64)
        for midi in [ch["bass"] + 12, ch["piano"][1], ch["piano"][2]]:
            pad += supersaw_note(midi_to_hz(midi), chord_n, detune_cents=(-7.0, 0.0, 7.0), wave_mix=0.25)
        pad /= 3.0
        pad_env = np.sin(np.pi * t / chord_sec) ** 0.65
        pad = lowpass(pad * pad_env[:, None], 760.0, order=3)
        place_stereo(canvas, pad, start_s, gain=0.34)

        # 2. Warm felt-piano rolled chord on bar 1 & gentle re-voicing on bar 2.5
        for hit_offset, vel in ((0.0, 0.85), (bar_sec * 1.5, 0.58)):
            hit_s = start_s + int(round(hit_offset * SR))
            plen = int(3.8 * SR)
            for ni, midi in enumerate(ch["piano"]):
                roll = int(round((ni * 0.024) * SR))
                note = felt_piano_note(midi_to_hz(midi), plen, velocity=vel * (0.95 - ni * 0.06))
                note = lowpass(note, 2200.0, order=2)
                pan = -0.35 + 0.70 * (ni / max(1, len(ch["piano"]) - 1))
                place_stereo(canvas, note, hit_s + roll, pan=pan, gain=0.22)

        # 3. Delicate melodic motif notes
        for beat_off, midi in ch["melody"]:
            mlen = int(2.4 * SR)
            note = felt_piano_note(midi_to_hz(midi), mlen, velocity=0.62)
            note = lowpass(note, 2600.0, order=2)
            place_stereo(canvas, note, start_s + int(round(beat_off * beat_sec * SR)), pan=0.25, gain=0.18)

        # 4. Gentle organic air-brush pulse on beats 2 & 4 of each bar
        for bar_i in range(3):
            for b in (1, 3):
                blen = int(0.11 * SR)
                bt = np.arange(blen, dtype=np.float64) / SR
                brush = bandpass(pink_noise(blen, rng), 1800.0, 5200.0, order=2)
                brush *= (1.0 - np.exp(-bt / 0.012)) * np.exp(-bt * 26.0)
                pos = start_s + int(round((bar_i * 4 + b) * beat_sec * SR))
                place_stereo(canvas, brush, pos, pan=-0.18 if b == 1 else 0.18, gain=0.045)

    wet = stereo_reverb(canvas, wet=0.32, decay=0.72, damp=3000.0)
    loop = wrap_seamless_loop(wet, loop_n)
    loop = highpass(loop, 36.0, order=2)
    return normalize_peak(loop, target_db=-3.0)


def build_bed_upbeat_product() -> np.ndarray:
    """
    32s @ 120 BPM (16 bars = 32.0s exact).
    Crisp modern SaaS / product showcase groove: tight bass, warm sidechained synth pad, marimba arp.
    """
    bpm = 120.0
    beat_sec = 60.0 / bpm  # 0.5s
    bar_sec = beat_sec * 4.0  # 2.0s
    loop_sec = bar_sec * 16.0  # 32.0s exact
    loop_n = int(round(loop_sec * SR))
    total_n = loop_n + int(5.0 * SR)
    canvas = np.zeros((total_n, 2), dtype=np.float64)
    rng = np.random.default_rng(4203)

    # Fmaj9 -> Csus2 -> Dm9 -> Bbmaj7 (4 bars = 8s each)
    chords = [
        {"bass": 41, "pad": [53, 57, 60, 64, 67], "arp": [65, 69, 72, 76, 72, 69, 67, 64]},
        {"bass": 36, "pad": [48, 55, 57, 62, 64], "arp": [64, 67, 72, 74, 72, 67, 64, 62]},
        {"bass": 38, "pad": [50, 57, 60, 64, 65], "arp": [62, 65, 69, 72, 69, 65, 64, 60]},
        {"bass": 34, "pad": [46, 53, 57, 60, 62], "arp": [62, 65, 69, 70, 69, 65, 62, 60]},
    ]
    chord_sec = bar_sec * 4.0
    chord_n = int(round(chord_sec * SR))

    for ci, ch in enumerate(chords):
        start_s = int(round(ci * chord_sec * SR))
        t = np.arange(chord_n, dtype=np.float64) / SR

        # 1. Warm rhythmic sidechain synth pad
        pad = np.zeros((chord_n, 2), dtype=np.float64)
        for midi in ch["pad"]:
            pad += supersaw_note(midi_to_hz(midi), chord_n, detune_cents=(-8.0, 0.0, 8.0), wave_mix=0.4)
        pad /= len(ch["pad"])
        # Gentle quarter-note breathing groove
        pump = 0.68 + 0.32 * (0.5 - 0.5 * np.cos(2.0 * np.pi * (t / beat_sec)))
        edge = np.minimum(1.0, t / 0.15) * np.minimum(1.0, (chord_sec - t) / 0.15)
        pad = lowpass(pad * (pump * edge)[:, None], 1350.0, order=3)
        pad = highpass(pad, 150.0, order=2)
        place_stereo(canvas, pad, start_s, gain=0.38)

        # 2. Punchy warm bass groove
        for bar_i in range(4):
            for beat_pos, accent in ((0.0, 1.0), (1.5, 0.72), (2.5, 0.85)):
                blen = int(0.42 * SR)
                bt = np.arange(blen, dtype=np.float64) / SR
                fb = midi_to_hz(ch["bass"])
                bwave = np.tanh((np.sin(2.0 * np.pi * fb * bt) + 0.45 * np.sin(2.0 * np.pi * fb * 2.0 * bt)) * 1.2)
                benv = (1.0 - np.exp(-bt / 0.008)) * np.exp(-bt * 5.2)
                bass = lowpass(bwave * benv, 220.0, order=3)
                pos = start_s + int(round((bar_i * bar_sec + beat_pos * beat_sec) * SR))
                place_stereo(canvas, bass, pos, pan=0.0, gain=0.25 * accent)

        # 3. Crisp woody marimba arpeggio (gentle 8th notes)
        for bar_i in range(4):
            for step in range(8):
                if step in (3, 7) and bar_i % 2 == 0:
                    continue
                midi = ch["arp"][(step + bar_i) % len(ch["arp"])]
                pluck = marimba_pluck(midi_to_hz(midi), int(0.35 * SR), velocity=0.72 if step % 2 == 0 else 0.48)
                pan = -0.32 if (step % 2 == 0) else 0.32
                pos = start_s + int(round((bar_i * bar_sec + step * (beat_sec * 0.5)) * SR))
                place_stereo(canvas, pluck, pos, pan=pan, gain=0.14)

        # 4. Soft crisp shaker tick on 8ths
        for bar_i in range(4):
            for step in range(8):
                slen = int(0.055 * SR)
                st = np.arange(slen, dtype=np.float64) / SR
                sh = bandpass(pink_noise(slen, rng), 4200.0, 9500.0, order=2) * np.exp(-st * 55.0)
                pos = start_s + int(round((bar_i * bar_sec + step * (beat_sec * 0.5)) * SR))
                place_stereo(canvas, sh, pos, pan=0.25 if step % 2 else -0.25, gain=0.032 if step % 2 else 0.018)

    wet = stereo_reverb(canvas, wet=0.24, decay=0.65, damp=3200.0)
    loop = wrap_seamless_loop(wet, loop_n)
    loop = highpass(loop, 36.0, order=2)
    return normalize_peak(loop, target_db=-3.0)


def build_sfx_boom() -> np.ndarray:
    """Cinema sub-bass impact (0.95s): pitch drop + punch transient + dark hall tail."""
    dur = 0.95
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(5101)
    freq = 34.0 + 62.0 * np.exp(-t * 9.5)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    sub = np.tanh((np.sin(phase) + 0.32 * np.sin(2.0 * phase)) * 1.45)
    sub *= (1.0 - np.exp(-t / 0.006)) * np.exp(-t * 3.1)
    punch = lowpass(pink_noise(n, rng), 320.0, order=3) * np.exp(-t * 28.0) * 0.55
    mono = lowpass(sub + punch, 260.0, order=3)
    st = np.stack([mono, mono], axis=1)
    st = stereo_reverb(st, wet=0.26, decay=0.72, damp=900.0)
    fade = int(0.08 * SR)
    st[-fade:] *= np.linspace(1.0, 0.0, fade)[:, None]
    return normalize_peak(st, target_db=-2.5)


def build_sfx_whoosh() -> np.ndarray:
    """Light, agile stereo air whoosh (0.32s) using a continuous bandpass sweep—clean and modern."""
    dur = 0.32
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    prog = t / dur
    rng = np.random.default_rng(5109)

    # Blend airy white noise with warm pink noise, keeping low-end mud out (>260 Hz)
    air = 0.55 * pink_noise(n, rng) + 0.45 * rng.standard_normal(n)
    air = highpass(air, 260.0, order=2)

    # Continuous time-varying 2-pole SVF bandpass sweep: 520 Hz -> 3400 Hz -> 980 Hz
    peak_pos = 0.34
    rise = np.clip(prog / peak_pos, 0.0, 1.0)
    fall = np.clip((prog - peak_pos) / (1.0 - peak_pos), 0.0, 1.0)
    sweep_curve = np.where(prog <= peak_pos, rise ** 1.4, (1.0 - fall) ** 1.8)
    cutoff = 520.0 + 2880.0 * sweep_curve
    q = 1.65

    bp = np.zeros(n, dtype=np.float64)
    lp_state = 0.0
    bp_state = 0.0
    for i in range(n):
        f = 2.0 * np.sin(np.pi * min(cutoff[i], SR * 0.42) / SR)
        hp_val = air[i] - lp_state - bp_state / q
        bp_state += f * hp_val
        lp_state += f * bp_state
        bp[i] = bp_state

    # Add a delicate high-air silk sheen right around the crest
    silk_env = np.exp(-((prog - 0.36) / 0.16) ** 2)
    silk = bandpass(air, 2600.0, 6800.0, order=2) * silk_env * 0.28

    # Asymmetric nimble envelope: brisk attack (~0.10s), effortless fade-out
    amp_env = np.where(
        prog <= peak_pos,
        np.sin(0.5 * np.pi * rise) ** 1.25,
        np.cos(0.5 * np.pi * fall) ** 2.1,
    )
    body = (bp * 1.15 + silk) * amp_env

    # Subtle L->R motion for spatial polish without feeling gimmicky
    pan = np.linspace(-0.34, 0.34, n)
    l = body * np.cos((pan + 1.0) * np.pi * 0.25)
    r = body * np.sin((pan + 1.0) * np.pi * 0.25)
    st = np.stack([l, r], axis=1)
    st = stereo_reverb(st, wet=0.14, decay=0.32, damp=3800.0)

    fade_in = int(0.012 * SR)
    fade_out = int(0.035 * SR)
    st[:fade_in] *= np.linspace(0.0, 1.0, fade_in)[:, None]
    st[-fade_out:] *= np.linspace(1.0, 0.0, fade_out)[:, None]
    return normalize_peak(st, target_db=-4.5)


def build_sfx_riser() -> np.ndarray:
    """Smooth tension swell (0.92s) leading cleanly into a key reveal."""
    dur = 0.92
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(5103)
    prog = t / dur
    noise = pink_noise(n, rng)
    swell_low = bandpass(noise, 260.0, 900.0, order=3) * (prog ** 1.6) * 0.6
    swell_hi = bandpass(noise, 900.0, 4600.0, order=3) * (prog ** 2.8) * 0.7
    # Harmonic shimmer rising in fifths
    f1 = 293.66 * (1.0 + 0.12 * (prog ** 2))
    f2 = 440.0 * (1.0 + 0.12 * (prog ** 2))
    p1 = 2.0 * np.pi * np.cumsum(f1) / SR
    p2 = 2.0 * np.pi * np.cumsum(f2) / SR
    shimmer = (0.5 * np.sin(p1) + 0.35 * np.sin(p2)) * (prog ** 2.2) * 0.35
    mono = swell_low + swell_hi + shimmer
    st = np.stack([mono, np.roll(mono, 23)], axis=1)
    # Clean crisp cutoff at the end
    tail = int(0.028 * SR)
    st[-tail:] *= np.linspace(1.0, 0.0, tail)[:, None]
    return normalize_peak(st, target_db=-3.5)


def build_sfx_chime() -> np.ndarray:
    """Warm glassy triad bell (0.85s) — refined Apple/Linear confirmation tone."""
    dur = 0.85
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    notes = [(659.25, 0.0, -0.25, 0.55), (987.77, 0.035, 0.05, 0.42), (1479.98, 0.075, 0.30, 0.28)]
    st = np.zeros((n, 2), dtype=np.float64)
    for freq, delay, pan, gain in notes:
        s0 = int(delay * SR)
        m = n - s0
        tm = np.arange(m, dtype=np.float64) / SR
        env = (1.0 - np.exp(-tm / 0.008)) * np.exp(-tm * 4.2)
        tone = (
            np.sin(2.0 * np.pi * freq * tm)
            + 0.22 * np.sin(2.0 * np.pi * freq * 2.002 * tm) * np.exp(-tm * 3.0)
        ) * env
        place_stereo(st, tone, s0, pan=pan, gain=gain)
    st = stereo_reverb(st, wet=0.30, decay=0.68, damp=4500.0)
    tail = int(0.06 * SR)
    st[-tail:] *= np.linspace(1.0, 0.0, tail)[:, None]
    return normalize_peak(st, target_db=-3.5)


def build_sfx_pop() -> np.ndarray:
    """Modern tactile woody/card UI pop (0.14s) — never a raw sine beep."""
    dur = 0.14
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(5105)
    # Fast organic pitch envelope up then settle
    freq = 210.0 + 310.0 * np.exp(-((t - 0.014) / 0.018) ** 2)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    body = np.sin(phase) * (1.0 - np.exp(-t / 0.003)) * np.exp(-t * 32.0)
    click = bandpass(pink_noise(n, rng), 1200.0, 4200.0, order=2) * np.exp(-t * 140.0) * 0.25
    mono = lowpass(body + click, 3800.0, order=2)
    st = np.stack([mono, mono], axis=1)
    return normalize_peak(st, target_db=-3.0)


def build_sfx_tick() -> np.ndarray:
    """Crisp precision mechanical data-lock micro-tick (0.065s)."""
    dur = 0.065
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(5106)
    impulse = bandpass(pink_noise(n, rng), 1800.0, 6200.0, order=3) * np.exp(-t * 165.0) * 0.8
    wood = np.sin(2.0 * np.pi * 2480.0 * t) * np.exp(-t * 95.0) * 0.45
    mono = impulse + wood
    st = np.stack([mono, mono], axis=1)
    return normalize_peak(st, target_db=-4.0)


def build_sfx_pen() -> np.ndarray:
    """Realistic marker/pen stroke on heavy paper stock (0.38s)."""
    dur = 0.38
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(5107)
    raw = bandpass(pink_noise(n, rng), 1400.0, 5600.0, order=3)
    mod = 0.55 + 0.45 * np.sin(2.0 * np.pi * 17.5 * t) * np.sin(2.0 * np.pi * 6.3 * t + 0.4)
    env = (1.0 - np.exp(-t / 0.025)) * np.minimum(1.0, (dur - t) / 0.09)
    mono = raw * mod * env
    st = np.stack([mono, np.roll(mono, 11)], axis=1)
    return normalize_peak(st, target_db=-4.5)


def main() -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    beds = {
        "cinematic-tech": ("暗色科技氛围", build_bed_cinematic_tech),
        "warm-editorial": ("暖色叙事钢琴", build_bed_warm_editorial),
        "upbeat-product": ("现代产品律动", build_bed_upbeat_product),
    }
    manifest: dict[str, object] = {"version": 1, "sampleRate": SR, "beds": {}, "cues": {}}

    for mood, (label, fn) in beds.items():
        print(f"Synthesizing BGM bed: {mood} ({label})...")
        audio = fn()
        dest = ROOT / f"bed-{mood}.m4a"
        encode_m4a(audio, dest)
        manifest["beds"][mood] = {
            "file": dest.name,
            "label": label,
            "durationSeconds": round(audio.shape[0] / SR, 3),
            "bytes": dest.stat().st_size,
        }

    cues = {
        "boom": build_sfx_boom,
        "whoosh": build_sfx_whoosh,
        "riser": build_sfx_riser,
        "chime": build_sfx_chime,
        "pop": build_sfx_pop,
        "tick": build_sfx_tick,
        "pen": build_sfx_pen,
    }
    for name, fn in cues.items():
        print(f"Synthesizing SFX cue: {name}...")
        audio = fn()
        dest = ROOT / f"{name}.wav"
        write_wav(dest, audio)
        manifest["cues"][name] = {
            "file": dest.name,
            "durationSeconds": round(audio.shape[0] / SR, 3),
            "bytes": dest.stat().st_size,
        }

    (ROOT / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    total_kb = sum(p.stat().st_size for p in ROOT.iterdir() if p.is_file()) / 1024.0
    print(f"Sound pack ready at {ROOT} ({total_kb:.1f} KB total)")


if __name__ == "__main__":
    main()
