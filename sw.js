/* 安安特种小队 · 离线缓存 Service Worker
   与 index.html 一起部署到站点根目录。联网打开一次后，整包游戏
   （图片/音频/题库全内嵌在 index.html 里）就缓存在设备上，
   之后断网也能从桌面图标进入。
   版本号由 build-single-file.py 按 index.html 内容哈希自动生成：
   内容一变，sw.js 就变，浏览器自动装新版、清旧缓存。
   存档在 localStorage 里，缓存更新不碰存档。 */
'use strict';

var VERSION = '1f6a401db515';
var CACHE = 'anson-squad-' + VERSION;
var INDEX = './index.html';
var CORE = [
  INDEX,
  './manifest.webmanifest',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

/* no-cache = 每次向服务器校验（ETag），没变只回 304，不重复下 10MB；
   变了才下载新版。 */
function freshFetch(url) {
  return fetch(url, { cache: 'no-cache', credentials: 'same-origin' });
}

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    var cache = await caches.open(CACHE);
    /* index.html 必须缓存成功才允许装新版；失败就放弃本次安装，
       旧版缓存原样保留，断网照样能进。 */
    var indexRes = await freshFetch(INDEX);
    if (!indexRes.ok) throw new Error('index precache failed: ' + indexRes.status);
    await cache.put(INDEX, indexRes);
    await Promise.all(CORE.slice(1).map(async function (url) {
      try {
        var res = await freshFetch(url);
        if (res.ok) await cache.put(url, res);
      } catch (e) { /* 图标/manifest 失败不挡游戏离线 */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    var names = await caches.keys();
    await Promise.all(names.map(function (name) {
      if (name.indexOf('anson-squad-') === 0 && name !== CACHE) {
        return caches.delete(name);
      }
    }));
    await self.clients.claim();
  })());
});

/* 后台校验更新：联网时悄悄把新版换进缓存，下次打开生效，
   不打断正在玩的这一局。 */
function revalidate(event, cache, url) {
  event.waitUntil((async function () {
    try {
      var res = await freshFetch(url);
      if (res.ok) await cache.put(url, res);
    } catch (e) { /* 没网就用缓存里的 */ }
  })());
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.headers.has('range')) return;

  if (req.mode === 'navigate') {
    /* 进游戏：有缓存先开缓存（秒进、断网可进），同时后台校验新版；
       没缓存才走网络，下载完顺手存一份。 */
    event.respondWith((async function () {
      var cache = await caches.open(CACHE);
      var cached = await cache.match(INDEX);
      if (cached) {
        revalidate(event, cache, INDEX);
        return cached;
      }
      try {
        var res = await freshFetch(INDEX);
        if (res.ok) await cache.put(INDEX, res.clone());
        return res;
      } catch (e) {
        var fallback = await cache.match(INDEX);
        if (fallback) return fallback;
        throw e;
      }
    })());
    return;
  }

  /* manifest / 图标等同源小文件：缓存优先，后台校验。 */
  event.respondWith((async function () {
    var cache = await caches.open(CACHE);
    var cached = await cache.match(req, { ignoreSearch: true });
    if (cached) {
      revalidate(event, cache, req.url);
      return cached;
    }
    var res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  })());
});

self.addEventListener('message', function (event) {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
