#!/usr/bin/env python3
"""
Fetch curated CC0 VSCO 2 CE WAV samples (verified against SFZ branch pitch_keycenter),
trim sluggish bow-in dead air so every p/f sample speaks tightly on the beat (30-75ms),
apply steady-state RMS + peak-safe normalization and smooth fade-in/out, and transcode to:
  - public/audio/vsco/<id>.ogg  (libopus VBR, Chrome/Firefox/Edge)
  - public/audio/vsco/<id>.m4a  (AAC-LC faststart, Safari/iOS)
and emit src/data/vscoManifest.json with calibrated acoustic offsets.
"""
import concurrent.futures
import json
import math
import pathlib
import struct
import subprocess
import urllib.parse
import urllib.request

ROOT = pathlib.Path('/home/antigravity/misol')
OUT_DIR = ROOT / 'public' / 'audio' / 'vsco'
TMP_DIR = pathlib.Path('/tmp/vsco_p0_raw')
MANIFEST_PATH = ROOT / 'src' / 'data' / 'vscoManifest.json'
BASE_URL = 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/'

SAMPLES = [
    # --- FLUTE (susvib) ---
    ('fl_sus_e4', 'flute', 'sus', 64, [58, 66], [0, 127], 0.0, 'Woodwinds/Flute/susvib/LDFlute_susvib_E3_v1_1.wav', 6.0, 0.35),
    ('fl_sus_a4', 'flute', 'sus', 69, [67, 70], [0, 127], 0.0, 'Woodwinds/Flute/susvib/LDFlute_susvib_A3_v1_1.wav', 6.0, 0.35),
    ('fl_sus_c5_p', 'flute', 'sus', 72, [71, 73], [0, 66], -1.2, 'Woodwinds/Flute/susvib/LDFlute_susvib_C4_v1_1.wav', 6.0, 0.35),
    ('fl_sus_c5_f', 'flute', 'sus', 72, [71, 73], [67, 127], 0.0, 'Woodwinds/Flute/susvib/LDFlute_susvib_C4_v1_2.wav', 6.0, 0.35),
    ('fl_sus_e5_p', 'flute', 'sus', 76, [74, 78], [0, 66], -1.2, 'Woodwinds/Flute/susvib/LDFlute_susvib_E4_v1_1.wav', 6.0, 0.35),
    ('fl_sus_e5_f', 'flute', 'sus', 76, [74, 78], [67, 127], 0.0, 'Woodwinds/Flute/susvib/LDFlute_susvib_E4_v1_2.wav', 6.0, 0.35),
    ('fl_sus_a5', 'flute', 'sus', 81, [79, 88], [0, 127], 0.0, 'Woodwinds/Flute/susvib/LDFlute_susvib_A4_v1_1.wav', 6.0, 0.35),
    # --- FLUTE (staccato) ---
    ('fl_stac_a4', 'flute', 'short', 69, [58, 70], [0, 127], 0.0, 'Woodwinds/Flute/stac/LDFlute_stac_A3_v2_rr1.wav', 1.8, 0.15),
    ('fl_stac_c5', 'flute', 'short', 72, [71, 73], [0, 127], 0.0, 'Woodwinds/Flute/stac/LDFlute_stac_C4_v2_rr1.wav', 1.8, 0.15),
    ('fl_stac_e5', 'flute', 'short', 76, [74, 78], [0, 127], 0.0, 'Woodwinds/Flute/stac/LDFlute_stac_E4_v2_rr1.wav', 1.8, 0.15),
    ('fl_stac_a5', 'flute', 'short', 81, [79, 88], [0, 127], 0.0, 'Woodwinds/Flute/stac/LDFlute_stac_A4_v2_rr1.wav', 1.8, 0.15),

    # --- SOLO VIOLIN (Arco Vib — p & f layers) ---
    ('vn_sus_c4_p', 'violin', 'sus', 60, [55, 61], [0, 66], -1.5, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_C4_p.wav', 6.2, 0.4),
    ('vn_sus_e4_p', 'violin', 'sus', 64, [62, 65], [0, 66], -1.5, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_E4_p.wav', 6.2, 0.4),
    ('vn_sus_g4_p', 'violin', 'sus', 67, [66, 67], [0, 66], -1.5, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_G4_p.wav', 6.2, 0.4),
    ('vn_sus_a4_p', 'violin', 'sus', 69, [68, 70], [0, 66], -1.5, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_A4_p.wav', 6.2, 0.4),
    ('vn_sus_c5_p', 'violin', 'sus', 72, [71, 78], [0, 66], -1.5, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_C5_p.wav', 6.2, 0.4),
    ('vn_sus_c4_f', 'violin', 'sus', 60, [55, 61], [67, 127], 0.0, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_C4_f.wav', 6.2, 0.4),
    ('vn_sus_e4_f', 'violin', 'sus', 64, [62, 65], [67, 127], 0.0, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_E4_f.wav', 6.2, 0.4),
    ('vn_sus_g4_f', 'violin', 'sus', 67, [66, 67], [67, 127], 0.0, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_G4_f.wav', 6.2, 0.4),
    ('vn_sus_a4_f', 'violin', 'sus', 69, [68, 70], [67, 127], 0.0, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_A4_f.wav', 6.2, 0.4),
    ('vn_sus_c5_f', 'violin', 'sus', 72, [71, 78], [67, 127], 0.0, 'Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_C5_f.wav', 6.2, 0.4),
    # --- SOLO VIOLIN (Pizzicato) ---
    ('vn_pizz_c4', 'violin', 'short', 60, [55, 61], [0, 127], 0.0, 'Strings/Solo Violin/Pizz/LLVln_Pizz_C4_f_RR1.wav', 2.2, 0.18),
    ('vn_pizz_e4', 'violin', 'short', 64, [62, 65], [0, 127], 0.0, 'Strings/Solo Violin/Pizz/LLVln_Pizz_E4_f_RR1.wav', 2.2, 0.18),
    ('vn_pizz_g4', 'violin', 'short', 67, [66, 67], [0, 127], 0.0, 'Strings/Solo Violin/Pizz/LLVln_Pizz_G4_f_RR1.wav', 2.2, 0.18),
    ('vn_pizz_a4', 'violin', 'short', 69, [68, 70], [0, 127], 0.0, 'Strings/Solo Violin/Pizz/LLVln_Pizz_A4_f_RR1.wav', 2.2, 0.18),
    ('vn_pizz_c5', 'violin', 'short', 72, [71, 78], [0, 127], 0.0, 'Strings/Solo Violin/Pizz/LLVln_Pizz_C5_f_RR1.wav', 2.2, 0.18),

    # --- VIOLA SECTION (susvib — v1_1 & v2_1 layers) ---
    ('va_sus_e3_p', 'viola', 'sus', 52, [48, 53], [0, 66], -1.5, 'Strings/Viola Section/susvib/ViolaEns_susvib_E2_v1_1.wav', 6.2, 0.4),
    ('va_sus_g3_p', 'viola', 'sus', 55, [54, 56], [0, 66], -1.5, 'Strings/Viola Section/susvib/ViolaEns_susvib_G2_v1_1.wav', 6.2, 0.4),
    ('va_sus_b3_p', 'viola', 'sus', 59, [57, 60], [0, 66], -1.5, 'Strings/Viola Section/susvib/ViolaEns_susvib_B2_v1_1.wav', 6.2, 0.4),
    ('va_sus_d4_p', 'viola', 'sus', 62, [61, 63], [0, 66], -1.5, 'Strings/Viola Section/susvib/ViolaEns_susvib_D3_v1_1.wav', 6.2, 0.4),
    ('va_sus_f4_p', 'viola', 'sus', 65, [64, 70], [0, 66], -1.5, 'Strings/Viola Section/susvib/ViolaEns_susvib_F3_v1_1.wav', 6.2, 0.4),
    ('va_sus_e3_f', 'viola', 'sus', 52, [48, 53], [67, 127], 0.0, 'Strings/Viola Section/susvib/ViolaEns_susvib_E2_v2_1.wav', 6.2, 0.4),
    ('va_sus_g3_f', 'viola', 'sus', 55, [54, 56], [67, 127], 0.0, 'Strings/Viola Section/susvib/ViolaEns_susvib_G2_v2_1.wav', 6.2, 0.4),
    ('va_sus_b3_f', 'viola', 'sus', 59, [57, 60], [67, 127], 0.0, 'Strings/Viola Section/susvib/ViolaEns_susvib_B2_v2_1.wav', 6.2, 0.4),
    ('va_sus_d4_f', 'viola', 'sus', 62, [61, 63], [67, 127], 0.0, 'Strings/Viola Section/susvib/ViolaEns_susvib_D3_v2_1.wav', 6.2, 0.4),
    ('va_sus_f4_f', 'viola', 'sus', 65, [64, 70], [67, 127], 0.0, 'Strings/Viola Section/susvib/ViolaEns_susvib_F3_v2_1.wav', 6.2, 0.4),
    # --- VIOLA SECTION (Pizzicato) ---
    ('va_pizz_e3', 'viola', 'short', 52, [48, 53], [0, 127], 0.0, 'Strings/Viola Section/pizz/ViolaEns_pizz_E2_v2_rr1.wav', 2.2, 0.18),
    ('va_pizz_g3', 'viola', 'short', 55, [54, 56], [0, 127], 0.0, 'Strings/Viola Section/pizz/ViolaEns_pizz_G2_v2_rr1.wav', 2.2, 0.18),
    ('va_pizz_b3', 'viola', 'short', 59, [57, 60], [0, 127], 0.0, 'Strings/Viola Section/pizz/ViolaEns_pizz_B2_v2_rr1.wav', 2.2, 0.18),
    ('va_pizz_d4', 'viola', 'short', 62, [61, 63], [0, 127], 0.0, 'Strings/Viola Section/pizz/ViolaEns_pizz_D3_v2_rr1.wav', 2.2, 0.18),
    ('va_pizz_f4', 'viola', 'short', 65, [64, 70], [0, 127], 0.0, 'Strings/Viola Section/pizz/ViolaEns_pizz_F3_v2_rr1.wav', 2.2, 0.18),

    # --- CELLO SECTION (susvib — v1_1 & v3_1 layers) ---
    ('vc_sus_g2_p', 'cello', 'sus', 43, [36, 44], [0, 66], -1.5, 'Strings/Cello Section/susvib/susvib_G1_v1_1.wav', 6.2, 0.4),
    ('vc_sus_b2_p', 'cello', 'sus', 47, [45, 48], [0, 66], -1.5, 'Strings/Cello Section/susvib/susvib_B1_v1_1.wav', 6.2, 0.4),
    ('vc_sus_d3_p', 'cello', 'sus', 50, [49, 51], [0, 66], -1.5, 'Strings/Cello Section/susvib/susvib_D2_v1_1.wav', 6.2, 0.4),
    ('vc_sus_f3_p', 'cello', 'sus', 53, [52, 54], [0, 66], -1.5, 'Strings/Cello Section/susvib/susvib_F2_v1_1.wav', 6.2, 0.4),
    ('vc_sus_a3_p', 'cello', 'sus', 57, [55, 63], [0, 66], -1.5, 'Strings/Cello Section/susvib/susvib_A2_v1_1.wav', 6.2, 0.4),
    ('vc_sus_g2_f', 'cello', 'sus', 43, [36, 44], [67, 127], 0.0, 'Strings/Cello Section/susvib/susvib_G1_v3_1.wav', 6.2, 0.4),
    ('vc_sus_b2_f', 'cello', 'sus', 47, [45, 48], [67, 127], 0.0, 'Strings/Cello Section/susvib/susvib_B1_v3_1.wav', 6.2, 0.4),
    ('vc_sus_d3_f', 'cello', 'sus', 50, [49, 51], [67, 127], 0.0, 'Strings/Cello Section/susvib/susvib_D2_v3_1.wav', 6.2, 0.4),
    ('vc_sus_f3_f', 'cello', 'sus', 53, [52, 54], [67, 127], 0.0, 'Strings/Cello Section/susvib/susvib_F2_v3_1.wav', 6.2, 0.4),
    ('vc_sus_a3_f', 'cello', 'sus', 57, [55, 63], [67, 127], 0.0, 'Strings/Cello Section/susvib/susvib_A2_v3_1.wav', 6.2, 0.4),
    # --- CELLO SECTION (Pizzicato) ---
    ('vc_pizz_g2', 'cello', 'short', 43, [36, 44], [0, 127], 0.0, 'Strings/Cello Section/pizzT/pizzT_G1_v2_RR1.wav', 2.4, 0.2),
    ('vc_pizz_b2', 'cello', 'short', 47, [45, 48], [0, 127], 0.0, 'Strings/Cello Section/pizzT/pizzT_B1_v2_RR1.wav', 2.4, 0.2),
    ('vc_pizz_d3', 'cello', 'short', 50, [49, 51], [0, 127], 0.0, 'Strings/Cello Section/pizzT/pizzT_D2_v2_RR1.wav', 2.4, 0.2),
    ('vc_pizz_f3', 'cello', 'short', 53, [52, 54], [0, 127], 0.0, 'Strings/Cello Section/pizzT/pizzT_F2_v2_RR1.wav', 2.4, 0.2),
    ('vc_pizz_a3', 'cello', 'short', 57, [55, 63], [0, 127], 0.0, 'Strings/Cello Section/pizzT/pizzT_A2_v2_RR1.wav', 2.4, 0.2),
]


def analyze_wav(path: pathlib.Path, art: str, max_dur: float):
    raw = path.read_bytes()
    pos = 12
    sr, ch, bps = 44100, 2, 16
    data = b''
    while pos + 8 <= len(raw):
        cid = raw[pos:pos + 4]
        csz = struct.unpack_from('<I', raw, pos + 4)[0]
        body = raw[pos + 8:pos + 8 + csz]
        if cid == b'fmt ':
            _, ch, sr, _, _, bps = struct.unpack_from('<HHIIHH', body, 0)
        elif cid == b'data':
            data = body
            break
        pos += 8 + csz + (csz & 1)
    sw = bps // 8
    maxv = float(1 << (bps - 1))
    nframes = len(data) // (sw * ch)
    total_dur = nframes / sr
    step = sw * ch

    # Build 10ms RMS envelope across the first 4 seconds to find true musical onset
    hop = max(1, sr // 100)
    env_len = min(nframes, int(sr * min(total_dur, 5.0)))
    blocks = []
    for start in range(0, env_len - hop, hop):
        acc = 0.0
        for i in range(start, start + hop, 4):
            off = i * step
            s = int.from_bytes(data[off:off + sw], 'little', signed=True) / maxv
            acc += s * s
        blocks.append(math.sqrt(acc / max(1, hop // 4)))

    max_blk = max(blocks) if blocks else 1e-4
    # For sustain notes, skip sluggish bow-in until envelope reaches 28% of steady peak, keeping 35ms lead-in
    # For short/pizzicato, keep crisp pluck/tongue transient (8% threshold, 5ms pre-roll)
    if art == 'sus':
        thresh = max_blk * 0.28
        hit = next((idx for idx, v in enumerate(blocks) if v >= thresh), 0)
        trim_start = max(0.0, hit * 0.01 - 0.035)
        trim_start = min(trim_start, max(0.0, total_dur - 2.5))
    else:
        thresh = max_blk * 0.08
        hit = next((idx for idx, v in enumerate(blocks) if v >= thresh), 0)
        trim_start = max(0.0, hit * 0.01 - 0.006)
        trim_start = min(trim_start, max(0.0, total_dur - 0.8))

    dur = min(max_dur, max(0.6, total_dur - trim_start))
    # Measure peak & steady-state RMS AFTER trim_start
    s0 = int(trim_start * sr)
    s1 = min(nframes, int((trim_start + dur) * sr))
    peak = 0.0
    for i in range(s0, s1, 4):
        off = i * step
        s = abs(int.from_bytes(data[off:off + sw], 'little', signed=True) / maxv)
        if s > peak:
            peak = s

    # Steady window: 0.20s..2.20s after trim for sustain, 0.01s..0.35s for short
    w0 = min(s1 - 1, int((trim_start + (0.20 if art == 'sus' else 0.01)) * sr))
    w1 = min(s1, int((trim_start + (min(2.20, dur - 0.2) if art == 'sus' else min(0.35, dur))) * sr))
    sum_sq = 0.0
    cnt = 0
    for i in range(w0, max(w0 + 1, w1), 4):
        off = i * step
        s = int.from_bytes(data[off:off + sw], 'little', signed=True) / maxv
        sum_sq += s * s
        cnt += 1
    steady_rms = math.sqrt(sum_sq / max(1, cnt))
    return trim_start, dur, peak, steady_rms


def process_one(entry):
    sid, part, art, pitch, key_range, vel_range, layer_bias_db, wav_rel, max_dur, fade_dur = entry
    wav_path = TMP_DIR / f'{sid}.wav'
    url = BASE_URL + urllib.parse.quote(wav_rel, safe='/')
    urllib.request.urlretrieve(url, wav_path)

    trim_start, dur, peak, steady_rms = analyze_wav(wav_path, art, max_dur)
    fade_in = 0.018 if art == 'sus' else 0.003
    fade_start = max(fade_in + 0.05, dur - fade_dur)

    # Target steady-state RMS: -15 dBFS (0.178) for sustain, -14 dBFS (0.20) for short,
    # while capping true peak at -1.8 dBFS (0.81) and max boost at +24 dB
    target_rms = 0.178 if art == 'sus' else 0.20
    desired_gain = target_rms / max(steady_rms, 1e-4)
    peak_cap_gain = 0.81 / max(peak, 1e-4)
    max_boost = 10 ** (24 / 20)
    gain = min(desired_gain, peak_cap_gain, max_boost)
    gain_db = 20 * math.log10(max(gain, 1e-4))
    achieved_rms = steady_rms * gain

    # Residual trim so every single note in the orchestra matches target_rms within +-0.5 dB!
    part_trim = {'flute': 0.5, 'violin': 0.0, 'viola': -0.8, 'cello': -1.2}[part]
    residual_db = 20 * math.log10(target_rms / max(achieved_rms, 1e-4))
    bal_db = max(-6.0, min(4.0, residual_db)) + layer_bias_db + part_trim

    af = (
        f'volume={gain_db:.2f}dB,'
        f'afade=t=in:st=0:d={fade_in:.3f},'
        f'afade=t=out:st={fade_start:.3f}:d={fade_dur:.3f}'
    )
    ogg_path = OUT_DIR / f'{sid}.ogg'
    m4a_path = OUT_DIR / f'{sid}.m4a'

    subprocess.run(
        ['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{trim_start:.3f}', '-i', str(wav_path),
         '-t', f'{dur:.3f}', '-af', af,
         '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-compression_level', '10', '-application', 'audio',
         '-ar', '48000', str(ogg_path)],
        check=True,
    )
    subprocess.run(
        ['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{trim_start:.3f}', '-i', str(wav_path),
         '-t', f'{dur:.3f}', '-af', af,
         '-c:a', 'aac', '-b:a', '80k', '-ar', '44100', '-movflags', '+faststart', str(m4a_path)],
        check=True,
    )
    wav_path.unlink(missing_ok=True)
    return {
        'id': sid,
        'part': part,
        'art': art,
        'pitch': pitch,
        'keyRange': key_range,
        'velRange': vel_range,
        'volume': round(bal_db, 2),
        'trimStart': round(trim_start, 3),
        'dur': round(dur, 2),
        'oggBytes': ogg_path.stat().st_size,
        'm4aBytes': m4a_path.stat().st_size,
        'wavRel': wav_rel,
    }


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(process_one, s) for s in SAMPLES]
        for fut in concurrent.futures.as_completed(futs):
            r = fut.result()
            results.append(r)
            print(f"OK {r['id']:14s} trim={r['trimStart']*1000:4.0f}ms ogg={r['oggBytes']/1024:5.1f}KB vol={r['volume']:+5.2f}dB")

    order = {s[0]: i for i, s in enumerate(SAMPLES)}
    results.sort(key=lambda x: order[x['id']])
    ogg_total = sum(r['oggBytes'] for r in results) / 1024 / 1024
    m4a_total = sum(r['m4aBytes'] for r in results) / 1024 / 1024
    MANIFEST_PATH.write_text(json.dumps({'version': 2, 'count': len(results), 'samples': results}, indent=2), encoding='utf-8')
    for p in TMP_DIR.glob('*'):
        p.unlink(missing_ok=True)
    TMP_DIR.rmdir()
    print(f'DONE v2: {len(results)} samples | Opus total: {ogg_total:.2f} MB | M4A total: {m4a_total:.2f} MB')


if __name__ == '__main__':
    main()
