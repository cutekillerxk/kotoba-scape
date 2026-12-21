"""Generate only contrast terms that lack a reusable word recording.

python scripts/generate_pairs.py src/contrasts.json src/pairs --audit docs/pair-audit.json --resume
"""
import re

from generate import Clip, DEFAULT_SPEED, main as generate, read_rows

PAIR_ID = r'[a-z]+(?:-[a-z]+)*'


class PairClip(Clip):
    @property
    def spoken(self):
        # Without context, the analyzer picks ひらく for this intransitive verb.
        if (self.key, self.text, self.reading) == ('open-door-1', '開く', 'あく'):
            return self.reading
        return self.text


def load_pairs(source, speed=None, semitones=0.0):
    clips = {}
    seen = set()
    for row in read_rows(source, speed, semitones):
        pair = row['id']
        items = row['items']
        if not re.fullmatch(PAIR_ID, pair) or pair in seen:
            raise ValueError(f'Invalid or duplicate contrast ID: {pair}')
        if not isinstance(items, list) or len(items) != 2:
            raise ValueError(f'Expected two terms: {pair}')
        seen.add(pair)
        for number, term in enumerate(items, 1):
            key = f'{pair}-{number}'
            if term['wordId'] is not None:
                if not re.fullmatch(r'[a-z]+-[0-9]{2}', term['wordId']):
                    raise ValueError(f'Invalid word link: {key}')
                continue
            text, reading = term['word'], term['reading']
            if (not isinstance(text, str) or not text.strip()
                    or not re.fullmatch(r'[ぁ-ゖァ-ヺー]+', reading)):
                raise ValueError(f'Invalid term or reading: {key}')
            clips[key] = PairClip(key, text, reading, 'word',
                                  speed or DEFAULT_SPEED['word'], semitones)
    return clips


def main(argv=None):
    generate(argv, loader=load_pairs, audit_pattern=PAIR_ID + r'-[12]', job='contrast terms')


if __name__ == '__main__':
    main()
