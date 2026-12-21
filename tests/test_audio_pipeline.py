"""Exercise the local audio pipeline with the standard library only."""
import contextlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import generate
import generate_pairs


class AudioPipelineTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.out = Path(directory.name) / 'clips'
        self.report = self.out / 'audit.json'
        self.keys = []

    def fake_render(self, clip, destination):
        # Borrow the corpus MP3s and audit values instead of requiring the engine.
        self.keys.append(clip.key)
        audit = json.loads(Path('docs/audio-audit.json').read_text(encoding='utf-8'))
        entry = audit[clip.key]
        destination.write_bytes(Path('src/audio', clip.key + '.mp3').read_bytes())
        return entry['kana'], entry['seconds']

    def execute(self, *args, render=None):
        output = io.StringIO()
        with patch.object(generate, 'render', render or self.fake_render), \
                contextlib.redirect_stdout(output):
            generate.main(['src/words.json', str(self.out), *args])
        return output.getvalue()

    def test_official_audits_explicit_and_automatic_without_synthesis_dependencies(self):
        for script, data, folder, audit in (
            ('generate.py', 'words', 'audio', 'audio'),
            ('generate_transfer.py', 'listen', 'transfer', 'transfer'),
            ('generate_pairs.py', 'contrasts', 'pairs', 'pair'),
        ):
            rows = json.loads(Path(f'src/{data}.json').read_bytes())
            count = (len(rows) * 2 if folder == 'audio' else len(rows) if folder == 'transfer'
                     else sum(term['wordId'] is None for row in rows for term in row['items']))
            self.assertGreater(count, 0)
            # Never render against the committed corpus, even if a check regresses.
            report = Path(f'docs/{audit}-audit.json')
            command = [
                sys.executable, '-B', '-S', str(SCRIPTS / script), f'src/{data}.json',
                f'src/{folder}', '--resume', '--dry-run',
            ]
            result = subprocess.run([*command, '--audit', str(report)],
                                    capture_output=True, text=True, check=True)
            # Absolute paths still select the correct audit from a different cwd.
            command[4:6] = [str(Path(p).resolve()) for p in command[4:6]]
            auto = subprocess.run(command, cwd=self.out.parent,
                                  capture_output=True, text=True, check=True)
            self.assertEqual(auto.stdout, result.stdout)
            self.assertIn(f'Selected {count} | skip {count} | render 0', result.stdout)

    def test_official_profiles_survive_resume_repairs_and_single_parameter_overrides(self):
        root = self.out.parent
        (root / 'docs').mkdir()
        for folder, data, settings in (
            ('audio', 'words', {'train-01': (.80, -1.5), 'train-01-ex': (1.05, 2.5)}),
            ('pairs', 'contrasts', {'open-door-1': (.82, -3)}),
            ('transfer', 'listen', {'train': (.96, 1)}),
        ):
            output = root / 'src' / folder
            output.mkdir(parents=True)
            report = Path('docs', generate.OFFICIAL_AUDITS[folder])
            entries = json.loads(report.read_bytes())
            args = [f'src/{data}.json', str(output), '--resume']
            for key, (speed, pitch) in settings.items():
                args.extend(['--only', key])
                entries[key].update(speed=speed, semitones=pitch)
                filename = key + '.mp3'
                (output / filename).write_bytes(Path('src', folder, filename).read_bytes())
            (root / report).write_text(json.dumps(entries), encoding='utf-8')

            def planned(*options):
                with patch.object(generate, 'PROJECT_ROOT', root), \
                        patch.object(generate, 'checkpoint') as save, \
                        contextlib.redirect_stdout(io.StringIO()):
                    if folder == 'pairs':
                        generate_pairs.main([*args, *options])
                    else:
                        generate.main([*args, *options], transfer=folder == 'transfer')
                clips = [call.args[0] for call in save.call_args_list]
                return {c.key: (c.speed, c.semitones) for c in clips}

            with self.subTest(folder=folder):
                self.assertEqual(planned(), {})
                self.assertEqual(planned('--speed', '1'),
                                 {k: (1, pitch) for k, (_, pitch) in settings.items()})
                self.assertEqual(planned('--semitones', '0'),
                                 {k: (speed, 0) for k, (speed, _) in settings.items()})
                for key in settings:
                    (output / (key + '.mp3')).unlink()
                self.assertEqual(planned(), settings)

    def test_invalid_recorded_pitch_is_not_reused(self):
        self.assertEqual(generate.recorded_pitch({}), 0)
        for value in (None, False, '1', -4.01, 4.01, float('nan'), float('inf')):
            with self.subTest(value=value):
                self.assertIsNone(generate.recorded_pitch({'semitones': value}))

    def test_official_paths_reject_mismatched_audits_previews_and_generators(self):
        for folder, filename in [('audio', 'audio'), ('pairs', 'pair'), ('transfer', 'transfer')]:
            dest = Path('src', folder)
            audit = Path('docs', filename + '-audit.json')
            other = 'audio' if folder != 'audio' else 'transfer'
            with self.subTest(folder=folder):
                for output, report, channel in (
                    (dest, self.report, folder),
                    (dest, Path('docs', other + '-audit.json'), folder),
                    (dest, None, other),
                    (self.out, audit, folder),
                ):
                    with self.assertRaises(ValueError):
                        generate.audit_target(output, report, channel)
        self.assertFalse(self.out.exists())

    def test_missing_official_audit_or_entry_stops_before_any_write(self):
        root = self.out.parent
        self.out = root / 'src' / 'audio'
        self.out.mkdir(parents=True)
        mp3 = self.out / 'train-01-ex.mp3'
        mp3.write_bytes(b'published example')
        report = root / 'docs' / 'audio-audit.json'
        report.parent.mkdir()
        with patch.object(generate, 'PROJECT_ROOT', root):
            for content in (None, b'{}', b'{"train-01-ex":null}'):
                if content is not None:
                    report.write_bytes(content)
                error = io.StringIO()
                with contextlib.redirect_stderr(error), self.assertRaises(SystemExit):
                    self.execute('--resume', '--only', 'train-01', '--only', 'train-01-ex')
                self.assertIn('Missing official audit', error.getvalue())
                self.assertEqual(report.read_bytes() if report.exists() else None, content)
                self.assertEqual(mp3.read_bytes(), b'published example')
                self.assertEqual(self.keys, [])
                self.assertEqual(list(self.out.iterdir()), [mp3])

    def test_preflight_and_unknown_keys_write_nothing(self):
        log = self.execute('--only', 'train-01-ex', '--dry-run')
        self.assertIn('Selected 1 | skip 0 | render 1', log)
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.execute('--only', 'train-01', '--only', 'train-0')
        self.assertFalse(self.out.exists())
        self.assertEqual(self.keys, [])

    def test_repeated_only_and_single_forced_rebuild_preserve_unselected_entries(self):
        self.execute('--only', 'train-01', '--only', 'train-01-ex')
        before = self.report.read_bytes()
        self.execute('--only', 'train-01-ex')
        self.assertEqual(self.keys, ['train-01', 'train-01-ex', 'train-01-ex'])
        self.assertEqual(self.report.read_bytes(), before)
        self.assertEqual(set(json.loads(before)), {'train-01', 'train-01-ex'})

    def test_speed_range_defaults_and_resume(self):
        args = ['--only', 'train-01', '--only', 'train-01-ex', '--resume']
        for value in ('0.74', '1.151', 'nan', 'inf'):
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                self.execute(*args, '--speed', value)
        self.assertFalse(self.out.exists())
        self.execute(*args)
        audit = json.loads(self.report.read_bytes())
        self.assertEqual(audit['train-01'].pop('speed'), .88)
        self.assertEqual(audit['train-01-ex'].pop('speed'), 1.0)
        self.report.write_text(json.dumps(audit), encoding='utf-8')
        self.assertIn('skip 2 | render 0', self.execute(*args))
        self.assertIn('skip 1 | render 1', self.execute(*args, '--speed', '0.92'))
        for value in ('0.75', '1.15'):
            self.assertIn('skip 0 | render 2', self.execute(*args, '--speed', value))
            audit = json.loads(self.report.read_bytes())
            self.assertTrue(all(row['speed'] == float(value) for row in audit.values()))
            self.assertIn('skip 2 | render 0', self.execute(*args, '--speed', value))
        # The word resets to its own default, the example keeps its last speed.
        self.assertIn('skip 1 | render 1', self.execute(*args))
        audit = json.loads(self.report.read_bytes())
        self.assertEqual(audit['train-01']['speed'], .88)
        self.assertEqual(audit['train-01-ex']['speed'], 1.15)

    def test_mixed_legacy_custom_and_new_examples_use_per_clip_speeds(self):
        args = ['--only', 'train-01-ex', '--only', 'train-02-ex', '--resume']
        self.execute(*args, '--speed', '0.8')
        audit = json.loads(self.report.read_bytes())
        del audit['train-01-ex']['speed']
        self.report.write_text(json.dumps(audit), encoding='utf-8')
        args.extend(['--only', 'train-03-ex'])
        self.assertIn('skip 2 | render 1', self.execute(*args))
        saved = json.loads(self.report.read_bytes())
        self.assertNotIn('speed', saved['train-01-ex'])
        self.assertEqual(saved['train-02-ex']['speed'], .8)
        self.assertEqual(saved['train-03-ex']['speed'], 1.0)
        self.assertEqual(saved['train-03-ex']['semitones'], 0)
        self.assertIn('skip 3 | render 0', self.execute(*args))

        # File repairs use the historical value even when the field was absent.
        (self.out / 'train-01-ex.mp3').unlink()
        self.assertIn('skip 2 | render 1', self.execute(*args))
        self.assertEqual(json.loads(self.report.read_bytes())['train-01-ex']['speed'], .92)
        self.assertIn('skip 1 | render 2', self.execute(*args, '--speed', '1'))
        self.assertIn('skip 3 | render 0', self.execute(*args))

    def test_invalid_recorded_example_speeds_cannot_reach_the_synthesizer(self):
        args = ['--only', 'train-01-ex', '--resume']
        self.execute(*args)
        for speed in (None, True, '1', 1.16, .74):
            with self.subTest(speed=speed):
                data = json.loads(self.report.read_bytes())
                data['train-01-ex']['speed'] = speed
                self.report.write_text(json.dumps(data), encoding='utf-8')
                self.assertIn('speed changed', self.execute(*args))
                self.assertEqual(json.loads(self.report.read_bytes())['train-01-ex']['speed'], 1.0)

    def test_semitones_range_before_any_write(self):
        for value in ('-4.001', '4.01', 'nan', 'inf', '-inf'):
            with self.subTest(value=value), contextlib.redirect_stderr(io.StringIO()), \
                    self.assertRaises(SystemExit):
                self.execute('--only', 'train-01', '--semitones', value)
        self.assertFalse(self.out.exists())
        self.assertEqual(self.keys, [])

    def test_pitch_only_resume_and_legacy_audits(self):
        both = ['--only', 'train-01', '--only', 'train-01-ex', '--resume', '--speed', '1']
        self.execute(*both)
        audit = json.loads(self.report.read_bytes())
        for entry in audit.values():
            self.assertEqual(entry.pop('semitones'), 0)
        self.report.write_text(json.dumps(audit), encoding='utf-8')
        self.assertIn('skip 2 | render 0', self.execute(*both))
        one = ['--only', 'train-01-ex', '--resume', '--speed', '1']
        for value in ('-4', '4', '-2.5', '-3'):
            log = self.execute(*one, '--semitones', value)
            self.assertIn('train-01-ex: semitones changed', log)
            self.assertIn('skip 1 | render 0', self.execute(*one, '--semitones', value))
            saved = json.loads(self.report.read_bytes())
            self.assertEqual(saved['train-01'], audit['train-01'])
            self.assertEqual(saved['train-01-ex']['semitones'], float(value))
            self.assertEqual(saved['train-01-ex']['speed'], 1)
        self.assertIn('skip 1 | render 1', self.execute(*both))
        self.assertIn('skip 2 | render 0', self.execute(*both))

    def test_pitch_passed_to_speech_engine_for_cards_and_listening(self):
        for source, transfer, key in [('words', False, 'train-01'),
                                      ('words', False, 'train-07-ex'),
                                      ('listen', True, 'train')]:
            clip = generate.load_clips(Path('src', source + '.json'), transfer, 1, -3)[key]
            engine = SimpleNamespace(DEFAULT_HTS_VOICE='mei_normal.htsvoice',
                                     g2p=Mock(return_value=clip.reading),
                                     run_frontend=Mock(return_value=[{'read': clip.reading}]),
                                     tts=Mock(side_effect=RuntimeError('mock engine')))
            with patch.dict(sys.modules, numpy=SimpleNamespace(), pyopenjtalk=engine), \
                    self.assertRaisesRegex(RuntimeError, 'mock engine'):
                generate.synthesize(clip)
            first = clip.spoken.split('。')[0] + '。' if transfer else clip.spoken
            engine.tts.assert_called_once_with(first, speed=1, half_tone=-3)

    def test_interrupted_batch_resumes_after_first_successful_checkpoint(self):
        def stop_on_second(clip, path):
            if clip.key.endswith('-ex'):
                path.write_bytes(b'partial output')
                raise RuntimeError('encoder failed')
            return self.fake_render(clip, path)

        args = ['--only', 'train-01', '--only', 'train-01-ex', '--resume']
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.execute(*args, render=stop_on_second)
        self.assertEqual(set(json.loads(self.report.read_bytes())), {'train-01'})
        self.assertEqual(sorted(p.name for p in self.out.iterdir()), ['audit.json', 'train-01.mp3'])
        self.assertIn('skip 1 | render 1', self.execute(*args))
        self.assertIn('skip 2 | render 0', self.execute(*args))
        self.assertEqual(self.keys, ['train-01', 'train-01-ex'])

    def test_resume_detects_damaged_files_and_stale_text_reading_duration_or_hash(self):
        args = ['--only', 'train-01', '--resume']
        self.execute(*args)
        for field, changed in (('text', '駅'), ('reading', 'えき'), ('kana', 'エキ'),
                               ('source', '駅'), ('seconds', 0), ('seconds', 77), ('sha256', '')):
            with self.subTest(field=field):
                data = json.loads(self.report.read_bytes())
                data['train-01'][field] = changed
                self.report.write_text(json.dumps(data), encoding='utf-8')
                self.assertIn('skip 0 | render 1', self.execute(*args))
        (self.out / 'train-01.mp3').write_bytes(b'damaged')
        self.assertIn('hash mismatch', self.execute(*args))
        (self.out / 'train-01.mp3').unlink()
        self.assertIn('missing audio', self.execute(*args))
        self.assertIn('skip 1 | render 0', self.execute(*args))

    def test_report_failure_restores_previous_audio_and_report(self):
        self.execute('--only', 'train-01')
        old_report = self.report.read_bytes()
        mp3 = self.out / 'train-01.mp3'
        mp3.write_bytes(b'previous audio')
        replace = Path.replace

        def reject_report(path, destination):
            if destination == self.report:
                raise PermissionError('report locked')
            return replace(path, destination)

        with patch.object(Path, 'replace', reject_report), \
                contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.execute('--only', 'train-01')
        self.assertEqual(mp3.read_bytes(), b'previous audio')
        self.assertEqual(self.report.read_bytes(), old_report)

    def test_bad_encoding_is_never_published(self):
        def broken(clip, path):
            path.write_bytes(b'wrong file')
            return 'デンシャ', 1.2

        self.execute('--only', 'train-01')
        mp3 = self.out / 'train-01.mp3'
        before = (mp3.read_bytes(), self.report.read_bytes())
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.execute('--only', 'train-01', render=broken)
        self.assertEqual((mp3.read_bytes(), self.report.read_bytes()), before)

    def test_cannot_write_to_wrong_audit(self):
        self.out.mkdir()
        self.report.write_bytes(b'{"train": {}}')
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.execute('--only', 'train-01')
        self.assertEqual(self.report.read_bytes(), b'{"train": {}}')
        self.assertEqual(self.keys, [])

    def test_audio_ids_no_longer_depend_on_group_or_scene_order(self):
        card = json.loads(Path('src/words.json').read_bytes())[0]
        question = json.loads(Path('src/listen.json').read_bytes())[0]
        folder = self.out.parent
        for transfer, row, key in (
            (False, card, 'harbor-100'),
            (False, card, 'route-change'),
            (True, question, 'train-second'),
        ):
            source = folder / f'{key}.json'
            source.write_text(json.dumps([{**row, 'id': key, 'scene': 'train'}]), encoding='utf-8')
            clips = generate.load_clips(source, transfer)
            self.assertEqual(set(clips), {key} if transfer else {key, key + '-ex'})
            report = folder / f'{key}-audit.json'
            report.write_text(json.dumps({name: {} for name in clips}), encoding='utf-8')
            with contextlib.redirect_stdout(io.StringIO()):
                generate.main([str(source), str(self.out), '--audit', str(report),
                               '--only', key, '--dry-run'], transfer=transfer)
        self.assertFalse(self.out.exists())
        for transfer, row, key in ((False, card, 'word-ex'), (True, question, 'com1'),
                                   (True, question, '../train'), (False, card, 'x-y/../../a')):
            source = folder / 'illegal.json'
            source.write_text(json.dumps([{**row, 'id': key}]), encoding='utf-8')
            with self.assertRaises(ValueError):
                generate.load_clips(source, transfer)

    def test_damaged_ruby_rejected_during_planning(self):
        row = json.loads(Path('src/words.json').read_bytes())[0]
        source = self.out.parent / 'bad.json'
        for ruby in ('[駅|えき]', row['example']):
            source.write_text(json.dumps([{**row, 'ruby': ruby}]), encoding='utf-8')
            with self.assertRaises(ValueError):
                generate.load_clips(source)


if __name__ == '__main__':
    unittest.main()
