"""Check the exported accent hints without importing the optional TTS stack."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import accent_reference as refs
from generate import Clip


class AccentReferenceTests(unittest.TestCase):
    def test_all_and_only_independent_headwords_have_reproducible_inputs(self):
        table = json.loads(refs.TARGET.read_text(encoding='utf-8'))
        self.assertEqual(table['engine'], f'{refs.ENGINE} {refs.RELEASE}')
        entries = table['entries']
        clips = {key: clip for key, clip, _ in refs.headwords()}
        self.assertEqual(set(entries), set(clips))
        for key, clip in clips.items():
            with self.subTest(key=key):
                row = entries[key]
                self.assertEqual((row['word'], row['reading'], row['spoken']),
                                 (clip.text, clip.reading, clip.spoken))
                self.assertIs(type(row['moras']), int)
                self.assertEqual(row['moras'], refs.mora_count(clip.reading))
                if row['accent'] is None:
                    self.assertTrue(row['reason'].strip())
                else:
                    self.assertEqual(clip.spoken, clip.text)
                    self.assertIs(type(row['accent']), int)
                    self.assertTrue(0 <= row['accent'] <= row['moras'])
                    self.assertNotIn('reason', row)

    def test_pinned_frontend_examples_distinguish_flat_from_unresolved(self):
        entries = json.loads(refs.TARGET.read_text(encoding='utf-8'))['entries']
        self.assertEqual(entries['word:train-01']['accent'], 0)
        self.assertEqual(entries['word:rain-02']['accent'], 1)
        self.assertEqual(entries['word:cafe-01']['accent'], 3)
        self.assertEqual(entries['word:food-16']['accent'], 2)
        self.assertEqual(entries['pair:open-door-1']['spoken'], 'あく')
        for key in ('word:train-16', 'word:cafe-16', 'word:rain-06', 'word:food-14',
                    'pair:open-door-1'):
            self.assertIsNone(entries[key]['accent'], key)

    def test_mora_count_joins_small_kana_and_keeps_special_beats(self):
        for reading, beats in [('でんしゃ', 3), ('きゅうこう', 4), ('しゅっぱつ', 4),
                               ('コーヒー', 4), ('ﾌｧﾝ', 2), ('おじさん', 4), ('おじいさん', 5),
                               ('トイレットペーパー', 9), ('スープ', 3), ('てぃっしゅ', 3)]:
            self.assertEqual(refs.mora_count(reading), beats, reading)
        for reading in ('', '駅', 'ゅう', 'っょ', 'シャュ'):
            with self.assertRaises(ValueError):
                refs.mora_count(reading)

    def test_single_node_must_agree_with_spelling_reading_pronunciation_and_moras(self):
        clip = Clip('train-01', '電車', 'でんしゃ', 'word', .88)
        node = dict(string='電車', orig='電車', read='デンシャ', pron='デンシャ', acc=0,
                    mora_size=3, is_reading_rewritten=False)
        morph = dict(surface='電車', is_unknown=False, is_ignored=False)

        def check(nodes, morphs):
            return refs.reference(clip, 'デンシャ', nodes, morphs)['accent']

        self.assertEqual(check([node], [morph]), 0)
        self.assertEqual(check([{**node, 'acc': 3}], [morph]), 3)
        self.assertIsNone(check([], []))
        self.assertIsNone(check([node, node], [morph]))
        self.assertIsNone(check([node], [morph, morph]))
        for field in ('is_unknown', 'is_ignored'):
            self.assertIsNone(check([node], [{**morph, field: True}]))
        for update in [dict(acc=True), dict(acc=None), dict(acc=-1), dict(acc=4),
                       dict(acc=1.5), dict(read='デンキ'), dict(pron='デンキ'), dict(mora_size=4),
                       dict(string='電気'), dict(orig='電気'), dict(is_reading_rewritten=True)]:
            self.assertIsNone(check([{**node, **update}], [morph]), update)


if __name__ == '__main__':
    unittest.main()
