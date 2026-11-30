"""A soundtrack for the X card videos, synthesised here, timed to the animation.

Every sound is generated from sine waves and noise in this file, so there is
nothing to license and nothing a platform can claim (owner decision 30 Nov 2026,
after the TikTok ban: own sound effects rather than a music track).

The cues come from the card's own animation attributes (x_posts.py), so the
sound always lands on the frame it belongs to:
  data-in      a short whoosh as the element rises in
  data-pop     on a big badge, a deep boom; on a form tile, a blip pitched by
               the result (W high, D middle, L low); on a WON/LOST stamp, a hit
  data-count   ticks while a percentage counts up
  build end    a chord stab when the last element lands
Under it runs a quiet beat (kick, hat, sub bass, a soft pad) at 110 BPM that
fades out at the end. X autoplays muted, so this is for viewers who tap in.
"""
from __future__ import annotations

import re
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, lfilter

SR = 48000
BPM = 110
rng = np.random.default_rng(7)  # fixed seed: the same card always sounds the same


def _t(seconds: float) -> np.ndarray:
    return np.arange(int(seconds * SR)) / SR


def _env(n: int, attack: float, decay: float) -> np.ndarray:
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    return a * np.exp(-np.maximum(t - attack, 0) / decay)


def _band(x: np.ndarray, lo: float, hi: float) -> np.ndarray:
    b, a = butter(2, [lo / (SR / 2), hi / (SR / 2)], btype="band")
    return lfilter(b, a, x)


def _low(x: np.ndarray, hz: float) -> np.ndarray:
    b, a = butter(2, hz / (SR / 2))
    return lfilter(b, a, x)


def _high(x: np.ndarray, hz: float) -> np.ndarray:
    b, a = butter(2, hz / (SR / 2), btype="high")
    return lfilter(b, a, x)


# --- one-shot sounds ----------------------------------------------------------

def kick(gain=1.0, top=120.0, bottom=45.0, length=0.35) -> np.ndarray:
    t = _t(length)
    f = bottom + (top - bottom) * np.exp(-t / 0.05)
    return gain * np.sin(2 * np.pi * np.cumsum(f) / SR) * _env(len(t), 0.002, 0.12)


def hat(gain=0.12) -> np.ndarray:
    n = int(0.06 * SR)
    return gain * _high(rng.standard_normal(n), 7000) * _env(n, 0.001, 0.015)


def whoosh(gain=0.22, length=0.45) -> np.ndarray:
    n = int(length * SR)
    noise = rng.standard_normal(n)
    # A band that sweeps up: filter in four slices with rising centres.
    out = np.zeros(n)
    for i, (lo, hi) in enumerate([(300, 900), (600, 1800), (1200, 3600), (2400, 7000)]):
        sl = slice(i * n // 4, (i + 1) * n // 4)
        out[sl] = _band(noise, lo, hi)[sl]
    shape = np.sin(np.pi * np.linspace(0, 1, n)) ** 2
    return gain * out * shape


def tick(gain=0.10, hz=2200.0) -> np.ndarray:
    t = _t(0.018)
    return gain * np.sin(2 * np.pi * hz * t) * _env(len(t), 0.0005, 0.004)


def blip(letter: str, gain=0.22) -> np.ndarray:
    hz = {"W": 880.0, "D": 660.0, "L": 440.0}.get(letter, 660.0)
    t = _t(0.12)
    tone = np.sin(2 * np.pi * hz * t) + 0.3 * np.sin(2 * np.pi * hz * 2 * t)
    return gain * tone * _env(len(t), 0.002, 0.04)


def boom(gain=0.8) -> np.ndarray:
    k = kick(gain, top=90, bottom=36, length=0.6)
    n = len(k)
    k += 0.25 * gain * _low(rng.standard_normal(n), 400) * _env(n, 0.001, 0.05)
    return k


def stamp(outcome: str, gain=0.5) -> np.ndarray:
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    body = kick(0.8 * gain, top=160, bottom=70, length=0.5)
    click = 0.3 * gain * _band(rng.standard_normal(n), 1500, 6000) * _env(n, 0.0005, 0.01)
    if outcome == "won":  # bright major third
        tone = sum(np.sin(2 * np.pi * f * t) for f in (1046.5, 1318.5)) * 0.18 * gain * _env(n, 0.002, 0.15)
    elif outcome == "lost":  # dull low minor second, no bell
        tone = sum(np.sin(2 * np.pi * f * t) for f in (196.0, 207.7)) * 0.25 * gain * _env(n, 0.002, 0.12)
    else:
        tone = np.zeros(n)
    return body + click + tone


def chord(gain=0.25) -> np.ndarray:
    t = _t(1.6)
    notes = (220.0, 261.6, 329.6, 440.0)  # A minor
    x = sum(np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * f * 1.003 * t) for f in notes)
    return gain / len(notes) * x * _env(len(t), 0.004, 0.5)


# --- the bed ------------------------------------------------------------------

def bed(seconds: float, gain=0.55) -> np.ndarray:
    n = int(seconds * SR)
    out = np.zeros(n)
    beat = 60 / BPM
    roots = (55.0, 55.0, 43.65, 49.0)  # A1 A1 F1 G1, one per bar
    i = 0
    while i * beat < seconds:
        at = int(i * beat * SR)
        if i % 2 == 0:
            _add(out, kick(0.36), at)
        _add(out, hat(0.08 if i % 2 == 0 else 0.12), at + int(beat / 2 * SR))
        if i % 4 == 0:  # sub bass note for the bar
            t = _t(min(4 * beat, seconds - i * beat))
            f = roots[(i // 4) % len(roots)]
            _add(out, 0.22 * np.sin(2 * np.pi * f * t) * _env(len(t), 0.02, 1.2), at)
        i += 1
    # A soft pad, low-passed, so the bed is not just drums.
    t = _t(seconds)
    pad = sum(np.sin(2 * np.pi * f * t) + np.sin(2 * np.pi * f * 1.004 * t) for f in (110.0, 130.8, 164.8))
    out += 0.035 * _low(pad, 900)
    fade = np.ones(n)
    k = min(int(1.2 * SR), n)
    fade[-k:] = np.linspace(1, 0, k)
    fade[: int(0.3 * SR)] = np.linspace(0, 1, int(0.3 * SR))
    return gain * out * fade


# --- reading the card ---------------------------------------------------------

TAG = re.compile(r"<\w+([^>]*)>")


def cues(html: str) -> list[tuple[float, str, str]]:
    """(time, kind, detail) for every animated element in the page."""
    out = []
    for attrs in TAG.findall(html):
        cls = (re.search(r"class='([^']*)'", attrs) or re.search(r'class="([^"]*)"', attrs))
        cls = cls.group(1).split() if cls else []
        for kind in ("in", "pop", "count"):
            m = re.search(rf"data-{kind}='([\d.]+)'", attrs)
            if m:
                out.append((float(m.group(1)), kind, " ".join(cls)))
    return sorted(out)


def _add(buf: np.ndarray, x: np.ndarray, at: int) -> None:
    if at >= len(buf):
        return
    end = min(len(buf), at + len(x))
    buf[at:end] += x[: end - at]


def soundtrack(html: str, build_end: float, total: float) -> np.ndarray:
    n = int(total * SR)
    fx = np.zeros(n)
    last_whoosh, count_runs = -1.0, []
    for at, kind, cls in cues(html):
        i = int(at * SR)
        if kind == "in" and at - last_whoosh > 0.12:
            _add(fx, whoosh(), i)
            last_whoosh = at
        elif kind == "pop":
            if "big" in cls:
                _add(fx, boom(), i)
            elif cls.startswith("stamp"):
                _add(fx, stamp(cls.split()[-1]), i)
            elif cls.startswith("f "):
                _add(fx, blip(cls.split()[-1]), i)
        elif kind == "count":
            if not count_runs or at - count_runs[-1] > 0.25:  # one tick run per row
                count_runs.append(at)
    for at in count_runs:  # ticks that slow down as the numbers settle
        s = 0.0
        while s < 0.8:
            _add(fx, tick(hz=2200 + 600 * s), int((at + s) * SR))
            s += 0.035 + 0.09 * s
    _add(fx, chord(), int(build_end * SR))
    # A little room: two quiet echoes on the effects.
    wet = fx.copy()
    for d, g in ((0.11, 0.28), (0.23, 0.14)):
        k = int(d * SR)
        wet[k:] += g * fx[:-k]
    mix = bed(total) + wet
    mix = np.tanh(1.2 * mix) / np.tanh(1.2)  # soft limit
    peak = np.max(np.abs(mix)) or 1.0
    return mix / peak * 0.89


def write_wav(samples: np.ndarray, path: Path) -> Path:
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    stereo = np.repeat(pcm[:, None], 2, axis=1)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(stereo.tobytes())
    return path
