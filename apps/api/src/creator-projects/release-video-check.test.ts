import assert from 'node:assert/strict';
import { releaseVideoIssues } from './release-video-check.js';

const brief = { objective: '制作 18—22 秒的 9:16 教程，带旁白和字幕。' };
const media = { width: 720, height: 1280, duration: 20, audio: true, subtitles: true };
assert.deepEqual(releaseVideoIssues(brief, media), []);
assert.deepEqual(releaseVideoIssues(brief, { ...media, duration: 17.68 }), ['成片 17.68 秒，简报要求 18–22 秒']);
assert.equal(releaseVideoIssues(brief, { ...media, width: 1280, height: 720, duration: 26.7, audio: false, subtitles: false }).length, 4);
assert.deepEqual(releaseVideoIssues({}, { ...media, width: 1280, height: 720, audio: false, subtitles: false }), []);
