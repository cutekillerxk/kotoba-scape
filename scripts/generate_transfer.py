"""Render listening questions. Place this script beside generate.py.

python scripts/generate_transfer.py src/listen.json src/transfer --audit docs/transfer-audit.json
"""
import argparse
import json
from pathlib import Path
import re

import numpy as np
from generate import check, encode, jtalk


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('questions', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--audit', type=Path)
    args = parser.parse_args()
    if Path(jtalk.DEFAULT_HTS_VOICE.decode()).name != 'mei_normal.htsvoice':
        raise RuntimeError('Unexpected HTS voice. Verify attribution first.')

    args.output.mkdir(parents=True, exist_ok=True)
    audit = {}
    for row in json.loads(args.questions.read_text(encoding='utf-8-sig')):
        key = row['id']
        if not re.fullmatch(r'[a-z]+', key) or key in audit:
            raise ValueError(f'Invalid or duplicate ID: {key}')
        markup = r'\[([^|]+)\|([^\]]+)\]'
        if re.sub(markup, r'\1', row['ruby']) != row['text']:
            raise ValueError(f'Ruby text mismatch: {key}')
        kana = re.sub(markup, r'\2', row['ruby'])
        text = check(key, row['text'], kana)
        segments = []
        for sentence in text.split('。'):
            if not sentence.strip():
                continue
            raw, rate = jtalk.tts(sentence + '。', speed=.92)
            peak = np.max(np.abs(raw))
            if not np.isfinite(peak) or peak < 1:
                raise ValueError(f'{key}: no usable audio')
            active = np.flatnonzero(np.abs(raw) > peak * .001)
            pad = int(rate * .08)
            if segments:
                segments.append(np.zeros(int(rate * .20)))
            segments.append(raw[max(0, active[0] - pad):active[-1] + pad + 1] / peak)
        waveform = np.concatenate(segments)
        samples = np.round(waveform * 25500).astype('<i2').tobytes()
        digest = encode(key, args.output, samples, rate)
        audit[key] = {'text': row['text'], 'kana': jtalk.g2p(text, kana=True),
                      'seconds': round(waveform.size / rate, 3), 'sha256': digest}
    if args.audit:
        args.audit.write_text(json.dumps(audit, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
