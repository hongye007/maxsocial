import assert from 'node:assert/strict';
import test from 'node:test';
import {
  customChannelPresets,
  renderCustomChannelOutput,
  renderCustomChannelPath,
  validateCustomChannelContent
} from '../dist/index.js';

test('kevinsay preset validates required custom fields and regex slug', () => {
  const preset = customChannelPresets.find((item) => item.id === 'kevinsay_webhook');
  assert.ok(preset);

  const invalid = validateCustomChannelContent(preset.template.formatSpec, {
    title: '测试文章',
    body: '这是一段超过二十个字的正式正文内容用于校验通过测试。',
    tags: ['AI', 'MaxSocial'],
    mediaUrls: [],
    mediaMode: 'text',
    customFields: {
      slug: 'INVALID SLUG!',
      summary: '',
      category: '不存在的分类'
    }
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.issues.some((i) => i.field === 'customFields.slug' && i.code === 'pattern_mismatch'));
  assert.ok(invalid.issues.some((i) => i.field === 'customFields.summary' && i.code === 'required'));
  assert.ok(invalid.issues.some((i) => i.field === 'customFields.category' && i.code === 'invalid_option'));

  const valid = validateCustomChannelContent(preset.template.formatSpec, {
    title: 'MaxSocial 云端同步上线',
    body: '这是一段超过二十个字的正式正文内容，介绍发布云端同步和自定义渠道格式规范。',
    tags: ['AI', 'MaxSocial'],
    mediaUrls: [],
    mediaMode: 'text',
    publishedAt: '2026-11-28T11:30:00.000Z',
    customFields: {
      slug: 'maxsocial-cloud-sync',
      summary: '一文讲清发布同步与自由扩展渠道',
      category: '工程实践',
      isFeatured: true
    }
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.issues.length, 0);

  const rendered = renderCustomChannelOutput(preset.template.formatSpec, {
    title: 'MaxSocial 云端同步上线',
    body: '正文内容',
    tags: ['AI', 'MaxSocial'],
    mediaUrls: [],
    mediaMode: 'text',
    publishedAt: '2026-11-28T11:30:00.000Z',
    customFields: {
      slug: 'maxsocial-cloud-sync',
      summary: '摘要内容',
      category: '工程实践',
      isFeatured: true
    }
  }, { slug: 'kevinsay', name: '凯文说', version: 1 });

  assert.match(rendered.rendered, /slug: "maxsocial-cloud-sync"/);
  assert.match(rendered.rendered, /category: "工程实践"/);
  assert.match(rendered.rendered, /tags: \["AI","MaxSocial"\]/);
  assert.equal(rendered.payload.schemaVersion, 'maxsocial.publish-webhook.v1');
});

test('personal blog git preset renders safe relative markdown path', () => {
  const preset = customChannelPresets.find((item) => item.id === 'personal_blog_git');
  assert.ok(preset);
  const path = renderCustomChannelPath(
    preset.template.deliveryConfig.pathTemplate ?? '',
    preset.template.formatSpec,
    {
      title: 'Hello Blog',
      body: 'Hello world body content over twenty chars.',
      tags: ['blog'],
      mediaUrls: [],
      mediaMode: 'text',
      publishedAt: '2026-11-28T03:00:00.000Z',
      customFields: { slug: 'hello-blog' }
    }
  );
  assert.equal(path, 'content/posts/2026-11-hello-blog.md');
});
