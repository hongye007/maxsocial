#!/usr/bin/env python3
"""Verify the source capsule against a separately retained archive SHA-256."""
import argparse
import hashlib
import json
import pathlib
import tarfile

parser = argparse.ArgumentParser()
parser.add_argument('directory', type=pathlib.Path)
parser.add_argument('--sha256', required=True)
args = parser.parse_args()
manifest = json.loads((args.directory / 'source-manifest.json').read_text())
assert manifest['schema'] == 'maxsocial.local-candidate.v1'
archive_name = manifest['archive']['filename']
assert pathlib.Path(archive_name).name == archive_name
archive = args.directory / archive_name
assert hashlib.sha256(archive.read_bytes()).hexdigest() == args.sha256 == manifest['archive']['sha256'], 'Archive checksum mismatch'
expected = {entry['path']: entry for entry in manifest['files']}
assert len(expected) == len(manifest['files']), 'Duplicate source entries'
with tarfile.open(archive, 'r:gz') as tar:
    seen = set()
    for member in tar:
        assert member.isfile() and member.name in expected and member.name not in seen, 'Unexpected archive entry'
        assert not member.name.startswith('/') and '..' not in pathlib.PurePosixPath(member.name).parts
        data = tar.extractfile(member).read()
        entry = expected[member.name]
        assert len(data) == entry['byteSize'] and hashlib.sha256(data).hexdigest() == entry['sha256'], 'File checksum mismatch: ' + member.name
        seen.add(member.name)
assert seen == set(expected), 'Missing source entries'
print(json.dumps({'status': 'passed', 'candidateId': manifest['candidateId'], 'files': len(expected), 'sha256': args.sha256}))
