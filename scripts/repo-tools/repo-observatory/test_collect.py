"""Focused collector checks; use temporary repositories, never the product checkout."""
import datetime as dt
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

COLLECTOR = Path(__file__).with_name('collect.py')


class CollectorTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.git('init', '-q')
        self.git('config', 'user.name', 'Fixture')
        self.git('config', 'user.email', 'fixture@example.invalid')
        (self.repo / '.gitignore').write_text('out/\n')
        (self.repo / 'old.md').write_text('retire me')
        (self.repo / 'same.ts').write_text('aaa')
        self.commit('initial', 2)
        (self.repo / 'old.md').unlink()
        (self.repo / 'same.ts').write_text('bbb')
        (self.repo / 'new.ts').write_text('hello')
        (self.repo / '<unsafe>&.md').write_text('test')
        self.commit('update', 1)

    def git(self, *args, env=None):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], env=env, text=True).strip()

    def commit(self, message, days):
        self.git('add', '-A')
        date = (dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=days)).isoformat() + 'T12:00:00+00:00'
        self.git('commit', '-qm', message, env={**os.environ, 'GIT_AUTHOR_DATE': date, 'GIT_COMMITTER_DATE': date})

    def run_collector(self):
        return subprocess.run([sys.executable, '-B', str(COLLECTOR), '--repo', str(self.repo), '--days', '4', '--timezone', 'UTC'], capture_output=True, text=True)

    def test_snapshot_metadata_and_unique_outputs(self):
        head = self.git('rev-parse', 'HEAD')
        first = self.run_collector()
        self.assertEqual(first.returncode, 0, first.stderr)
        report = next((self.repo / 'out' / 'repo-observatory').glob('*.html'))
        html = report.read_text()
        self.assertIn('id="intelligence"', html)
        self.assertIn('Co-change matrix', html)
        self.assertNotIn('/*__UI__*/', html)
        payload = re.search(r'<script id="data" type="application/json">(.*?)</script>', html, re.S).group(1)
        self.assertNotIn('<unsafe>', payload)
        data = json.loads(payload)
        self.assertEqual(data['head'], head)
        self.assertIsNone(data['snapshots'][0]['files'])
        before, after = [{data['paths'][r[0]]: r[1:] for r in s['files']} for s in data['snapshots'][-3:-1]]
        self.assertIn('old.md', before)
        self.assertNotIn('old.md', after)
        self.assertEqual(after['new.ts'][0], 5)
        self.assertEqual(before['same.ts'][0], after['same.ts'][0])
        self.assertNotEqual(before['same.ts'][1], after['same.ts'][1])
        self.assertEqual(self.run_collector().returncode, 0)
        self.assertEqual(len(list(report.parent.glob('*.html'))), 2)
        self.assertEqual(report.read_text(), html)
        self.assertEqual(self.git('status', '--porcelain'), '')

    def test_unignored_output_refused(self):
        (self.repo / '.gitignore').write_text('')
        result = self.run_collector()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('not covered by Git ignore', result.stderr)
        self.assertFalse((self.repo / 'out').exists())

    def test_redirected_output_refused(self):
        with tempfile.TemporaryDirectory() as target:
            (self.repo / 'out').symlink_to(target, target_is_directory=True)
            result = self.run_collector()
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('symbolic link', result.stderr)
            self.assertEqual(list(Path(target).iterdir()), [])


if __name__ == '__main__':
    unittest.main()
