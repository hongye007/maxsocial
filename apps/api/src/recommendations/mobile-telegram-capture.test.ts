import assert from 'node:assert/strict';

import {
  extractCaptureTextFromTelegramUpdate,
  formatTelegramCaptureReply,
  isTelegramControlCommand,
  parseAllowedChatIds,
  timingSafeEqualSecret
} from './mobile-telegram-capture.service.js';

// 1. parseAllowedChatIds merges comma-separated list and fallback chat id
{
  const ids = parseAllowedChatIds('111, 222 , ', '5144590593');
  assert.equal(ids.size, 3);
  assert.equal(ids.has('111'), true);
  assert.equal(ids.has('222'), true);
  assert.equal(ids.has('5144590593'), true);
}

// 2. timingSafeEqualSecret validates exact secret match
{
  assert.equal(timingSafeEqualSecret('secret-123', 'secret-123'), true);
  assert.equal(timingSafeEqualSecret('secret-123', 'secret-124'), false);
  assert.equal(timingSafeEqualSecret('secret-123', 'short'), false);
  assert.equal(timingSafeEqualSecret('', ''), false);
}

// 3. isTelegramControlCommand detects /connect, /start, /help
{
  assert.equal(isTelegramControlCommand('/connect ab12cd34'), 'connect');
  assert.equal(isTelegramControlCommand('/start@MaxSocialCollectBot'), 'start');
  assert.equal(isTelegramControlCommand('/help'), 'help');
  assert.equal(isTelegramControlCommand('https://v.douyin.com/abc/'), null);
}

// 4. extractCaptureTextFromTelegramUpdate extracts user message & caption, skips bot messages
{
  const msg = extractCaptureTextFromTelegramUpdate({
    update_id: 101,
    message: {
      message_id: 9,
      from: { id: 5144590593, is_bot: false },
      chat: { id: 5144590593 },
      text: '5.82 复制打开抖音 https://v.douyin.com/xxxx/'
    }
  });
  assert.deepEqual(msg, {
    updateId: 101,
    chatId: '5144590593',
    text: '5.82 复制打开抖音 https://v.douyin.com/xxxx/',
    messageId: 9
  });

  const captionMsg = extractCaptureTextFromTelegramUpdate({
    update_id: 102,
    message: {
      message_id: 10,
      from: { id: 5144590593, is_bot: false },
      chat: { id: 5144590593 },
      caption: 'https://www.tiktok.com/@demo/video/123456'
    }
  });
  assert.equal(captionMsg?.text, 'https://www.tiktok.com/@demo/video/123456');

  const botMsg = extractCaptureTextFromTelegramUpdate({
    update_id: 103,
    message: {
      message_id: 11,
      from: { id: 999, is_bot: true },
      chat: { id: 5144590593 },
      text: 'https://v.douyin.com/bot/'
    }
  });
  assert.equal(botMsg, null);
}

// 5. formatTelegramCaptureReply formats created vs deduplicated replies
{
  const createdReply = formatTelegramCaptureReply({
    ok: true,
    source: 'mobile_shortcut',
    workspaceId: 'ws_1',
    created: true,
    parseMode: 'media_capture',
    platform: 'douyin',
    sourceUrl: 'https://www.iesdouyin.com/share/video/123/',
    title: '测试舞蹈视频',
    authorName: '创作者A',
    inspirationItemId: 'insp_1',
    parseWarning: null,
    telegramNotified: false,
    telegramError: null
  });
  assert.match(createdReply, /✅ 已入库 MaxSocial 灵感库/);
  assert.match(createdReply, /平台：抖音/);
  assert.match(createdReply, /作者：创作者A/);

  const dupReply = formatTelegramCaptureReply({
    ok: true,
    source: 'telegram_bot',
    workspaceId: 'ws_1',
    created: false,
    parseMode: 'fallback_url',
    platform: 'web',
    sourceUrl: 'https://example.com/post',
    title: '网页收藏',
    authorName: null,
    inspirationItemId: 'insp_2',
    parseWarning: null,
    telegramNotified: false,
    telegramError: null
  });
  assert.match(dupReply, /♻️ 该链接已在 MaxSocial 灵感库中/);
}

console.log('mobile-telegram-capture.test.ts passed');
