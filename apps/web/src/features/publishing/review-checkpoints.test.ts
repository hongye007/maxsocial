import assert from 'node:assert/strict';
import type { PublishJobRecord, PublishMetricSnapshotRecord, PublishPackageRecord } from '../../lib/api/client';
import { buildAnalyticsRows } from './analytics-model';
import { baselineRatio, channelBaseline, checkpointOf, metricTasks, selectObservations, suggestedObservationTime } from './review-checkpoints';

const hour = 3600000;
const now = Date.parse('2026-11-19T12:00:00Z');
const at = (hoursAfter: number, base = now - 9 * 24 * hour) => new Date(base + hoursAfter * hour).toISOString();
const published = at(0);
const job = (id: string, platform = 'douyin', publishedAt = published, extra: Partial<PublishJobRecord> = {}) =>
  ({ id, publishPackageId: 'pkg-' + id, status: 'published', platform, publishedAt, releaseUrl: 'https://example.test/' + id, ...extra }) as PublishJobRecord;
let seq = 0;
const snap = (publishJobId: string, snapshotAt: string, impressions: number, engagements: number, createdAt = snapshotAt) =>
  ({ id: 'm' + (++seq), publishJobId, impressions, engagements, snapshotAt, createdAt }) as PublishMetricSnapshotRecord;

// Checkpoint windows are defined by age since publication.
const a = job('a');
assert.equal(checkpointOf(a, { snapshotAt: at(11) }), null, 'Under 12h is not D+1');
assert.equal(checkpointOf(a, { snapshotAt: at(24) }), 'd1');
assert.equal(checkpointOf(a, { snapshotAt: at(72) }), 'd3');
assert.equal(checkpointOf(a, { snapshotAt: at(168) }), 'd7');
assert.equal(checkpointOf(a, { snapshotAt: at(240) }), null, 'Past the last window is not a checkpoint');

// Same-checkpoint selection never mixes ages and lets later corrections win.
const metrics = [snap('a', at(24), 1000, 50), snap('a', at(30), 1200, 60), snap('a', at(30), 1300, 65, at(31)), snap('a', at(170), 5000, 300)];
assert.equal(selectObservations([a], metrics, 'd1', now).get('a')!.impressions, 1300, 'Latest correction in the D+1 window wins');
assert.equal(selectObservations([a], metrics, 'd7', now).get('a')!.impressions, 5000);
assert.equal(selectObservations([a], metrics, 'd3', now).has('a'), false, 'No D+3 observation recorded');
assert.equal(selectObservations([a], [snap('a', new Date(now + hour).toISOString(), 9, 9)], 'latest', now).size, 0, 'Future observations are ignored');

// Tasks: due/overdue checkpoints inside their window, untracked posts after the last window.
const fresh = job('fresh', 'douyin', new Date(now - 26 * hour).toISOString());
const stale = job('stale', 'douyin', new Date(now - 4 * 24 * hour).toISOString());
const old = job('old', 'douyin', new Date(now - 20 * 24 * hour).toISOString());
const failed = job('failed', 'douyin', new Date(now - 26 * hour).toISOString(), { status: 'failed' });
const tasks = metricTasks([fresh, stale, old, failed], [], now);
assert.deepEqual(tasks.map((task) => `${task.job.id}:${task.checkpoint}:${task.state}`), ['stale:d3:overdue', 'fresh:d1:due', 'old:null:untracked'],
  'Earliest due first; D+1 window of stale has closed; failed jobs never create tasks');
assert.equal(metricTasks([job('late', 'douyin', new Date(now - 46 * hour).toISOString())], [], now)[0].state, 'overdue');
assert.equal(metricTasks([fresh], [snap('fresh', new Date(now - hour).toISOString(), 10, 1)], now).length, 0, 'Recorded checkpoint clears the task');
assert.equal(suggestedObservationTime(fresh, 'd1', now), Date.parse(fresh.publishedAt!) + 24 * hour);
assert.equal(suggestedObservationTime(fresh, 'd3', now), now, 'Never suggests a future observation time');

// Channel baseline: same platform, same checkpoint, excluding the post itself, minimum sample.
const peers = Array.from({ length: 6 }, (_, index) => job('p' + index, 'douyin', at(-index * 24)));
const peerMetrics = peers.map((peer) => snap(peer.id, new Date(Date.parse(peer.publishedAt!) + 72 * hour).toISOString(), 1000, 50));
const target = job('t', 'douyin');
const targetMetrics = [...peerMetrics, snap('t', at(72), 1000, 100), snap('x', at(72), 1000, 900)];
const others = [...peers, target, job('x', 'xiaohongshu')];
assert.deepEqual(channelBaseline(others, targetMetrics, 'douyin', 'd3', 't', now), { rate: 0.05, sample: 6 });
assert.equal(baselineRatio(others, targetMetrics, target, 'd3', now).ratio, 2, 'Twice the channel median');
assert.equal(baselineRatio(others.slice(2), targetMetrics, target, 'd3', now).ratio, null, 'Fewer than five peers: no baseline');

// Comparison rows use the chosen checkpoint and expose the baseline ratio.
const pkg = { id: 'pkg-t', title: 'T', projectId: 'project', project: { id: 'project', title: 'P' } } as PublishPackageRecord;
const [row] = buildAnalyticsRows({ packages: [pkg], jobs: others, metrics: targetMetrics, scope: 'work', platform: 'all', period: 'all', query: '', view: 'd3', now });
assert.equal(row.rate, 0.1);
assert.equal(row.baseline, 2);
const [latest] = buildAnalyticsRows({ packages: [pkg], jobs: others, metrics: targetMetrics, scope: 'work', platform: 'all', period: 'all', query: '', now });
assert.equal(latest.baseline, null, 'Latest view does not compare against a checkpoint baseline');
console.log('Review checkpoint, task and baseline checks passed');
