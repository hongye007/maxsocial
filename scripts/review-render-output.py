#!/usr/bin/env python3
"""Inspect revised actual MP4s and produce scene contact sheets and auditable technical QA."""
import argparse
import difflib
import hashlib
import json
import pathlib
import re
import subprocess
from PIL import Image, ImageDraw

parser = argparse.ArgumentParser()
parser.add_argument('root', type=pathlib.Path)
args = parser.parse_args()
r = json.loads((args.root / 'operation-trial.json').read_text())
rows = []
for index, work in enumerate(r['works'].values()):
    slug = work['slug']
    video = args.root / 'runtime' / work['newTaskId'] / 'final.mp4'
    assert hashlib.sha256(video.read_bytes()).hexdigest() == work['newFinalSha256']
    project = args.root / 'episodes' / slug
    timeline = json.loads((project / 'timeline.json').read_text())
    episode = json.loads((project / 'episode.json').read_text())
    asr = json.loads((args.root / ('asr-revised-a.json' if index == 0 else 'asr-revised-b.json')).read_text())
    normalize = lambda t: re.sub(r'[^\w\u4e00-\u9fff]', '', t).lower()
    spoken = episode['intro_voice'] + ''.join(p['narration_zh'] for p in episode['projects']) + episode['outro_voice']
    transcript = ''.join(segment['text'] for segment in asr['transcription'])
    match = difflib.SequenceMatcher(None, normalize(spoken), normalize(transcript))
    differences = [{'expected': normalize(spoken)[a:b], 'asr': normalize(transcript)[c:d]} for op, a, b, c, d in match.get_opcodes() if op != 'equal']
    assert match.ratio() > .90
    frames = args.root / 'frames' / slug
    frames.mkdir(parents=True, exist_ok=True)
    shots = []
    # End-of-overview and midpoint of every project/outro, plus both sides of scene boundaries.
    timestamps = [max(.1, timeline['cues'][0]['end'] - .25)] + [(c['start'] + c['end']) / 2 for c in timeline['cues'][1:]]
    for c in timeline['cues'][1:]:
        timestamps.extend([max(0, c['start'] - .1), c['start'] + .1])
    for i, when in enumerate(timestamps):
        p = frames / f'frame-{i:02}.png'
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-ss', str(when), '-i', str(video), '-frames:v', '1', str(p)], check=True)
        if i < len(timeline['cues']):
            image = Image.open(p).convert('RGB').resize((360, 480))
            shot = Image.new('RGB', (360, 505), '#ffffff')
            shot.paste(image, (0, 25)); ImageDraw.Draw(shot).text((8, 5), f'{when:.2f}s', fill='#111111')
            shots.append(shot)
    contact = Image.new('RGB', (360 * 4, 505 * 2), '#ffffff')
    for i, shot in enumerate(shots):
        contact.paste(shot, ((i % 4) * 360, (i // 4) * 505))
    contact.save(args.root / f'revised-contact-{slug}.png')
    probe = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(video)]))
    audio = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(video), '-af', 'volumedetect', '-f', 'null', '-'], capture_output=True, text=True, check=True)
    peaks = re.findall(r'(?:mean_volume|max_volume): [-\d.]+ dB', audio.stderr)
    qa = json.loads((args.root / 'runtime' / work['newTaskId'] / 'qa.json').read_text())
    rows.append({'projectId': work['projectId'], 'slug': slug, 'taskId': work['newTaskId'], 'finalSha256': work['newFinalSha256'], 'video': str(video), 'duration': float(probe['format']['duration']), 'dimensions': [[s['width'], s['height']] for s in probe['streams'] if s['codec_type'] == 'video'], 'audioLevels': peaks, 'qaFindings': qa['qaFindings'], 'sampledFrames': len(timestamps), 'contactSheet': str(args.root / f'revised-contact-{slug}.png'), 'fullAudioAsrSimilarity': match.ratio(), 'asrDifferences': differences, 'verbatimSubtitlesBurnedIn': False, 'subtitleStyle': 'SRT-anchored semantic cards; original exact SRT retained as project sidecar', 'fullHumanListeningCompleted': False})
(args.root / 'revised-media-review.json').write_text(json.dumps({'date': '2026-11-05', 'episodes': rows, 'externalPublication': False, 'humanReleaseApproval': False}, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'status': 'inspected', 'videos': len(rows), 'sampledFrames': sum(row['sampledFrames'] for row in rows)}))
