"""Render CC BY 3.0 Japanese speech with local Open JTalk and HTS Voice Mei.

python scripts/generate.py src/words.json src/audio --audit docs/audio-audit.json --resume
The planning path only needs the Python standard library. For rendering install
pyopenjtalk-plus==0.4.1.post11, NumPy and FFmpeg with libmp3lame.
"""

import argparse
from dataclasses import dataclass, replace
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

PROJECT_ROOT = Path(__file__).resolve().parents[1]
# Keep in sync with src/catalog-index.mjs. File keys cannot escape their
# directory, alias Windows devices or use a word's reserved '-ex' suffix.
MATERIAL_ID = r'(?!(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|constructor)$)[a-z][a-z0-9]*(?:-[a-z0-9]+)*'
WORD_ID = r'(?!.*-ex$)[a-z][a-z0-9]*(?:-[a-z0-9]+)+'
OFFICIAL_AUDITS = {
    'audio': 'audio-audit.json',
    'transfer': 'transfer-audit.json',
    'pairs': 'pair-audit.json',
}
LICENSE = 'https://creativecommons.org/licenses/by/3.0/'
SOURCE = 'https://raw.githubusercontent.com/tsukumijima/pyopenjtalk-plus/master/pyopenjtalk/htsvoice/LICENSE_mei_normal.htsvoice'
ATTR = 'HTS Voice "Mei", MMDAgent Project Team, Copyright (c) 2009-2013 Nagoya Institute of Technology'
DEFAULT_SPEED = {'word': .88, 'example': 1.0, 'transfer': .92}
# Audits predating explicit speed fields used the original sentence setting.
LEGACY_SPEED = {'word': .88, 'example': .92, 'transfer': .92}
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
    semitones: float = 0.0

    @property
    def spoken(self):
        if self.kind == 'example' and self.key in READINGS:
            return self.text.replace(*READINGS[self.key])
        return self.text


def katakana(text):
    return ''.join(chr(ord(c) + 96) if 'ぁ' <= c <= 'ゖ' else c
                   for c in unicodedata.normalize('NFKC', text) if c not in '、。?!’')


def read_rows(source, speed, semitones):
    if speed is not None and not .75 <= speed <= 1.15:
        raise ValueError('--speed must be between 0.75 and 1.15')
    if type(semitones) not in (int, float) or not -4 <= semitones <= 4:
        raise ValueError('--semitones must be between -4 and 4')
    rows = json.loads(source.read_text(encoding='utf-8-sig'))
    if not isinstance(rows, list) or not rows:
        raise ValueError('Expected a nonempty JSON array')
    return rows


def load_clips(source, transfer=False, speed=None, semitones=0.0):
    rows = read_rows(source, speed, semitones)
    clips = {}
    pattern = MATERIAL_ID if transfer else WORD_ID
    for row in rows:
        key = row['id']
        if not isinstance(key, str) or not re.fullmatch(pattern, key) or key in clips:
            raise ValueError(f'Invalid or duplicate ID: {key}')
        if not transfer:
            clips[key] = Clip(key, row['word'], row['reading'], 'word',
                              speed or DEFAULT_SPEED['word'], semitones)
            key += '-ex'
        text = row['text' if transfer else 'example']
        if RUBY.sub(r'\1', row['ruby']) != text:
            raise ValueError(f'Ruby text mismatch: {key}')
        reading = RUBY.sub(r'\2', row['ruby'])
        kind = 'transfer' if transfer else 'example'
        clips[key] = Clip(key, text, reading, kind, speed or DEFAULT_SPEED[kind], semitones)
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
    # Spelled じい, realized as じー. Keep the long vowel distinct from おじさん.
    if clip.key == 'uncle-grandfather-2' and expected == 'オジイサン' and actual == 'オジーサン':
        return True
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


def recorded_speed(clip, entry):
    if not isinstance(entry, dict):
        return None
    value = entry.get('speed', LEGACY_SPEED[clip.kind])
    return value if type(value) in (float, int) and .75 <= value <= 1.15 else None


def recorded_pitch(entry):
    if not isinstance(entry, dict):
        return None
    value = entry.get('semitones', 0)
    return value if type(value) in (float, int) and -4 <= value <= 4 else None


def stale_reason(clip, path, entry):
    if not path.is_file() or not path.stat().st_size:
        return 'missing audio'
    if not isinstance(entry, dict):
        return 'missing audit'
    if entry.get('text') != clip.spoken or entry.get('source', clip.text) != clip.text:
        return 'text changed'
    if entry.get('reading', clip.reading) != clip.reading or not matches_kana(clip, entry.get('kana')):
        return 'reading changed'
    if recorded_speed(clip, entry) != clip.speed:
        return 'speed changed'
    if recorded_pitch(entry) != clip.semitones:
        return 'semitones changed'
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
        raw, rate = jtalk.tts(sentence, speed=clip.speed, half_tone=clip.semitones)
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
                 'source': clip.text, 'reading': clip.reading, 'speed': clip.speed,
                 'semitones': clip.semitones}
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


def audit_target(output, requested, channel):
    """Bind each published folder to its generator and audit, in both directions."""
    destination = output.resolve()
    report = requested or output / 'audit.json'
    resolved_report = report.resolve()
    for folder, filename in OFFICIAL_AUDITS.items():
        official = (PROJECT_ROOT / 'docs' / filename).resolve()
        if destination == (PROJECT_ROOT / 'src' / folder).resolve():
            if channel != folder:
                raise ValueError(f'Wrong generator for src/{folder}')
            if requested is not None and resolved_report != official:
                raise ValueError(f'src/{folder} requires --audit docs/{filename}')
            if not official.is_file():
                raise ValueError(f'Missing official audit: docs/{filename}')
            return official, True
        if resolved_report == official:
            raise ValueError(f'docs/{filename} is reserved for src/{folder}')
    return report, False


def run(args, transfer=False, *, loader=None, audit_pattern=None):
    source, output = args.source, args.output
    channel = 'pairs' if loader is not None else 'transfer' if transfer else 'audio'
    report, official = audit_target(output, args.audit, channel)
    if report.resolve() == source.resolve() or report.suffix.lower() != '.json':
        raise ValueError('Supply a separate JSON audit path')
    pitch = 0.0 if args.semitones is None else args.semitones
    if loader is None:
        clips = load_clips(source, transfer, args.speed, pitch)
    else:
        clips = loader(source, args.speed, pitch)
    selected = set(args.only or clips)
    unknown = selected.difference(clips)
    if unknown:
        raise ValueError('Unknown --only key(s): ' + ', '.join(sorted(unknown)))
    audit = json.loads(report.read_text(encoding='utf-8-sig')) if official or report.exists() else {}
    # Extended identifiers can have the same shape across channels. Accept
    # those only when declared by this source. Permit legacy orphan records
    # in their respective channels so a partial repair need not discard them.
    key_pattern = audit_pattern or (r'[a-z]+' if transfer else r'[a-z]+-[0-9]+(?:-ex)?')
    if not isinstance(audit, dict) or any(
            key not in clips and not re.fullmatch(key_pattern, key) for key in audit):
        raise ValueError('Expected an audio audit for this kind of clip')
    plan = []
    for key, clip in clips.items():
        if key not in selected:
            continue
        entry = audit.get(key)
        path = output / (key + '.mp3')
        if official and path.is_file() and not isinstance(entry, dict):
            raise ValueError(f'Missing official audit entry for {key}. Restore it before rebuilding.')
        # Keep approved settings on repairs. In preview folders only examples
        # inherit their speed, so rerunning a trial still resets the other knobs.
        if args.speed is None and (official or clip.kind == 'example'):
            previous = recorded_speed(clip, entry)
            if previous is not None:
                clip = replace(clip, speed=previous)
        if official and args.semitones is None:
            previous_pitch = recorded_pitch(entry)
            if previous_pitch is not None:
                clip = replace(clip, semitones=previous_pitch)
        reason = stale_reason(clip, path, entry)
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


def main(argv=None, *, transfer=False, loader=None, audit_pattern=None, job=None):
    job = job or ('listening exercises' if transfer else 'words and examples')
    parser = argparse.ArgumentParser(description=f'Render {job} with Open JTalk and HTS Voice Mei.')
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--audit', type=Path, help='Checkpoint JSON (published audio uses its '
                        'matching docs audit, other outputs default to OUTPUT/audit.json)')
    parser.add_argument('--speed', type=float,
                        help='Speed 0.75 to 1.15. Published clips and preview examples keep '
                             'their speed. Defaults: terms 0.88, examples 1.00, listening 0.92')
    parser.add_argument('--semitones', type=float,
                        help='Pitch shift from -4 to 4 semitones. Published clips keep their '
                             'pitch unless overridden. New and preview clips default to 0')
    parser.add_argument('--only', action='append', metavar='KEY',
                        help='Exact clip key as shown by --dry-run. Repeatable.')
    parser.add_argument('--resume', action='store_true',
                        help='Skip clips with current text, reading, speed, pitch and audio')
    parser.add_argument('--dry-run', action='store_true',
                        help='List work without synthesizing or writing anything')
    args = parser.parse_args(argv)
    try:
        run(args, transfer, loader=loader, audit_pattern=audit_pattern)
    except (OSError, ValueError, KeyError, TypeError, RuntimeError) as exc:
        parser.exit(1, f'Error: {exc}\n')


if __name__ == '__main__':
    main()
