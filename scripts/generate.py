"""Render local CC BY 3.0 Japanese speech clips using Open JTalk and HTS Voice Mei.

python generate.py src/words.json src/audio
Requires pyopenjtalk-plus==0.4.1.post11, NumPy and FFmpeg with libmp3lame.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import subprocess
from uuid import uuid4
import unicodedata

import numpy as np
import pyopenjtalk as jtalk

LICENSE = 'https://creativecommons.org/licenses/by/3.0/'
SOURCE = 'https://raw.githubusercontent.com/tsukumijima/pyopenjtalk-plus/master/pyopenjtalk/htsvoice/LICENSE_mei_normal.htsvoice'
ATTR = 'HTS Voice "Mei", MMDAgent Project Team, Copyright (c) 2009-2013 Nagoya Institute of Technology'

# Override ambiguous readings only in the indicated sentence. Keep kanji for
# the remainder, so dictionary-based phrasing and accents are preserved.
READINGS = {
    'train-07-ex': ('五分', 'ごふん'),
    'cafe-03-ex': ('開きます', 'あきます'),
}


def katakana(s):
    return ''.join(chr(ord(c) + 96) if 'ぁ' <= c <= 'ゖ' else c
                   for c in unicodedata.normalize('NFKC', s) if c not in '、。?!’')


def check(key, text, expected):
    if key in READINGS:
        old, new = READINGS[key]
        text = text.replace(old, new)
    nodes = jtalk.run_frontend(text)
    actual = ''.join(node['read'] for node in nodes)
    # Open JTalk spells the counter as ハツ, then applies handaku
    # rules for the actual pronunciation. Verify the actual output too.
    if key == 'night-13-ex' and '千発' in text:
        if 'センパツ' not in jtalk.g2p(text, kana=True):
            raise ValueError('千発 should be pronounced せんぱつ')
        actual = actual.replace('センハツ', 'センパツ')
    if katakana(actual) != katakana(expected):
        raise ValueError(f'{key} {text} expected {expected} but got {actual}')
    return text


def encode(key, output, samples, rate):
    path = output / (key + '.mp3')
    # Encode beside the destination so Windows inherits the output folder's
    # permissions rather than those of a private temporary directory.
    temp_path = output / f'.{key}-{uuid4().hex}.mp3'
    try:
        args = [
            'ffmpeg', '-nostdin', '-loglevel', 'error', '-f', 's16le',
            '-ar', str(rate), '-ac', '1', '-i', 'pipe:0', '-ar', '24000',
            '-c:a', 'libmp3lame', '-b:a', '64k', '-id3v2_version', '3',
            '-metadata', f'title=KotobaScape {key} (synthetic speech)',
            '-metadata', f'artist={ATTR}', '-metadata', f'copyright=CC BY 3.0 {LICENSE}',
            '-metadata', f'comment=Synthesized with Open JTalk and converted to MP3. Voice license: {SOURCE}',
            str(temp_path),
        ]
        subprocess.run(args, input=samples, check=True)
        temp_path.replace(path)
    finally:
        temp_path.unlink(missing_ok=True)
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('words', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--audit', type=Path, help='Optional machine audit log in JSON')
    args = parser.parse_args()
    if Path(jtalk.DEFAULT_HTS_VOICE.decode()).name != 'mei_normal.htsvoice':
        raise RuntimeError('Unexpected HTS voice. Check attribution and licensing first.')
    cards = json.loads(args.words.read_text(encoding='utf-8-sig'))
    clips = {}
    for row in cards:
        key = row['id']
        if not re.fullmatch(r'[a-z]+-[0-9]+', key) or key in clips:
            raise ValueError(f'Invalid or duplicate ID {key}')
        example_kana = re.sub(r'\[[^|]+\|([^\]]+)\]', r'\1', row['ruby'])
        clips[key] = check(key, row['word'], row['reading'])
        clips[key + '-ex'] = check(key + '-ex', row['example'], example_kana)
    print(f'Checked {len(clips)} input readings', flush=True)
    args.output.mkdir(parents=True, exist_ok=True)
    audit = {}
    jobs = {}
    with ThreadPoolExecutor(max_workers=3) as pool:
        for key, text in clips.items():
            speed = 0.92 if key.endswith('-ex') else 0.88
            raw, rate = jtalk.tts(text, speed=speed)
            peak = np.max(np.abs(raw))
            if not np.isfinite(peak) or peak < 1:
                raise ValueError(f'{key}: no usable audio')
            # Reduce the leading/trailing HTS pauses, retaining 80 ms of padding.
            active = np.flatnonzero(np.abs(raw) > peak * .001)
            pad = int(rate * .08)
            raw = raw[max(0, active[0] - pad):active[-1] + pad + 1]
            samples = np.round(raw * (25500 / peak)).astype('<i2').tobytes()
            jobs[key] = pool.submit(encode, key, args.output, samples, rate)
            audit[key] = {'text': text, 'kana': jtalk.g2p(text, kana=True),
                          'seconds': round(raw.size / rate, 3)}
        for key, job in jobs.items():
            audit[key]['sha256'] = job.result()
    if args.audit:
        args.audit.write_text(json.dumps(audit, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Generated {len(jobs)} clips. Duration {sum(e["seconds"] for e in audit.values()):.1f}s')


if __name__ == '__main__':
    main()
