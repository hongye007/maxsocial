const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const email = process.env.SEED_EMAIL ?? 'demo@maxsocial.local';
const password = process.env.SEED_PASSWORD ?? 'MaxSocial123!';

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
    const error = new Error(`${path} returned ${response.status}: ${text}`);
    error.status = response.status;
    throw error;
  }

  return body;
}

async function authenticate() {
  try {
    return await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'MaxSocial Demo',
        email,
        password,
        workspaceName: 'MaxSocial Demo Workspace'
      })
    });
  } catch (error) {
    if (error.status !== 409) {
      throw error;
    }

    return request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
  }
}

const auth = await authenticate();
const headers = { authorization: `Bearer ${auth.token}` };

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'MaxSocial Demo Telegram',
    accountHandle: '@maxsocial_demo',
    connectionMode: 'manual',
    publishingMode: 'manual_package'
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}/virtual-team`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    name: 'Demo Publishing Team',
    description: 'A small virtual team for validating the MVP loop.',
    styleGuide: 'Practical, crisp, and useful for content operators.',
    roles: [
      {
        role: 'chief_editor',
        name: 'Chief Editor',
        instructions: 'Choose concrete angles and protect the core message.',
        enabled: true
      },
      {
        role: 'operations_planner',
        name: 'Publishing Operator',
        instructions: 'Prepare manual packages and schedule review-ready jobs.',
        enabled: true
      }
    ]
  })
});

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'telegram',
    title: 'Demo: why content workflows need an operating loop',
    content:
      'The useful product promise is not one more editor. It is a repeatable path from inspiration to package-ready platform copy.',
    hook: 'Good content systems make publishing boring in the best way.',
    category: 'Product Story',
    tags: ['demo', 'workflow', 'publishing']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'MaxSocial MVP workflow',
    inspirationItemIds: [inspiration.id],
    selectedChannelIds: [channel.id]
  })
});

const topic = await request('/topics/from-candidate', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    candidateId: run.topicCandidates[0].id
  })
});

const project = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Demo the MaxSocial MVP loop from topic to publish package.'
  })
});

const generated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    platforms: ['telegram', 'bilibili']
  })
});

const variantIds = generated.variants.map((variant) => variant.id);
await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds
  })
});

const publishPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    variantIds
  })
});

await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    channelId: channel.id,
    scheduledFor: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  })
});

console.log('Seeded local MaxSocial demo data.');
console.log(`Email: ${email}`);
console.log(`Password: ${password}`);
console.log(`Workspace: ${auth.workspaceId}`);
console.log(`Project: ${project.id}`);
console.log(`Publish package: ${publishPackage.id}`);
