"""Build only local preview clips, reusing matching official MP3s without writing to src/."""
import json
from pathlib import Path
import re
import subprocess
from uuid import uuid4

import generate


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'preview' / 'pronunciation'
GROUPS = json.loads((ROOT / 'studio' / 'samples' / 'terms.json').read_bytes())
TERMS = [term for group in GROUPS for term in group['terms']]


def clips(root, out):
    out.mkdir(parents=True, exist_ok=True)
    official = json.loads((root / 'docs' / 'pair-audit.json').read_bytes())
    report = out / 'audit.json'
    audit = json.loads(report.read_bytes()) if report.exists() else {}
    for term in TERMS:
        key = term['key']
        if not re.fullmatch(r'[a-z]+(?:-[a-z]+)*(-[12])?', key):
            raise ValueError(f'Invalid listening key: {key}')
        spoken = term.get('spoken')
        clip = generate.Clip(key, spoken or term['word'], spoken or term['reading'], 'word', .88)
        src = root / 'src' / 'pairs' / (key + '.mp3')
        if not term.get('pair') or generate.stale_reason(clip, src, official.get(key)):
            src = out / (key + '.mp3')
            if generate.stale_reason(clip, src, audit.get(key)):
                # A phonetic spelling may improve kana matching. It must not
                # change the engine's pronunciation or accent labels.
                if spoken:
                    import pyopenjtalk as jt
                    if jt.extract_fullcontext(term['word']) != jt.extract_fullcontext(spoken):
                        raise RuntimeError(f"Please recheck the pronunciation of {term['word']}")
                generate.checkpoint(clip, out, report, audit)
        yield src


def comparison(sources, out):
    """Join decoded, gapless mono PCM for a quick A/B listen with longer gaps between pairs."""
    raw = bytearray()
    for i, src in enumerate(sources):
        if i:
            raw.extend(bytes(2 * (8400 if i % 2 else 18000)))  # 350 ms or 750 ms
        raw.extend(subprocess.check_output([
            'ffmpeg', '-nostdin', '-loglevel', 'error', '-xerror', '-i', str(src),
            '-ar', '24000', '-ac', '1', '-f', 's16le', 'pipe:1',
        ]))
    target = out / 'comparison.mp3'
    temp = out / f'.{uuid4().hex}.mp3'
    try:
        subprocess.run([
            'ffmpeg', '-nostdin', '-loglevel', 'error', '-xerror', '-f', 's16le',
            '-ar', '24000', '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '64k',
            '-id3v2_version', '3', '-metadata', 'title=KotobaScape Japanese listening (synthetic speech)',
            '-metadata', f'artist={generate.ATTR}',
            '-metadata', f'copyright=CC BY 3.0 {generate.LICENSE}',
            '-metadata', f'comment=Open JTalk recordings joined by KotobaScape contributors. Voice license: {generate.SOURCE}',
            str(temp),
        ], input=raw, check=True)
        if not generate.valid_duration(temp.read_bytes(), len(raw) / 48000):
            raise ValueError('Incomplete comparison audio')
        temp.replace(target)
    finally:
        temp.unlink(missing_ok=True)


if __name__ == '__main__':
    samples = list(clips(ROOT, OUT))
    comparison(samples, OUT)
    print(json.dumps([path.stem for path in samples if path.parent == OUT]))
