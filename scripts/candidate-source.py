#!/usr/bin/env python3
"""Freeze tracked and non-ignored source, including uncommitted changes, without .git or secrets."""
import argparse
import gzip
import hashlib
import io
import json
import pathlib
import re
import subprocess
import tarfile

parser = argparse.ArgumentParser()
parser.add_argument('destination', type=pathlib.Path)
parser.add_argument('--id', required=True)
args = parser.parse_args()
root = pathlib.Path(__file__).resolve().parent.parent
destination = args.destination.resolve()
if destination == root or root in destination.parents or destination.exists():
    raise SystemExit('Destination must be new and outside the source repository.')
paths = sorted(set(subprocess.check_output(['git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], cwd=root).decode().split('\0')) - {''})
live_secret = re.compile(rb'(?:sk-proj-|sk-ant-api\d+-|ghp_|xoxb-)[A-Za-z0-9_-]{20,}')
files = []
for name in paths:
    path = root / name
    if not path.exists():  # A tracked deletion is part of the working-tree snapshot.
        continue
    if path.is_symlink() or not path.is_file() or '\n' in name or name.startswith('/') or '..' in pathlib.PurePosixPath(name).parts:
        raise SystemExit('Unsupported source entry: ' + name)
    if (path.name.startswith('.env') and path.name != '.env.example') or path.name.startswith('private-') or path.suffix in {'.pem', '.key'}:
        raise SystemExit('Private file excluded; investigate: ' + name)
    data = path.read_bytes()
    if live_secret.search(data):
        raise SystemExit('Possible live credential; investigate source file: ' + name)
    files.append({'path': name, 'sha256': hashlib.sha256(data).hexdigest(), 'byteSize': len(data), 'mode': 0o755 if path.stat().st_mode & 0o111 else 0o644})
manifest = {'schema': 'maxsocial.local-candidate.v1', 'candidateId': args.id, 'baseCommit': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root).decode().strip(), 'node': '22.22.2', 'pnpm': '11.7.0', 'workingTreeSnapshot': True, 'files': files}
destination.mkdir(parents=True, mode=0o700)
source = destination / 'source'
source.mkdir()
archive = destination / (args.id + '-source.tar.gz')
with archive.open('wb') as raw, gzip.GzipFile(fileobj=raw, filename='', mode='wb', mtime=0) as zipped, tarfile.open(fileobj=zipped, mode='w') as tar:
    for entry in files:
        data = (root / entry['path']).read_bytes()
        if hashlib.sha256(data).hexdigest() != entry['sha256']:
            raise SystemExit('Source changed during snapshot: ' + entry['path'])
        info = tarfile.TarInfo(entry['path'])
        info.size, info.mode, info.mtime = len(data), entry['mode'], 0
        tar.addfile(info, io.BytesIO(data))
        target = source / entry['path']
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        target.chmod(entry['mode'])
archive_hash = hashlib.sha256(archive.read_bytes()).hexdigest()
manifest['archive'] = {'filename': archive.name, 'sha256': archive_hash, 'byteSize': archive.stat().st_size}
(destination / 'source-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'candidateId': args.id, 'source': str(source), 'files': len(files), 'archive': str(archive), 'sha256': archive_hash}))
