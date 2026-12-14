import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectMediaPinsSchema } from '@maxsocial/shared';
import { localProjectMedia, materializeProjectMedia } from './project-media.js';

const cwd = await mkdtemp(join(tmpdir(), 'maxsocial-project-media-test-'));
const bytes = Buffer.from('hermetic material fixture');
const pin = {versionId:'version-1',filename:'用户长截图.png',contentType:'image/png' as const,
  byteSize:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
const task = {id:'task',workspaceId:'workspace',kind:'project_copilot',status:'running',input:{projectMediaPins:[pin]}};
try {
  const read: string[] = [];
  const materials = await materializeProjectMedia(task,cwd,async id => {read.push(id);return bytes;});
  assert.deepEqual(read,['version-1']);
  assert.equal((await localProjectMedia(materials,cwd))[0].sha256,pin.sha256);
  await assert.rejects(materializeProjectMedia(task,cwd,async () => Buffer.from('wrong')),/pinned version/);
  await assert.rejects(localProjectMedia([{...materials[0],relativePath:'../outside.png'}],cwd),/Invalid local/);
  await writeFile(materials[0].absolutePath,'tampered');
  await assert.rejects(localProjectMedia(materials,cwd),/changed/);
  assert.equal(projectMediaPinsSchema.safeParse([pin,pin]).success,false);
  assert.equal(projectMediaPinsSchema.safeParse([{...pin,byteSize:32*1024*1024+1}]).success,false);
  assert.equal(projectMediaPinsSchema.safeParse(Array.from({length:5},(_,i)=>({...pin,versionId:'v'+i,byteSize:32*1024*1024}))).success,false);
} finally {await rm(cwd,{recursive:true,force:true});}
console.log('Project media pins preserve bytes and reject changed, oversized or escaping files');
