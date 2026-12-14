#!/usr/bin/env python3
"""Inspect the two frozen real projects and stage archive-label revisions; never edit originals."""
import argparse
import difflib
import hashlib
import json
import pathlib
import re
import shutil

parser = argparse.ArgumentParser()
parser.add_argument('--pilot', type=pathlib.Path, required=True)
parser.add_argument('--output', type=pathlib.Path, required=True)
args = parser.parse_args()
args.pilot = args.pilot.resolve()
args.output = args.output.resolve()
if args.output == args.pilot or args.pilot in args.output.parents:
    raise SystemExit('Keep trial outputs outside immutable pilot inputs.')
args.output.mkdir(parents=True, exist_ok=True)
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
def normalized(text):
    return re.sub(r'[^\w\u4e00-\u9fff]', '', text).lower()
def seconds(text):
    h, m, s = text.replace(',', '.').split(':')
    return int(h) * 3600 + int(m) * 60 + float(s)
rows = []
trending = (args.pilot / 'research/trending.html').read_text()
for index, slug in enumerate(['agent-workflow', 'tools-boundaries']):
    source = args.pilot / 'episodes' / slug
    destination = args.output / 'episodes' / slug
    if destination.exists():
        raise SystemExit('Revision destination must be new: ' + str(destination))
    shutil.copytree(source, destination, ignore=shutil.ignore_patterns('node_modules', '.git', '.hyperframes', 'renders', 'snapshots', 'final-qa'))
    episode = json.loads((source / 'episode.json').read_text())
    facts = json.loads((source / 'facts.json').read_text())
    sources = []
    for fact, project in zip(facts, episode['projects']):
        research = args.pilot / 'research' / fact['repo'].replace('/', '--')
        metadata = json.loads((research / 'metadata.json').read_text())
        checks = {'readme': digest(research / 'README.md') == fact['readme_sha256'], 'metadata': digest(research / 'metadata.json') == fact['metadata_sha256'], 'screenshot': digest(research / 'official-readme.png') == fact['media_sha256'], 'copiedScreenshot': digest(source / project['media'][0]['path']) == fact['media_sha256'], 'starsSnapshot': project['stars'] == metadata['stargazers_count'], 'trendingArchive': fact['repo'].lower() in trending.lower()}
        assert all(checks.values()), (fact['repo'], checks)
        sources.append({'repo': fact['repo'], 'url': fact['source_url'], 'observationDate': '2026-11-04', 'officialDocumentRecheckedAt': '2026-11-05', 'checks': checks, 'performanceIndependentlyTested': False})
    srt = source / 'assets/audio/voice/narration.next.srt'
    blocks = re.split(r'\n\s*\n', srt.read_text().strip())
    cues = []
    for block in blocks:
        lines = block.splitlines(); start, end = lines[1].split(' --> ')
        cues.append({'start': seconds(start), 'end': seconds(end), 'text': ''.join(lines[2:])})
    meta = json.loads((source / 'audio_meta.json').read_text())
    assert all(c['end'] > c['start'] >= 0 for c in cues)
    assert all(a['end'] <= b['start'] + .001 for a, b in zip(cues, cues[1:]))
    assert cues[-1]['end'] <= meta['audio_duration'] + .15
    script = episode['intro_voice'] + ''.join(p['narration_zh'] for p in episode['projects']) + episode['outro_voice']
    assert normalized(script) == normalized(''.join(c['text'] for c in cues)), 'SRT does not match locked script'
    asr = json.loads((args.output / ('asr-a.json' if index == 0 else 'asr-b.json')).read_text())
    transcript = ''.join(s['text'] for s in asr['transcription'])
    matcher = difflib.SequenceMatcher(None, normalized(script), normalized(transcript))
    differences = [{'expected': normalized(script)[a:b], 'asr': normalized(transcript)[c:d]} for op, a, b, c, d in matcher.get_opcodes() if op != 'equal']
    assert matcher.ratio() > .90, 'ASR requires detailed investigation before proceeding'
    episode['week_label'] = '2026-11-04 · 存档观察'
    episode['overview_title'] = '开源项目存档观察'
    episode['overview_subtitle'] = '2026-11-04 存档 · 编号非榜位 · 文档非实测'
    for project in episode['projects']:
        project['display_delta'] = '11-04快照'
    episode['review_provenance'] = {'reviewedAt': '2026-11-05', 'observationDate': '2026-11-04', 'change': 'archive-date labels only; original narration and exact SRT retained', 'subtitleSha256': digest(srt), 'audioSha256': digest(source / 'assets/audio/voice/narration.next.mp3'), 'fullHumanListeningCompleted': False, 'localAsrModel': 'whisper.cpp medium zh', 'asrTextSimilarity': matcher.ratio(), 'performanceIndependentlyTested': False}
    (destination / 'episode.json').write_text(json.dumps(episode, ensure_ascii=False, indent=2) + '\n')
    copy = json.loads((source / 'platform-copy.json').read_text())
    for variant in copy:
        variant['title'] = '【11-04存档】' + variant['title']
        variant['body'] = '【存档复核】观察日期：2026-11-04；2026-11-05 复核官方文档。非今日榜单；星数保留原快照，编号非热榜位次。\n\n' + variant['body']
    (destination / 'platform-copy.json').write_text(json.dumps(copy, ensure_ascii=False, indent=2) + '\n')
    assert digest(destination / 'assets/audio/voice/narration.next.mp3') == episode['review_provenance']['audioSha256']
    assert digest(destination / 'assets/audio/voice/narration.next.srt') == episode['review_provenance']['subtitleSha256']
    rows.append({'slug': slug, 'revisionDirectory': str(destination), 'sources': sources, 'subtitleCues': len(cues), 'subtitleEnd': cues[-1]['end'], 'audioDuration': meta['audio_duration'], 'scriptMatchesSubtitles': True, 'asrSimilarity': matcher.ratio(), 'asrDifferences': differences, 'fullHumanListeningCompleted': False, 'revision': episode['review_provenance']})
(args.output / 'content-review.json').write_text(json.dumps({'date': '2026-11-05', 'reviewType': 'assistant visual/source check and independent local full-audio ASR; not a human listener study', 'episodes': rows, 'externalPublication': False}, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'status': 'staged', 'episodes': len(rows), 'sourcesVerified': sum(len(r['sources']) for r in rows)}, ensure_ascii=False))
