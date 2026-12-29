"""生成应用自带的提示音（自己合成，没有用别人的素材）。用法：python3 tools/tones.py，需要 numpy 和 ffmpeg。"""
import numpy as np, pathlib, subprocess, wave
SR = 44100; OUT = pathlib.Path(__file__).resolve().parent.parent / 'android/app/src/main/res/raw'
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
def note(m, dur, parts, decay, attack=.004):
    t = np.arange(int(SR * dur)) / SR; y = sum(a * np.sin(2 * np.pi * hz(m) * r * t) * np.exp(-t * decay * d) for r, a, d in parts)
    y *= np.minimum(1, t / attack); return y * np.minimum(1, (dur - t) / .03)
MALLET = [(1, 1, 1), (3.93, .28, 2.6), (9.2, .08, 5)]; BELL = [(.5, .25, .5), (1, 1, 1), (2, .5, 1.3), (2.99, .35, 1.8), (4.07, .2, 2.6), (5.4, .1, 3.5)]; SOFT = [(1, 1, 1), (2, .35, 1.4), (3, .15, 2)]
def mix(total, items):
    y = np.zeros(int(SR * total) + SR * 3)
    for at, s, g in items: i = int(SR * at); y[i:i + len(s)] += s * g
    return y[:int(SR * total)]
def save(name, y, peak=.9, fade=True):
    if fade: n = int(SR * .02); y[-n:] *= np.linspace(1, 0, n)
    y = np.tanh(y / np.abs(y).max() * 1.4); y = y / np.abs(y).max() * peak
    p = f'/tmp/{name}.wav'
    with wave.open(p, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((y * 32767).astype('<i2').tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', p, '-c:a', 'libvorbis', '-q:a', '4', str(OUT / f'{name}.ogg')], check=True); print(name, round(len(y) / SR, 2), '秒', (OUT / f'{name}.ogg').stat().st_size // 1024, 'KB')
# 普通提醒：短，两三个音
save('tone_mallet', mix(1.1, [(0, note(79, .7, MALLET, 7), 1), (.13, note(84, .95, MALLET, 5.5), .95)]))
t = np.arange(int(SR * .16)) / SR; drop = np.sin(2 * np.pi * (520 * t + 5200 * t ** 2)) * np.exp(-t * 16) * np.minimum(1, t / .004)
save('tone_drop', mix(.8, [(0, drop, 1), (.19, drop, .55)]))
save('tone_bell', mix(1.9, [(0, note(83, 1.8, BELL, 2.6), 1)]))
# 强提醒：几秒一段，循环播放
arp = [67, 71, 74, 79, 83, 79, 74, 71]
save('ring_dawn', mix(6.4, [(k * .2 + b * 2.0, note(m, 1.1, MALLET, 4.2), (.75, .9, 1)[b]) for b in range(3) for k, m in enumerate(arp)]))
save('ring_chime', mix(4.8, [(b * 1.6 + d, note(m, 1.5, BELL, 2.8), 1) for b in range(3) for d, m in ((0, 79), (.28, 75), (.56, 82))]))
beep = note(84, .11, SOFT, 2)
save('ring_pulse', mix(3.0, [(b * 1.0 + k * .16, beep, 1) for b in range(3) for k in range(4)]))
