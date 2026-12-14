"""Align the unchanged source captions to real speech, using a cached local Whisper model."""
import difflib
import json
import re
import sys
import unicodedata
from pathlib import Path


def normalized(text):
    return ''.join(c.lower() for c in unicodedata.normalize('NFKC', text) if c.isalnum())


def stamp(seconds):
    ms = round(seconds * 1000)
    return f'{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}'


def parse_srt(text):
    cues = []
    for block in re.split(r'\n\s*\n', text.lstrip('\ufeff').replace('\r', '').strip()):
        lines = block.splitlines()
        match = re.fullmatch(r'(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s+-->\s+(\d{2}):(\d{2}):(\d{2})[,.](\d{3})', lines[1] if len(lines) > 1 else '')
        if not match or not lines[0].isdigit() or not ''.join(lines[2:]).strip():
            raise ValueError('Invalid source SRT')
        nums = list(map(int, match.groups()))
        start, end = [nums[i]*3600 + nums[i+1]*60 + nums[i+2] + nums[i+3]/1000 for i in (0, 4)]
        if end <= start or start < (cues[-1]['end'] - .002 if cues else 0):
            raise ValueError('Source captions overlap or have invalid durations')
        cues.append({'start': start, 'end': end, 'text': '\n'.join(lines[2:]).strip()})
    if not cues or len(cues) > 200:
        raise ValueError('Expected 1–200 source captions')
    return cues


def align(cues, segments, duration):
    source = ''.join(normalized(cue['text']) for cue in cues)
    observed, times = '', []
    for segment in segments:
        for word in segment.get('words', []):
            chars = normalized(word['word'])
            for i, char in enumerate(chars):
                observed += char
                times.append((word['start'] + (word['end']-word['start'])*i/len(chars),
                              word['start'] + (word['end']-word['start'])*(i+1)/len(chars)))
    mapping = {}
    for block in difflib.SequenceMatcher(None, source, observed, autojunk=False).get_matching_blocks():
        for k in range(block.size):
            mapping[block.a+k] = times[block.b+k]
    coverage = len(mapping) / max(1, len(source))
    if coverage < .70:
        raise ValueError(f'Audio/script alignment coverage too low ({coverage:.1%}); review narration before rendering')
    boundaries, offset, details = [0.0], 0, []
    previous_end = 0
    for index, cue in enumerate(cues):
        length = len(normalized(cue['text']))
        matches = [mapping[i] for i in range(offset, offset+length) if i in mapping]
        if len(matches) / max(1, length) < .45 or not matches:
            raise ValueError(f'Caption {index+1} could not be reliably aligned')
        if index:
            boundary = (previous_end + matches[0][0]) / 2
            if boundary <= boundaries[-1] + .15:
                raise ValueError(f'Caption {index+1} has ambiguous timing')
            boundaries.append(boundary)
        previous_end = matches[-1][1]
        details.append({'index': index+1, 'coverage': len(matches)/length, 'speechStart': matches[0][0], 'speechEnd': previous_end})
        offset += length
    boundaries.append(duration)
    if duration <= boundaries[-2] or previous_end > duration + .1:
        raise ValueError('Audio duration does not cover the last caption')
    aligned = [{**cue, 'sourceStart': cue['start'], 'sourceEnd': cue['end'], 'start': boundaries[i], 'end': boundaries[i+1]} for i, cue in enumerate(cues)]
    return aligned, {'method': 'local-whisper-word-alignment', 'model': 'base', 'coverage': coverage, 'cues': details}


def transcribe_and_align(model, audio, cues, duration):
    # A verbatim script prompt can make Whisper continue the script and skip the spoken opening.
    result = model.transcribe(audio, language='zh', word_timestamps=True, fp16=False, temperature=0,
                              condition_on_previous_text=False, initial_prompt='使用简体中文记录这段录音。')
    return align(cues, result['segments'], duration)


def align_provider(cues, timing, duration):
    # The full narration routine joins the source cues with spaces.
    text = ' '.join(' '.join(part.strip() for part in cue['text'].splitlines()) for cue in cues)
    if not isinstance(timing, list) or len(timing) != len(text):
        return None
    offset, starts, details = 0, [], []
    for i, cue in enumerate(cues):
        line = ' '.join(part.strip() for part in cue['text'].splitlines())
        spoken = [timing[offset+j] for j, char in enumerate(line) if char.isalnum()]
        if not spoken:
            return None
        start, end = spoken[0]['start'], spoken[-1]['end']
        if not (0 <= start < end <= duration + .1) or (i == 0 and start > 1):
            return None
        if starts and start <= starts[-1] + .15:
            return None
        starts.append(start)
        details.append({'index': i+1, 'coverage': 1, 'speechStart': start, 'speechEnd': end})
        offset += len(line) + 1
    boundaries = [0.0] + starts[1:] + [duration]
    if boundaries[-1] <= boundaries[-2] + .15:
        return None
    aligned = [{**cue, 'sourceStart': cue['start'], 'sourceEnd': cue['end'],
                'start': boundaries[i], 'end': boundaries[i+1]} for i, cue in enumerate(cues)]
    return aligned, {'method': 'elevenlabs-character-timing', 'coverage': 1, 'cues': details}


def main():
    import torch
    import whisper
    torch.set_num_threads(4)
    root = Path(sys.argv[1])
    cues = parse_srt((root / 'source.srt').read_text())
    audio = whisper.load_audio(str(root / 'narration.mp3'))
    duration = len(audio)/whisper.audio.SAMPLE_RATE
    if duration > 600:
        raise ValueError('Alignment supports up to ten minutes of narration')
    timing_file = root / 'provider-timing.json'
    timed = align_provider(cues, json.loads(timing_file.read_text()), duration) if timing_file.is_file() else None
    if timed is None:
        cache = Path.home() / '.cache' / 'whisper'
        if not (cache / 'base.pt').is_file():
            raise ValueError('Cached local Whisper base model is missing')
        model = whisper.load_model(str(cache / 'base.pt'), device='cpu')
        timed = transcribe_and_align(model, audio, cues, duration)
    aligned, report = timed
    (root / 'alignment.json').write_text(json.dumps({'duration': duration, 'cues': aligned, 'report': report}, ensure_ascii=False, indent=2))
    (root / 'aligned.srt').write_text('\n\n'.join(f"{i+1}\n{stamp(c['start'])} --> {stamp(c['end'])}\n{c['text']}" for i, c in enumerate(aligned))+'\n')
    print(json.dumps({'duration': duration, 'cueCount': len(aligned), 'coverage': report['coverage']}))


if __name__ == '__main__':
    try:
        main()
    except ValueError as error:
        sys.exit(str(error))
