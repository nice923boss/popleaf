"""Small sounds made from noise and sines, so there is nothing to license."""
import subprocess, sys, wave
import numpy as np
SR = 32000
rng = np.random.default_rng(3)
def low(x, hz):
    f = np.fft.rfft(x); q = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(f / (1 + (q / hz) ** 4), len(x))
def save(name, x, peak):
    x = x / np.abs(x).max() * peak
    with wave.open(f'{name}.wav', 'wb') as w:
        w.setparams((1, 2, SR, 0, 'NONE', '')); w.writeframes((x * 32767).astype('<i2').tobytes())
def pop(hz, s=0.16):
    t = np.arange(int(SR * s)) / SR; return np.sin(2 * np.pi * (hz * t + hz * 2.2 * t * t)) * np.exp(-t * 32) * np.minimum(1, t * 400)
out = sys.argv[1]
n = SR * 10; t = np.arange(n) / SR
swell = lambda k, p: (0.5 + 0.5 * np.sin(2 * np.pi * (k * t / 10 + p))) ** 2
save(f'{out}/waves', low(rng.normal(size=n), 700) * (0.25 + swell(2, 0)) + low(rng.normal(size=n), 2600) * 0.35 * swell(2, 0.9), 0.5)
b = np.zeros(int(SR * 0.8))
for at, hz in ((0, 420), (0.12, 560), (0.2, 480), (0.36, 700), (0.5, 620)):
    p = pop(hz); i = int(at * SR); b[i:i + len(p)] += p
save(f'{out}/bubbles', b, 0.6)
s = np.arange(int(SR * 0.5)) / SR
save(f'{out}/splat', low(rng.normal(size=len(s)), 1500) * np.exp(-s * 13) * np.minimum(1, s * 90) + 0.5 * np.pad(pop(180), (0, len(s) - len(pop(180)))), 0.6)
k = np.zeros(int(SR * 0.42))
for at, hz in ((0, 1250), (0.17, 1550)):
    u = np.arange(int(SR * 0.09)) / SR; i = int(at * SR); k[i:i + len(u)] += np.sin(2 * np.pi * hz * u) * np.exp(-u * 70)
save(f'{out}/click', k, 0.45)
