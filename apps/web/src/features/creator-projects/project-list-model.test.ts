import assert from 'node:assert/strict';
import {formatProjectListTime,sortProjectListRows} from './project-list-model';

const rows=[
  {id:'older',updatedAt:'2026-11-07T01:00:00.000Z'},
  {id:'newer',updatedAt:'2026-11-07T02:00:00.000Z'},
  {id:'pinned',updatedAt:'2026-11-06T01:00:00.000Z'}
];

assert.deepEqual(sortProjectListRows(rows,['pinned'],'ongoing').map(row=>row.id),['pinned','newer','older']);
assert.deepEqual(sortProjectListRows(rows,['pinned'],'archived').map(row=>row.id),['newer','older','pinned']);

const archivedRows = rows.map(row => ({
  ...row,
  archivedAt: row.id === 'older' ? '2026-11-08T02:00:00.000Z' : null
}));
assert.deepEqual(sortProjectListRows(archivedRows,['pinned'],'archived').map(row=>row.id),['older','newer','pinned']);

const now=new Date(2026,10,7,16,0);
assert.equal(formatProjectListTime(new Date(2026,10,7,10,42).toISOString(),'zh-CN',now),'10:42');
assert.equal(formatProjectListTime(new Date(2026,10,6,17,36).toISOString(),'zh-CN',now),'昨天 17:36');

console.log('project list model tests passed');
