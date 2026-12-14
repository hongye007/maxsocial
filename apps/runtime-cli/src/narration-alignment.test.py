import importlib.util
from pathlib import Path
import unittest
from unittest.mock import Mock

spec = importlib.util.spec_from_file_location('alignment', Path(__file__).with_name('narration-alignment.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class AlignmentTests(unittest.TestCase):
    def test_real_word_times_keep_source_text(self):
        cues = module.parse_srt('1\n00:00:00,000 --> 00:00:04,000\n今天测试字幕。\n\n2\n00:00:04,000 --> 00:00:08,000\n新版视频供你审阅。')
        segments = [{'words': [{'word': '今天测试字幕', 'start': .2, 'end': 2.0}, {'word': '新版视频供你审阅', 'start': 2.4, 'end': 5.5}]}]
        aligned, report = module.align(cues, segments, 5.8)
        self.assertEqual([c['text'] for c in aligned], [c['text'] for c in cues])
        self.assertAlmostEqual(aligned[1]['start'], 2.2)
        self.assertEqual(aligned[-1]['end'], 5.8)
        self.assertEqual(report['coverage'], 1)

    def test_recognition_prompt_does_not_contain_the_spoken_opening(self):
        cues = [{'text': '手持拍桌面总是晃', 'start': 0, 'end': 3}]
        model = Mock()
        model.transcribe.return_value = {'segments': [{'words': [
            {'word': cues[0]['text'], 'start': 0.1, 'end': 2.0}]}]}
        _, report = module.transcribe_and_align(model, object(), cues, 3)
        self.assertNotIn(cues[0]['text'], model.transcribe.call_args.kwargs['initial_prompt'])
        self.assertEqual(report['cues'][0]['coverage'], 1)

    def test_provider_timing_keeps_mixed_language_boundaries_and_rejects_late_opening(self):
        cues = [{'text': '先看。', 'start': 0, 'end': 3},
                {'text': 'Next。', 'start': 3, 'end': 6}]
        text = '先看。 Next。'
        timing = [{'start': i / 5, 'end': (i + 1) / 5} for i in range(len(text))]
        aligned, report = module.align_provider(cues, timing, 3)
        self.assertEqual(report['method'], 'elevenlabs-character-timing')
        self.assertAlmostEqual(aligned[1]['start'], .8)
        late = [{'start': t['start'] + 1.1, 'end': t['end'] + 1.1} for t in timing]
        self.assertIsNone(module.align_provider(cues, late, 4))

    def test_mismatched_audio_is_rejected(self):
        cues = [{'text': '今天测试字幕', 'start': 0, 'end': 4}]
        with self.assertRaises(ValueError):
            module.align(cues, [{'words': [{'word': '完全不同', 'start': 0, 'end': 2}]}], 4)

    def test_overlapping_source_captions_are_rejected(self):
        with self.assertRaises(ValueError):
            module.parse_srt('1\n00:00:00,000 --> 00:00:04,000\n第一段\n\n2\n00:00:03,000 --> 00:00:05,000\n第二段')


if __name__ == '__main__':
    unittest.main()
