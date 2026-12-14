const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const password = 'MaxSocial123!';

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${text}`);
  }
  return body;
}

async function requestRaw(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, options);
  const text = await response.text();
  return { status: response.status, body: text };
}

async function register(suffix) {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: `Attachment Smoke ${suffix}`,
      email: `attachment-smoke-${id}-${suffix}@example.com`,
      password,
      workspaceName: `Attachment Smoke ${suffix}`
    })
  });
}

async function registerRuntime(owner, name) {
  const registration = await request('/agent-runtimes', {
    method: 'POST',
    headers: { authorization: `Bearer ${owner.token}` },
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      name,
      provider: 'local-codex-cli',
      capabilities: ['local_cli_agent']
    })
  });
  const runtimeHeaders = { authorization: `Bearer ${registration.token}` };
  await request('/runtime/heartbeat', {
    method: 'POST',
    headers: runtimeHeaders,
    body: JSON.stringify({
      capabilities: ['local_cli_agent'],
      providers: [
        {
          providerId: 'codex_cli',
          capabilities: ['local_cli_agent'],
          configured: true,
          credentialMode: 'none',
          settingKeys: []
        }
      ]
    })
  });
  return { registration, runtimeHeaders };
}

const owner = await register('owner');
const outsider = await register('outsider');
const ownerHeaders = { authorization: `Bearer ${owner.token}` };
const { runtimeHeaders } = await registerRuntime(owner, 'Attachment Smoke Runtime');
const { runtimeHeaders: outsiderRuntimeHeaders } = await registerRuntime(outsider, 'Outsider Runtime');
const sourceText = `Attachment smoke source\n${'A'.repeat(130 * 1024)}`;

const attachment = await request(`/workspaces/${owner.workspaceId}/agent-input-attachments`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    filename: 'source-notes.txt',
    contentType: 'text/plain',
    content: sourceText
  })
});

if (
  attachment.byteSize !== Buffer.byteLength(sourceText) ||
  attachment.source !== 'agent_input' ||
  attachment.kind !== 'text' ||
  'storageUrl' in attachment
) {
  throw new Error(`attachment response exposed unexpected data: ${JSON.stringify(attachment)}`);
}

const task = await request('/agent-tasks', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    attachmentIds: [attachment.id],
    kind: 'local_cli_agent',
    input: {
      prompt: 'Read the attached source and summarize it.',
      preferredProviderId: 'codex_cli'
    }
  })
});

const claim = await request('/runtime/tasks/claim', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['local_cli_agent'] })
});

const serializedTask = JSON.stringify(claim.task);
const descriptor = claim.task?.input?.attachments?.[0];
if (
  claim.task?.id !== task.id ||
  !claim.run?.id ||
  descriptor?.id !== attachment.id ||
  descriptor?.filename !== 'source-notes.txt' ||
  serializedTask.includes(sourceText) ||
  serializedTask.includes('file://')
) {
  throw new Error(`claimed task did not contain a safe attachment descriptor: ${serializedTask}`);
}

const download = await fetch(`${apiUrl}${descriptor.downloadPath}`, {
  headers: runtimeHeaders
});
if (!download.ok || Buffer.compare(Buffer.from(await download.arrayBuffer()), Buffer.from(sourceText)) !== 0) {
  throw new Error(`runtime attachment download failed with ${download.status}`);
}

const denied = await requestRaw(descriptor.downloadPath, { headers: outsiderRuntimeHeaders });
if (denied.status !== 403) {
  throw new Error(`outsider runtime attachment download returned ${denied.status}: ${denied.body}`);
}

await request(`/runtime/tasks/${task.id}/complete`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    status: 'completed',
    result: { summary: 'Attachment smoke complete.' }
  })
});

const oversized = await requestRaw(`/workspaces/${owner.workspaceId}/agent-input-attachments`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    ...ownerHeaders
  },
  body: JSON.stringify({
    filename: 'too-large.txt',
    contentType: 'text/plain',
    content: 'B'.repeat(700 * 1024 + 1)
  })
});
if (oversized.status !== 400) {
  throw new Error(`oversized text attachment returned ${oversized.status}: ${oversized.body}`);
}

const videoPath = `/workspaces/${owner.workspaceId}/agent-input-video`;
const videoHeaders = { 'content-type': 'video/mp4', 'x-attachment-filename': 'sample.mp4' };
// Exercise the upload format and size gate without shipping a media fixture.
const videoBytes = Buffer.alloc(800 * 1024);
videoBytes.writeUInt32BE(20);
videoBytes.write('ftypisom', 4);
videoBytes.write('isom', 16);
videoBytes.writeUInt32BE(videoBytes.length - 20, 20);
videoBytes.write('free', 24);
const video = await requestRaw(videoPath, { method: 'POST', headers: { ...ownerHeaders, ...videoHeaders }, body: videoBytes });
if (video.status !== 201) throw new Error(`raw video upload returned ${video.status}: ${video.body}`);
const videoAsset = JSON.parse(video.body);
if (videoAsset.kind !== 'video' || videoAsset.contentType !== 'video/mp4' || videoAsset.byteSize !== videoBytes.length || 'storageUrl' in videoAsset) {
  throw new Error('raw video upload returned an unexpected attachment descriptor');
}

const invalidVideo = await requestRaw(videoPath, { method: 'POST', headers: { ...ownerHeaders, ...videoHeaders }, body: 'not a video' });
if (invalidVideo.status !== 400) throw new Error(`invalid video returned ${invalidVideo.status}`);
const outsiderVideo = await requestRaw(videoPath, {
  method: 'POST', headers: { ...videoHeaders, authorization: `Bearer ${outsider.token}` }, body: videoBytes,
});
if (outsiderVideo.status !== 403) throw new Error(`outsider video upload returned ${outsiderVideo.status}`);

console.log('agent input attachment smoke passed');
