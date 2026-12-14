import assert from 'node:assert/strict';

import {
  detectPlatformFromUrl,
  extractDouyinVideoId,
  extractHashtags,
  extractKuaishouPhotoId,
  extractUrlFromShareText,
  extractWechatChannelsId,
  extractYouTubeVideoId,
  isAllowedMediaDownloadUrl,
  isDouyinNoteUrl,
  parseDouyinShareHtml,
  parseKuaishouShareHtml,
  parseXiaohongshuHtml,
  parseYouTubeMetadata
} from './media-capture.parsers.js';

const shareText = '5.82 复制打开抖音，看看【创作者的作品】怎么写出高完播率脚本 #短视频运营 #文案技巧 https://v.douyin.com/iRNBhojb/ 复制此链接，打开Dou音搜索！';
const extracted = extractUrlFromShareText(shareText);
assert.equal(extracted, 'https://v.douyin.com/iRNBhojb/');

const detected = detectPlatformFromUrl(extracted!);
assert.equal(detected?.platform, 'douyin');
assert.equal(detectPlatformFromUrl('http://127.0.0.1:8080/internal'), null);
assert.equal(detectPlatformFromUrl('https://evil.example.com/video/123'), null);
assert.equal(isAllowedMediaDownloadUrl('http://127.0.0.1/video.mp4'), false);
assert.equal(isAllowedMediaDownloadUrl('https://v3-web.douyinvod.com/demo/video.mp4'), true);

assert.equal(extractDouyinVideoId(new URL('https://www.douyin.com/video/7441234567890123456')), '7441234567890123456');
assert.equal(extractYouTubeVideoId(new URL('https://youtu.be/dQw4w9WgXcQ')), 'dQw4w9WgXcQ');
assert.deepEqual(extractHashtags('干货分享 #短视频运营 #AI工具 #短视频运营'), ['短视频运营', 'AI工具']);

const routerPayload = {
  loaderData: {
    'video_(id)/page': {
      videoInfoRes: {
        item_list: [
          {
            aweme_id: '7441234567890123456',
            desc: '3个提升完播率的开头钩子 #短视频运营 #口播技巧',
            author: { nickname: '内容方法论' },
            text_extra: [{ hashtag_name: '短视频运营' }],
            video: {
              duration: 42000,
              cover: { url_list: ['https://p3-sign.douyinpic.com/cover.jpeg'] },
              play_addr: { url_list: ['https://aweme.snssdk.com/aweme/v1/playwm/?video_id=abc'] }
            },
            statistics: { digg_count: 12800, comment_count: 340, share_count: 520, collect_count: 2100 }
          }
        ]
      }
    }
  }
};
const douyinHtml = `<html><head><script>window._ROUTER_DATA = ${JSON.stringify(routerPayload)}</script></head><body></body></html>`;
const parsedDouyin = parseDouyinShareHtml(douyinHtml, 'https://www.iesdouyin.com/share/video/7441234567890123456/', '7441234567890123456');
assert.ok(parsedDouyin);
assert.equal(parsedDouyin.authorName, '内容方法论');
assert.equal(parsedDouyin.videoUrl, 'https://aweme.snssdk.com/aweme/v1/play/?video_id=abc');
assert.equal(parsedDouyin.durationSeconds, 42);
assert.deepEqual(parsedDouyin.hashtags, ['短视频运营', '口播技巧']);
assert.equal(parsedDouyin.metrics.likeCount, 12800);

const parsedYt = parseYouTubeMetadata(
  { title: 'Sample Video', author_name: 'Demo', thumbnail_url: 'https://i.ytimg.com/vi/abc/hqdefault.jpg' },
  null,
  'https://www.youtube.com/watch?v=abc',
  'abc'
);
assert.equal(parsedYt.title, 'Sample Video');
assert.equal(parsedYt.authorName, 'Demo');

// WeChat Channels (视频号)
assert.equal(detectPlatformFromUrl('https://weixin.qq.com/sph/ADkQ45qKOV')?.platform, 'wechat_channels');
assert.equal(detectPlatformFromUrl('https://channels.weixin.qq.com/web/pages/feed')?.platform, 'wechat_channels');
assert.equal(detectPlatformFromUrl('https://weixin.qq.com/cgi-bin/other'), null);
assert.equal(extractWechatChannelsId(new URL('https://weixin.qq.com/sph/ADkQ45qKOV')), 'ADkQ45qKOV');

// Kuaishou (快手)
assert.equal(detectPlatformFromUrl('https://v.kuaishou.com/abc123')?.platform, 'kuaishou');
assert.equal(detectPlatformFromUrl('https://www.kuaishou.com/short-video/3xabc123def')?.platform, 'kuaishou');
assert.equal(extractKuaishouPhotoId(new URL('https://www.kuaishou.com/short-video/3xabc123def')), '3xabc123def');
const kuaishouHtml = `<html><head><meta property="og:title" content="快手测试视频 #好物分享" /></head><body><script>window.__INIT__={"mainMvUrls":[{"url":"https:\\/\\/v1.kwaicdn.com\\/upic\\/demo.mp4?tt=b"}]}</script></body></html>`;
const parsedKs = parseKuaishouShareHtml(kuaishouHtml, 'https://www.kuaishou.com/short-video/3xabc123def', '3xabc123def');
assert.ok(parsedKs);
assert.equal(parsedKs.platform, 'kuaishou');
assert.equal(parsedKs.videoUrl, 'https://v1.kwaicdn.com/upic/demo.mp4?tt=b');
assert.deepEqual(parsedKs.hashtags, ['好物分享']);

// Douyin Live Photo / 实况动图 (/note/ + item.images[].video)
assert.equal(isDouyinNoteUrl(new URL('https://www.douyin.com/note/7449876543210987654')), true);
assert.equal(isDouyinNoteUrl(new URL('https://www.douyin.com/video/7449876543210987654')), false);
const douyinLivePhotoHtml = `<html><head><script>window._ROUTER_DATA = ${JSON.stringify({
  loaderData: {
    'note_(id)/page': {
      videoInfoRes: {
        item_list: [
          {
            aweme_id: '7449876543210987654',
            desc: '实况动图测试 #ootd',
            author: { nickname: '穿搭博主' },
            images: [
              {
                url_list: ['https://p3.douyinpic.com/img/live1.jpeg'],
                video: { play_addr: { url_list: ['https://v26.douyinvod.com/aweme/v1/playwm/?video_id=live1'] } }
              },
              {
                url_list: ['https://p3.douyinpic.com/img/live2.jpeg'],
                live_photo_video: { play_addr: { url_list: ['https://v26.douyinvod.com/aweme/v1/play/?video_id=live2'] } }
              }
            ]
          }
        ]
      }
    }
  }
})}</script></head><body></body></html>`;
const parsedDouyinLive = parseDouyinShareHtml(
  douyinLivePhotoHtml,
  'https://www.iesdouyin.com/share/note/7449876543210987654/',
  '7449876543210987654'
);
assert.ok(parsedDouyinLive);
assert.equal(parsedDouyinLive.videoUrl, 'https://v26.douyinvod.com/aweme/v1/play/?video_id=live1');
assert.equal(parsedDouyinLive.coverUrl, 'https://p3.douyinpic.com/img/live1.jpeg');
assert.equal(parsedDouyinLive.livePhotos?.length, 2);
assert.equal(parsedDouyinLive.livePhotos?.[1]?.videoUrl, 'https://v26.douyinvod.com/aweme/v1/play/?video_id=live2');

// Xiaohongshu Live Photo / 实况动图 (window.__INITIAL_STATE__ imageList[].stream)
const xhsLiveHtml = `<html><body><script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"674abc123":{"note":{"noteId":"674abc123","title":"实况图打卡","desc":"周末逛展 #vlog","user":{"nickname":"小红书达人"},"imageList":[{"urlDefault":"https://sns-webpic-qc.xhscdn.com/cover1.jpg","livePhoto":true,"stream":{"h264":[{"masterUrl":"https://sns-video-bd.xhscdn.com/live1.mp4"}]}}],"interactInfo":{"likedCount":"320"},"unused":undefined}}}}}</script></body></html>`;
const parsedXhsLive = parseXiaohongshuHtml(xhsLiveHtml, 'https://www.xiaohongshu.com/explore/674abc123', '674abc123');
assert.ok(parsedXhsLive);
assert.equal(parsedXhsLive.platform, 'xiaohongshu');
assert.equal(parsedXhsLive.videoUrl, 'https://sns-video-bd.xhscdn.com/live1.mp4');
assert.equal(parsedXhsLive.coverUrl, 'https://sns-webpic-qc.xhscdn.com/cover1.jpg');
assert.equal(parsedXhsLive.livePhotos?.length, 1);
assert.equal(parsedXhsLive.authorName, '小红书达人');
assert.equal(parsedXhsLive.metrics.likeCount, 320);

console.log('media-capture.parsers.test.ts passed');
