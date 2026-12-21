"""Reproduce machine-only accent hints for single headwords.

Run "python -B scripts/accent_reference.py" to check or append "--write" to update.
Use the same pyopenjtalk-plus frontend and spoken inputs as generate.py. These
are NJD accent predictions, not measurements from MP3s or verified readings.
https://github.com/tsukumijima/pyopenjtalk-plus
"""

import argparse
from importlib.metadata import PackageNotFoundError, version
import json
from pathlib import Path
import re

from generate import PROJECT_ROOT, katakana, load_clips, matches_kana
from generate_pairs import load_pairs


ENGINE = 'pyopenjtalk-plus'
RELEASE = '0.4.1.post11'
TARGET = PROJECT_ROOT / 'src' / 'accent-reference.json'
SMALL = 'ァィゥェォャュョヮ'


def mora_count(reading):
    """Count the project's kana spellings, including ッ, ン and ー as full beats."""
    kana = katakana(reading)
    if not re.fullmatch(r'[ァ-ヴー]+', kana):
        raise ValueError(f'Unsupported headword reading: {reading}')
    count = 0
    for index, char in enumerate(kana):
        if char in SMALL:
            if index == 0 or kana[index - 1] in SMALL + 'ッンー':
                raise ValueError(f'Unattached small kana: {reading}')
        else:
            count += 1
    return count


def headwords():
    """Match the independent studio slots. Linked terms share a word slot."""
    src = PROJECT_ROOT / 'src'
    docs = PROJECT_ROOT / 'docs'
    for prefix, clips, filename in (
        ('word', load_clips(src / 'words.json'), 'audio-audit.json'),
        ('pair', load_pairs(src / 'contrasts.json'), 'pair-audit.json'),
    ):
        audit = json.loads((docs / filename).read_text(encoding='utf-8-sig'))
        for key, clip in clips.items():
            if clip.kind != 'word':
                continue
            entry = audit[key]
            if (entry['text'] != clip.spoken or entry.get('source', clip.text) != clip.text
                    or entry.get('reading', clip.reading) != clip.reading
                    or not matches_kana(clip, entry['kana'])):
                raise ValueError(f'Headword audit mismatch: {prefix}:{key}')
            yield f'{prefix}:{key}', clip, entry['kana']


def reference(clip, kana, nodes, morphs):
    beats = mora_count(clip.reading)
    row = dict(word=clip.text, reading=clip.reading, spoken=clip.spoken, moras=beats, accent=None)
    if clip.spoken != clip.text:
        return dict(row, reason='合成时改用指定读音，词义与词性需人工核对。')
    if len(nodes) != 1 or len(morphs) != 1:
        return dict(row, reason='前端未识别为单个词，不能用首段音调代表整词。')
    node, morph = nodes[0], morphs[0]
    if (morph.get('is_unknown') is not False or morph.get('is_ignored') is not False
            or morph.get('surface') != clip.text or node.get('string') != clip.text
            or node.get('orig') != clip.text or node.get('is_reading_rewritten')):
        return dict(row, reason='词形或分词结果不确定。')
    if (katakana(node['read']) != katakana(clip.reading)
            or katakana(node['pron']) != katakana(kana)):
        return dict(row, reason='分析读音与词条或合成记录不一致。')
    if type(node.get('mora_size')) is not int or node['mora_size'] != beats:
        return dict(row, reason='前端拍数与假名拆分不一致。')
    accent = node.get('acc')
    if type(accent) is not int or not 0 <= accent <= beats:
        return dict(row, reason='缺少有效的音调核位置。')
    return dict(row, accent=accent)


def build(frontend):
    entries = {}
    for key, clip, kana in headwords():
        nodes, morphs = frontend(clip.spoken)
        entries[key] = reference(clip, kana, nodes, morphs)
    return {'engine': f'{ENGINE} {RELEASE}', 'entries': entries}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='Update src/accent-reference.json')
    args = parser.parse_args()
    try:
        if version(ENGINE) != RELEASE:
            parser.error(f'Requires {ENGINE}=={RELEASE}')
        from pyopenjtalk import run_frontend_detailed
    except (ImportError, PackageNotFoundError):
        parser.error(f'Install {ENGINE}=={RELEASE} in the audio production environment')
    output = build(run_frontend_detailed)
    if args.write:
        text = json.dumps(output, ensure_ascii=False, indent=2) + '\n'
        TARGET.write_text(text, encoding='utf-8', newline='\n')
    elif not TARGET.exists() or json.loads(TARGET.read_text(encoding='utf-8')) != output:
        parser.error('Machine references differ. Review the inputs before using --write.')
    rows = output['entries'].values()
    pending = sum(row['accent'] is None for row in rows)
    print(f'Headwords {len(rows)} | machine references {len(rows) - pending} | unresolved {pending}')


if __name__ == '__main__':
    main()
