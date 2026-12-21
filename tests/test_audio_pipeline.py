"""Exercise the local audio pipeline with the standard library only."""
import contextlib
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

    def test_legacy_audits_cover_all_198_clips_without_synthesis_dependencies(self):
        for script, data, folder, count in (
            ('generate.py', 'words', 'audio', 192),
            ('generate_transfer.py', 'listen', 'transfer', 6),
        ):
            # Never render against the committed corpus, even if a check regresses.
            result = subprocess.run([
                sys.executable, '-B', '-S', str(SCRIPTS / script), f'src/{data}.json',
                f'src/{folder}', '--audit', f'docs/{folder}-audit.json', '--resume', '--dry-run',
            ], capture_output=True, text=True, check=True)
            # A reviewed single clip may intentionally use a non-default speed.
            entries = json.loads(Path(f'docs/{folder}-audit.json').read_text(encoding='utf-8'))
            custom = 0
            for key, entry in entries.items():
                default = .92 if folder == 'transfer' or key.endswith('-ex') else .88
                if entry.get('speed', default) != default:
                    self.assertIn(f'{key}: speed changed', result.stdout)
                    custom += 1
            self.assertIn(f'Selected {count} | skip {count-custom} | render {custom}', result.stdout)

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
        self.assertEqual(audit['train-01-ex'].pop('speed'), .92)
        self.report.write_text(json.dumps(audit), encoding='utf-8')
        self.assertIn('skip 2 | render 0', self.execute(*args))
        self.assertIn('skip 1 | render 1', self.execute(*args, '--speed', '0.92'))
        for value in ('0.75', '1.15'):
            self.assertIn('skip 0 | render 2', self.execute(*args, '--speed', value))
            audit = json.loads(self.report.read_bytes())
            self.assertTrue(all(row['speed'] == float(value) for row in audit.values()))
            self.assertIn('skip 2 | render 0', self.execute(*args, '--speed', value))
        self.assertIn('skip 0 | render 2', self.execute(*args))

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

    def test_damaged_ruby_rejected_during_planning(self):
        row = json.loads(Path('src/words.json').read_bytes())[0]
        source = self.out.parent / 'bad.json'
        for ruby in ('[駅|えき]', row['example']):
            source.write_text(json.dumps([{**row, 'ruby': ruby}]), encoding='utf-8')
            with self.assertRaises(ValueError):
                generate.load_clips(source)


if __name__ == '__main__':
    unittest.main()
