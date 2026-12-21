"""Contrast speech checks run offline without loading a TTS engine."""
import contextlib
from dataclasses import replace
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import generate
import generate_pairs

SOURCE = Path('src/contrasts.json')
FOLDER = Path('src/pairs')
REPORT = Path('docs/pair-audit.json')


class PairAudioTests(unittest.TestCase):
    def test_new_and_reused_clips_are_disjoint_and_match_their_terms(self):
        cards = json.loads(SOURCE.read_text(encoding='utf-8'))
        linked = {w['id']: w for w in json.loads(Path('src/words.json').read_text(encoding='utf-8'))}
        planned = {}
        for card in cards:
            for index, term in enumerate(card['items'], 1):
                key = f"{card['id']}-{index}"
                if term['wordId'] is None:
                    planned[key] = term
                else:
                    word = linked[term['wordId']]
                    self.assertEqual((word['word'], word['reading']), (term['word'], term['reading']))
                    self.assertTrue(Path('src/audio', term['wordId'] + '.mp3').is_file())
                    self.assertFalse((FOLDER / (key + '.mp3')).exists())
        clips = generate_pairs.load_pairs(SOURCE)
        audit = json.loads(REPORT.read_text(encoding='utf-8'))
        self.assertEqual(set(clips), set(planned))
        self.assertEqual(set(audit), set(planned))
        self.assertEqual({p.stem for p in FOLDER.glob('*.mp3')}, set(planned))
        for key, clip in clips.items():
            with self.subTest(key=key):
                entry = audit[key]
                self.assertEqual(entry['source'], planned[key]['word'])
                self.assertEqual(entry['reading'], planned[key]['reading'])
                self.assertEqual(entry['text'], clip.spoken)
                self.assertTrue(.75 <= entry['speed'] <= 1.15)
                self.assertTrue(-4 <= entry.get('semitones', 0) <= 4)
                current = replace(clip, speed=entry['speed'], semitones=entry.get('semitones', 0))
                file = FOLDER / (key + '.mp3')
                self.assertIsNone(generate.stale_reason(current, file, entry))
                data = file.read_bytes()
                self.assertIn(f'KotobaScape {key} (synthetic speech)'.encode(), data)
                self.assertIn(generate.ATTR.encode(), data)
                self.assertIn(generate.LICENSE.encode(), data)

    def test_ambiguous_reading_and_one_mora_difference(self):
        clips = generate_pairs.load_pairs(SOURCE)
        door = clips['open-door-1']
        self.assertEqual((door.text, door.spoken, door.reading), ('開く', 'あく', 'あく'))
        self.assertFalse(generate.matches_kana(door, 'ヒラク'))
        short = clips['uncle-grandfather-1']
        long = clips['uncle-grandfather-2']
        for kana in ('オジイサン', 'オジーサン'):
            self.assertTrue(generate.matches_kana(long, kana))
            self.assertFalse(generate.matches_kana(short, kana))
        self.assertFalse(generate.matches_kana(long, 'オジサン'))

    def test_plan_does_not_need_optional_dependencies_or_touch_live_clips(self):
        audit = json.loads(REPORT.read_text(encoding='utf-8'))
        result = subprocess.run([
            sys.executable, '-B', '-S', str(SCRIPTS / 'generate_pairs.py'),
            str(SOURCE), str(FOLDER), '--audit', str(REPORT), '--resume', '--dry-run',
        ], capture_output=True, text=True, check=True)
        count = len(audit)
        self.assertIn(f'Selected {count} | skip {count} | render 0', result.stdout)

    def test_only_resume_speed_and_pitch_share_the_card_checkpoint_pipeline(self):
        audit = json.loads(REPORT.read_text(encoding='utf-8'))
        keys = []

        def fake_render(clip, destination):
            keys.append(clip.key)
            destination.write_bytes((FOLDER / (clip.key + '.mp3')).read_bytes())
            return audit[clip.key]['kana'], audit[clip.key]['seconds']

        with tempfile.TemporaryDirectory() as temp, \
                patch.object(generate, 'render', fake_render), \
                contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            output = Path(temp) / 'clips'
            report = Path(temp) / 'review.json'
            base = [str(SOURCE), str(output), '--audit', str(report), '--resume']
            # A linked clip already exists in src/audio and should never be duplicated.
            with self.assertRaises(SystemExit):
                generate_pairs.main([*base, '--only', 'board-exit-1'])
            self.assertFalse(output.exists())
            args = [*base, '--only', 'open-door-1', '--only', 'ticket-stamp-1']
            generate_pairs.main([*args, '--dry-run'])
            self.assertFalse(report.exists())
            generate_pairs.main(args)
            generate_pairs.main(args)
            self.assertCountEqual(keys, ['open-door-1', 'ticket-stamp-1'])
            one = [*base, '--only', 'open-door-1', '--speed', '0.82', '--semitones', '-1.5']
            generate_pairs.main(one)
            generate_pairs.main(one)
            self.assertEqual(len(keys), 3)
            saved = json.loads(report.read_text(encoding='utf-8'))
            self.assertEqual(saved['open-door-1']['speed'], .82)
            self.assertEqual(saved['open-door-1']['semitones'], -1.5)
            self.assertEqual(saved['ticket-stamp-1']['speed'], .88)
            with self.assertRaises(SystemExit):
                generate_pairs.main([*base, '--semitones', '5'])
            with self.assertRaises(SystemExit):
                generate_pairs.main([*base, '--speed', '0.7'])
