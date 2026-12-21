"""Offline preview tests. Do not call a speech engine or modify project audio."""

import json
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import listening_lab as lab


class ListeningLabTests(unittest.TestCase):
    def test_contrasts(self):
        readings = [term['reading'] for term in lab.TERMS]
        self.assertEqual(len(readings), 10)
        for short, long, extra in zip(readings[::2], readings[1::2], 'いあーっっ'):
            with self.subTest(long=long):
                self.assertEqual(long.replace(extra, '', 1), short)
                self.assertEqual(len(long), len(short) + 1)

    def test_reuse_official_and_resume_preview(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            official = root / 'src' / 'pairs'
            official.mkdir(parents=True)
            out = root / 'preview' / 'pronunciation'
            (root / 'docs').mkdir()
            report = root / 'docs' / 'pair-audit.json'
            shutil.copy(ROOT / 'docs' / report.name, report)
            keys = ['uncle-grandfather-1', 'uncle-grandfather-2', 'ticket-stamp-2']
            for key in keys:
                shutil.copy(ROOT / 'src' / 'pairs' / f'{key}.mp3', official)

            seconds = json.loads(report.read_bytes())[keys[0]]['seconds']

            def render(clip, target):
                self.assertEqual((clip.speed, clip.semitones), (.88, 0))
                shutil.copy(official / f'{keys[0]}.mp3', target)
                return lab.generate.katakana(clip.reading), seconds

            with patch.dict(sys.modules, {'pyopenjtalk': Mock()}), \
                    patch.object(lab.generate, 'render', side_effect=render) as synthesize:
                samples = list(lab.clips(root, out))
                reused = [path.stem for path in samples if path.parent == official]
                self.assertEqual(reused, keys)
                self.assertEqual(synthesize.call_count, 7)
                synthesize.reset_mock()
                self.assertEqual(list(lab.clips(root, out)), samples)
                synthesize.assert_not_called()
                (out / 'beer.mp3').write_bytes(b'broken')
                self.assertEqual(list(lab.clips(root, out)), samples)
                synthesize.assert_called_once()
                self.assertEqual(synthesize.call_args.args[0].key, 'beer')

    def test_refuse_changed_long_vowel_labels(self):
        voice = Mock()
        voice.extract_fullcontext.side_effect = [['original'], ['changed']]
        with TemporaryDirectory() as directory, patch.dict(sys.modules, {'pyopenjtalk': voice}), \
                patch.object(lab, 'TERMS', [lab.TERMS[3]]):
            with self.assertRaisesRegex(RuntimeError, 'おばあさん'):
                list(lab.clips(ROOT, Path(directory)))
