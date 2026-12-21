"""Render CC BY 3.0 Japanese speech with local Open JTalk and HTS Voice Mei.

python scripts/generate.py src/words.json src/audio --audit docs/audio-audit.json --resume
The planning path only needs the Python standard library. For rendering install
pyopenjtalk-plus==0.4.1.post11, NumPy and FFmpeg with libmp3lame.
"""

import argparse
from dataclasses import dataclass
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import unicodedata
from uuid import uuid4

LICENSE = 'https://creativecommons.org/licenses/by/3.0/'
SOURCE = 'https://raw.githubusercontent.com/tsukumijima/pyopenjtalk-plus/master/pyopenjtalk/htsvoice/LICENSE_mei_normal.htsvoice'
ATTR = 'HTS Voice "Mei", MMDAgent Project Team, Copyright (c) 2009-2013 Nagoya Institute of Technology'
DEFAULT_SPEED = {'word': .88, 'example': .92, 'transfer': .92}
# Resolve only the ambiguous span, keeping kanji elsewhere for natural phrasing.
READINGS = {
    'train-07-ex': ('五分', 'ごふん'),
    'cafe-03-ex': ('開きます', 'あきます'),
}
RUBY = re.compile(r'\[([^\[\]|]+)\|([^\[\]|]+)\]')


@dataclass(frozen=True)
class Clip:
    key: str
    text: str
    reading: str
    kind: str  # word, example or transfer
    speed: float

    @property
    def spoken(self):
        if self.key in READINGS:
            return self.text.replace(*READINGS[self.key])
        return self.text


def katakana(text):
    return ''.join(chr(ord(c) + 96) if 'ぁ' <= c <= 'ゖ' else c
                   for c in unicodedata.normalize('NFKC', text) if c not in '、。?!’')


def load_clips(source, transfer=False, speed=None):
    if speed is not None and not .75 <= speed <= 1.15:
        raise ValueError('--speed must be between 0.75 and 1.15')
    rows = json.loads(source.read_text(encoding='utf-8-sig'))
    if not isinstance(rows, list) or not rows:
        raise ValueError('Expected a nonempty JSON array')
    clips = {}
    pattern = r'[a-z]+' if transfer else r'[a-z]+-[0-9]+'
    for row in rows:
        key = row['id']
        if not re.fullmatch(pattern, key) or key in clips or key in ('nul', 'con', 'aux', 'prn'):
            raise ValueError(f'Invalid or duplicate ID: {key}')
        if not transfer:
            clips[key] = Clip(key, row['word'], row['reading'], 'word', speed or DEFAULT_SPEED['word'])
            key += '-ex'
        text = row['text' if transfer else 'example']
        if RUBY.sub(r'\1', row['ruby']) != text:
            raise ValueError(f'Ruby text mismatch: {key}')
        reading = RUBY.sub(r'\2', row['ruby'])
        kind = 'transfer' if transfer else 'example'
        clips[key] = Clip(key, text, reading, kind, speed or DEFAULT_SPEED[kind])
    for clip in clips.values():
        if (not isinstance(clip.text, str) or not clip.text.strip()
                or not re.fullmatch(r'[ァ-ヺー]+', katakana(clip.reading))):
            raise ValueError(f'Invalid text or reading: {clip.key}')
    return clips


def matches_kana(clip, kana):
    """Read legacy pronunciation-only records, including long vowels and particles."""
    if not isinstance(kana, str):
        return False
    actual, expected = katakana(kana), katakana(clip.reading)
    if len(actual) != len(expected):
        return False
    for i, (a, e) in enumerate(zip(actual, expected)):
        if a == e or (e, a) in {('ヂ', 'ジ'), ('ヅ', 'ズ')}:
            continue
        if clip.kind != 'word' and e == 'ハ' and a == 'ワ' and 'は' in clip.text:
            continue
        if a == 'ー' and i > 0:
            vowels = {'ウ': 'オウクスツヌフムユルグズヅブプコソトノホモヨロゴゾドボポュョ',
                      'オ': 'オト', 'イ': 'エケセテネヘメレゲゼデベペ'}
            if expected[i - 1] in vowels.get(e, ''):
                continue
        return False
    return True


def valid_duration(data, seconds):
    """Sanity-check the fixed-format MP3 without installing a decoder for planning."""
    if type(seconds) not in (float, int) or not math.isfinite(seconds) or seconds <= 0:
        return False
    if len(data) < 10 or not data.startswith(b'ID3'):
        return False
    # ID3 stores its size in four 7-bit groups. The 64 kbit/s mono stream
    # uses 192-byte MPEG-2 Layer III frames at 24 kHz (24 ms per frame).
    size = 0
    for byte in data[6:10]:
        size = (size << 7) | byte
    payload = data[10 + size:]
    if not payload.startswith(b'\xff\xf3\x84') or len(payload) % 192 or payload[3] & 0xc0 != 0xc0:
        return False
    # Permit encoder delay, padding and an optional Xing/Info frame.
    return abs(len(payload) / 8000 - seconds) <= .12


def stale_reason(clip, path, entry):
    if not path.is_file() or not path.stat().st_size:
        return 'missing audio'
    if not isinstance(entry, dict):
        return 'missing audit'
    if entry.get('text') != clip.spoken or entry.get('source', clip.text) != clip.text:
        return 'text changed'
    if entry.get('reading', clip.reading) != clip.reading or not matches_kana(clip, entry.get('kana')):
        return 'reading changed'
    previous_speed = entry.get('speed', DEFAULT_SPEED[clip.kind])
    if type(previous_speed) not in (float, int) or previous_speed != clip.speed:
        return 'speed changed'
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != entry.get('sha256'):
        return 'hash mismatch'
    if not valid_duration(data, entry.get('seconds')):
        return 'invalid MP3 or duration'
    return None


def synthesize(clip):
    # A complete --resume run can exit without importing these dependencies.
    import numpy as np
    import pyopenjtalk as jtalk

    if Path(os.fsdecode(getattr(jtalk, 'DEFAULT_HTS_VOICE', ''))).name != 'mei_normal.htsvoice':
        raise RuntimeError('Unexpected HTS voice. Check attribution and licensing first.')
    text = clip.spoken
    kana = jtalk.g2p(text, kana=True)
    actual = ''.join(node['read'] for node in jtalk.run_frontend(text))
    if clip.key == 'night-13-ex' and '千発' in text:
        if 'センパツ' not in kana:
            raise ValueError('千発 should be pronounced せんぱつ')
        actual = actual.replace('センハツ', 'センパツ')
    if katakana(actual) != katakana(clip.reading) or not matches_kana(clip, kana):
        raise ValueError(f'Check reading {clip.reading} vs {actual} ({kana})')
    sentences = [text]
    if clip.kind == 'transfer':
        sentences = [s + '。' for s in text.split('。') if s.strip()]
    parts = []
    for sentence in sentences:
        raw, rate = jtalk.tts(sentence, speed=clip.speed)
        peak = np.max(np.abs(raw))
        if not np.isfinite(peak) or peak < 1:
            raise ValueError('No usable audio')
        active = np.flatnonzero(np.abs(raw) > peak * .001)
        pad = int(rate * .08)
        raw = raw[max(0, active[0] - pad):active[-1] + pad + 1]
        if parts:
            parts.append(np.zeros(int(rate * .20)))
        parts.append(raw / peak if clip.kind == 'transfer' else raw)
    waveform = np.concatenate(parts)
    gain = 25500 if clip.kind == 'transfer' else 25500 / peak
    samples = np.round(waveform * gain).astype('<i2').tobytes()
    return samples, rate, kana, round(waveform.size / rate, 3)


def render(clip, temp_path):
    samples, rate, kana, seconds = synthesize(clip)
    args = [
        'ffmpeg', '-nostdin', '-loglevel', 'error', '-xerror', '-f', 's16le',
        '-ar', str(rate), '-ac', '1', '-i', 'pipe:0', '-ar', '24000',
        '-c:a', 'libmp3lame', '-b:a', '64k', '-id3v2_version', '3',
        '-metadata', f'title=KotobaScape {clip.key} (synthetic speech)',
        '-metadata', f'artist={ATTR}', '-metadata', f'copyright=CC BY 3.0 {LICENSE}',
        '-metadata', f'comment=Synthesized with Open JTalk and converted to MP3. Voice license: {SOURCE}',
        str(temp_path),
    ]
    subprocess.run(args, input=samples, check=True)
    return kana, seconds


def checkpoint(clip, output, report, audit):
    """Stage both files beside their targets. Roll back if publishing the audit fails.

    If interrupted between the two replacements, --resume checks the actual
    file's hash, so an old audit cannot certify unrelated new audio.
    """
    suffix = uuid4().hex
    path = output / f'{clip.key}.mp3'
    mp3 = output / f'.{clip.key}-{suffix}.mp3'
    previous = output / f'.{clip.key}-{suffix}.bak'
    journal = report.with_name(f'.{report.name}-{suffix}.tmp')
    try:
        kana, seconds = render(clip, mp3)
        entry = {'text': clip.spoken, 'kana': kana, 'seconds': seconds,
                 'sha256': hashlib.sha256(mp3.read_bytes()).hexdigest(),
                 'source': clip.text, 'reading': clip.reading, 'speed': clip.speed}
        error = stale_reason(clip, mp3, entry)
        if error:
            raise ValueError(error)
        updated = {**audit, clip.key: entry}
        with journal.open('x', encoding='utf-8', newline='\n') as handle:
            json.dump(updated, handle, ensure_ascii=False, indent=2, allow_nan=False)
            handle.write('\n')
            handle.flush()
            os.fsync(handle.fileno())
        try:
            if path.exists():
                shutil.copy2(path, previous)
            mp3.replace(path)
        except OSError:
            previous.unlink(missing_ok=True)
            raise
        try:
            journal.replace(report)
        except OSError:
            if previous.exists():
                previous.replace(path)
            else:
                path.unlink(missing_ok=True)
            raise
        audit[clip.key] = entry
        previous.unlink(missing_ok=True)
    finally:
        mp3.unlink(missing_ok=True)
        journal.unlink(missing_ok=True)


def run(args, transfer=False):
    source, output = args.source, args.output
    report = args.audit or output / 'audit.json'
    if report.resolve() == source.resolve() or report.suffix.lower() != '.json':
        raise ValueError('Supply a separate JSON audit path')
    clips = load_clips(source, transfer, args.speed)
    selected = set(args.only or clips)
    unknown = selected.difference(clips)
    if unknown:
        raise ValueError('Unknown --only key(s): ' + ', '.join(sorted(unknown)))
    audit = json.loads(report.read_text(encoding='utf-8-sig')) if report.exists() else {}
    key_pattern = r'[a-z]+' if transfer else r'[a-z]+-[0-9]+(?:-ex)?'
    if not isinstance(audit, dict) or any(not re.fullmatch(key_pattern, key) for key in audit):
        raise ValueError('Expected an audio audit for this kind of clip')
    plan = []
    for key, clip in clips.items():
        if key not in selected:
            continue
        path = output / (key + '.mp3')
        reason = stale_reason(clip, path, audit.get(key))
        if args.resume and not reason:
            continue
        plan.append(clip)
        print(f'{key}: {reason or "forced rebuild"}')
    skipped = len(selected) - len(plan)
    print(f'Selected {len(selected)} | skip {skipped} | render {len(plan)}', flush=True)
    if args.dry_run or not plan:
        return
    output.mkdir(parents=True, exist_ok=True)
    report.parent.mkdir(parents=True, exist_ok=True)
    # Single writer; commit in source order and stop on failure. A new invocation
    # with --resume skips every clip whose checkpoint was already completed.
    for clip in plan:
        try:
            checkpoint(clip, output, report, audit)
        except Exception as exc:
            raise RuntimeError(f'{clip.key}: {exc}. Fix the cause and rerun with --resume.') from exc
        print(f'Saved {clip.key}', flush=True)


def main(argv=None, *, transfer=False):
    job = 'listening exercises' if transfer else 'words and examples'
    parser = argparse.ArgumentParser(description=f'Render {job} with Open JTalk and HTS Voice Mei.')
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--audit', type=Path, help='Checkpoint JSON, default OUTPUT/audit.json')
    parser.add_argument('--speed', type=float,
                        help='Synthesis speed 0.75 to 1.15 (defaults: words 0.88, sentences 0.92)')
    parser.add_argument('--only', action='append', metavar='KEY',
                        help='Exact key, e.g. train-01, train-01-ex or train. Repeatable.')
    parser.add_argument('--resume', action='store_true',
                        help='Skip selected files whose text, reading and SHA-256 are current')
    parser.add_argument('--dry-run', action='store_true',
                        help='List work without synthesizing or writing anything')
    args = parser.parse_args(argv)
    try:
        run(args, transfer)
    except (OSError, ValueError, KeyError, TypeError, RuntimeError) as exc:
        parser.exit(1, f'Error: {exc}\n')


if __name__ == '__main__':
    main()
