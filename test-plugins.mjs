#!/usr/bin/env node
/**
* MusicFree 社区插件测试器（原型）。
*
* 做法：拉三份社区订阅清单，从中取 5 个插件逐个测——
* 下载.js 文件，用 Node vm 沙箱加载（不执行宿主任何敏感代码），
* 调 search 搜 3 首固定测试歌，调 getMediaSource 拿播放链接，
* 再对播放链接做 HEAD/Range 请求验证能打开、记延迟。
*
* 只测社区里公开的插件，不提供插件、不托管音频。
* 判定不放宽：失败就是失败，原因原样记进 results.json。
*/

import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";

const requireCjs = createRequire(import.meta.url);

// 插件 bundle 常 require 的纯 JS 库（见 MusicFree 插件模板的依赖）。
// 只放这几样：沙箱里不给 fs、child_process、net 等系统能力。
const ALLOWED_REQUIRE = {
  axios: () => requireCjs("axios"),
  cheerio: () => requireCjs("cheerio"),
  "crypto-js": () => requireCjs("crypto-js"),
  dayjs: () => requireCjs("dayjs"),
  "big-integer": () => requireCjs("big-integer"),
  he: () => requireCjs("he"),
  qs: () => requireCjs("qs"),
};

const UA = "musicfree-tested-plugins/0.1.0 (test harness; +https://github.com/MarkWang2021/musicfree-tested-plugins)";

// ---------------------------------------------------------------------------
// 输入
// ---------------------------------------------------------------------------

const SUBSCRIPTIONS = {
official: "https://raw.githubusercontent.com/maotoumao/MusicFreePlugins/master/plugins.json",
qwerwhr: "https://cdn.jsdelivr.net/gh/qwerwhr/musicfree-plugins@main/plugins.json",
hebijunge:
"https://cdn.akaere.online/https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/sub/padao/main.json",
};

// 原型只测 5 个插件。find 表示按名字在某份订阅清单里找，url 表示直接给地址。
const PROTOTYPE = [
{ name: "bilibili（官方）", source: "official", find: { subscription: "official", name: "bilibili"}},
{ name: "Youtube（官方）", source: "official", find: { subscription: "official", name: "Youtube"}},
{ name: "网易云", source: "qwerwhr", find: { subscription: "qwerwhr", name: "网易云"}},
{ name: "QQ音乐（非VIP）", source: "qwerwhr", find: { subscription: "qwerwhr", name: "QQ音乐（非VIP）"}},
{
name: "聚合插件（xiajiajun516）",
source: "direct",
url: "https://raw.githubusercontent.com/xiajiajun516/MusicFreePlugins/master/musicfree-aggregate-plugin.js",
},
];

const LOAD_TIMEOUT_MS = 30_000;
const SEARCH_TIMEOUT_MS = 30_000;
const MEDIA_TIMEOUT_MS = 30_000;
const URL_CHECK_TIMEOUT_MS = 15_000;
const QUALITIES = ["standard", "low", "high", "super"];

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

const nowIso = () => new Date().toISOString();

function withTimeout(promise, ms, label) {
let timer;
const timeout = new Promise((_, reject) => {
timer = setTimeout(() => reject(new Error(`${label} 超时 ${ms}ms`)), ms);
});
return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function fetchText(url, timeoutMs = 20_000) {
const res = await withTimeout(
fetch(url, { headers: { "User-Agent": UA}, redirect: "follow"}),
timeoutMs,
`请求 ${url}`,
);
if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
return await res.text();
}

async function fetchJson(url, timeoutMs = 20_000) {
return JSON.parse(await fetchText(url, timeoutMs));
}

function normalize(s) {
// 繁简只做尽力而为的折叠（视频站标题常用繁体，如 鄧麗君）；
// 覆盖不全时匹配会失败并如实记录，不静默放过。
const trad2simp = { 鄧: "邓", 麗: "丽", 龍: "龙", 雲: "云", 愛: "爱", 樂: "乐", 兒: "儿", 頭: "头", 髮: "发", 麼: "么", 廣: "广", 寫: "写", 學: "学", 國: "国", 會: "会", 來: "来", 時: "时", 間: "间", 車: "车", 門: "门", 開: "开", 關: "关", 電: "电", 話: "话", 說: "说", 讀: "读", 書: "书", 長: "长", 馬: "马", 鳥: "鸟", 魚: "鱼", 麥: "麦", 黃: "黄", 紅: "红", 綠: "绿", 藍: "蓝", 寶: "宝", 貝: "贝", 見: "见", 錢: "钱", 鐵: "铁" };
const folded = String(s ?? "").replace(/[鄧麗龍雲愛樂兒頭髮麼廣寫學國會來時間車門開關電話說讀書長馬鳥魚麥黃紅綠藍寶貝見錢鐵]/g, (c) => trad2simp[c] ?? c);
return folded
.toLowerCase()
.replace(/[\s·•\-_—–~!！?？,，。、；：:「」『』《》〈〉()（）[\]【】"'“”‘’\/\\|@#\$%\^&\*\+=]+/g, "");
}

function matchItem(item, song) {
const title = normalize(item?.title);
const artist = normalize(item?.artist);
const wantTitle = normalize(song.title);
const wantArtist = normalize(song.artist);
const titleOk = Boolean(title && (title.includes(wantTitle) || wantTitle.includes(title)));
const artistOk = Boolean(artist && (artist.includes(wantArtist) || wantArtist.includes(artist)));
const titleHasArtist = Boolean(title && wantArtist && title.includes(wantArtist));
return { titleOk, artistOk, titleHasArtist, ok: titleOk && (artistOk || titleHasArtist || !artist) };
}

// ---------------------------------------------------------------------------
// 沙箱加载插件
// ---------------------------------------------------------------------------

function loadPlugin(code, label) {
const sandbox = {
module: { exports: {}},
exports: {},
console,
setTimeout,
clearTimeout,
setInterval,
clearInterval,
Buffer,
URL,
URLSearchParams,
fetch: (...args) => fetch(...args),
require: (name) => {
if (ALLOWED_REQUIRE[name]) return ALLOWED_REQUIRE[name]();
throw new Error(`沙箱里不提供 require('${name}')`);
},
process: { env: {}, version: process.version},
};
sandbox.global = sandbox;
sandbox.window = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);
const script = new vm.Script(code, { filename: `${label}.js`});
script.runInContext(sandbox, { timeout: LOAD_TIMEOUT_MS});
const exported = sandbox.module.exports;
const plugin = exported?.default?? exported;
if (!plugin || typeof plugin!== "object") throw new Error("加载后没有导出插件对象");
return plugin;
}

// ---------------------------------------------------------------------------
// 播放链接验证
// ---------------------------------------------------------------------------

async function checkMediaUrl(url, extraHeaders = {}, userAgent) {
const headers = { "User-Agent": userAgent || UA,...extraHeaders};
const started = Date.now();
// 先 HEAD；不少音乐服务器不支持 HEAD，再用 Range GET 兜底。
try {
const res = await withTimeout(
fetch(url, { method: "HEAD", headers, redirect: "follow"}),
URL_CHECK_TIMEOUT_MS,
"HEAD 播放链接",
);
if (res.ok || res.status === 206) {
return {
ok: true,
method: "HEAD",
status: res.status,
contentType: res.headers.get("content-type"),
contentLength: res.headers.get("content-length"),
ms: Date.now() - started,
};
}
// 4xx/5xx 也记下来，再试 Range GET 一次。
} catch (err) {
// HEAD 报错就走 GET 兜底，错误原因记在下面。
}
try {
const res = await withTimeout(
fetch(url, { method: "GET", headers: {...headers, Range: "bytes=0-2047"}, redirect: "follow"}),
URL_CHECK_TIMEOUT_MS,
"Range GET 播放链接",
);
// 读一小段就断开，避免下载整首歌。
await res.arrayBuffer().catch(() => undefined);
return {
ok: res.ok || res.status === 206,
method: "GET-range",
status: res.status,
contentType: res.headers.get("content-type"),
contentLength: res.headers.get("content-length"),
ms: Date.now() - started,
};
} catch (err) {
return { ok: false, method: "GET-range", status: null, error: String(err?.message?? err), ms: Date.now() - started};
}
}

// ---------------------------------------------------------------------------
// 单个插件测试
// ---------------------------------------------------------------------------

async function testOne(entry, subscriptions, songs) {
const result = {
name: entry.name,
source: entry.source,
url: entry.url?? null,
version: null,
downloadMs: null,
downloadBytes: null,
loadOk: false,
loadError: null,
search: [],
media: [],
trialSuspect: false,
passed: false,
failReason: null,
testedAt: nowIso(),
};

// 1) 确定插件地址
if (entry.find) {
const list = subscriptions[entry.find.subscription];
if (!list?.ok) {
result.failReason = `订阅清单 ${entry.find.subscription} 拉取失败：${list?.error?? "未知"}`;
return result;
}
// 订阅清单里的名字常带空格或不同括号，按折叠后的名字比对。
const hits = list.plugins.filter((p) => normalize(p.name) === normalize(entry.find.name));
if (hits.length === 0) {
result.failReason = `订阅清单里找不到名为「${entry.find.name}」的插件（清单共 ${list.plugins.length} 个）`;
return result;
}
if (hits.length > 1) result.note = `同名插件 ${hits.length} 个，取第一个`;
result.url = hits[0].url;
result.version = hits[0].version?? null;
}

// 2) 下载.js
const dlStarted = Date.now();
let code;
try {
code = await fetchText(result.url, 30_000);
result.downloadMs = Date.now() - dlStarted;
result.downloadBytes = Buffer.byteLength(code, "utf8");
} catch (err) {
result.failReason = `下载插件失败：${String(err?.message?? err)}`;
return result;
}

// 3) 沙箱加载
let plugin;
try {
plugin = loadPlugin(code, entry.name);
result.loadOk = true;
result.version = plugin.version?? result.version;
} catch (err) {
result.failReason = `沙箱加载失败：${String(err?.message?? err)}`;
return result;
}
if (typeof plugin.search!== "function") {
result.failReason = "插件没有 search 方法";
return result;
}
const hasMedia = typeof plugin.getMediaSource === "function";

// 4) 搜 3 首测试歌，取链验证
for (const song of songs) {
const searchRow = { song: `${song.title} - ${song.artist}`, matched: false, searchMs: null, error: null};
const started = Date.now();
let items = [];
try {
const res = await withTimeout(
plugin.search(`${song.title} ${song.artist}`, 1, "music"),
SEARCH_TIMEOUT_MS,
`搜索《${song.title}》`,
);
searchRow.searchMs = Date.now() - started;
items = Array.isArray(res?.data)? res.data: [];
if (items.length === 0) searchRow.error = "搜索返回 0 条结果";
} catch (err) {
searchRow.searchMs = Date.now() - started;
searchRow.error = String(err?.message?? err);
result.search.push(searchRow);
continue;
}
const matched = items.map((it) => ({ item: it,...matchItem(it, song)})).find((m) => m.ok);
if (!matched) {
searchRow.error = `返回 ${items.length} 条，无歌名+歌手匹配项`;
result.search.push(searchRow);
continue;
}
searchRow.matched = true;
searchRow.matchedTitle = matched.item.title;
searchRow.matchedArtist = matched.item.artist;
searchRow.duration = matched.item.duration?? null;
if (typeof matched.item.duration === "number" && matched.item.duration < 60) result.trialSuspect = true;
result.search.push(searchRow);

// 取链
const mediaRow = { song: searchRow.song, quality: null, urlHost: null, ok: false, ms: null, error: null};
if (!hasMedia) {
mediaRow.error = "插件没有 getMediaSource 方法";
result.media.push(mediaRow);
continue;
}
let mediaRes = null;
let attempts = [];
for (const q of QUALITIES) {
try {
mediaRes = await withTimeout(
plugin.getMediaSource(matched.item, q),
MEDIA_TIMEOUT_MS,
`取链《${song.title}》(${q})`,
);
if (mediaRes?.url) {
mediaRow.quality = mediaRes.quality?? q;
attempts.push({ quality: q, ok: true });
break;
}
attempts.push({ quality: q, ok: false, error: "返回空" });
} catch (err) {
attempts.push({ quality: q, ok: false, error: String(err?.message ?? err) });
if (String(err?.message ?? err).includes("超时")) { attempts.push({ quality: q, note: "超时后停止试其余音质" }); break; }
}
}
if (!mediaRes?.url) {
mediaRow.attempts = attempts;
mediaRow.error = attempts.map((a) => `${a.quality}: ${a.error ?? "ok"}`).join(" | ") || "getMediaSource 全部音质都未返回链接";
result.media.push(mediaRow);
continue;
}
try {
mediaRow.urlHost = new URL(mediaRes.url).host;
} catch {
mediaRow.urlHost = "(非法 URL)";
}
const check = await checkMediaUrl(mediaRes.url, mediaRes.headers?? {}, mediaRes.userAgent);
mediaRow.ok = check.ok;
mediaRow.method = check.method;
mediaRow.status = check.status;
mediaRow.contentType = check.contentType?? null;
mediaRow.ms = check.ms;
if (!check.ok) mediaRow.error = check.error?? `播放链接 HTTP ${check.status}`;
result.media.push(mediaRow);
}

const matchedCount = result.search.filter((s) => s.matched).length;
const mediaOkCount = result.media.filter((m) => m.ok).length;
result.summary = { matchedCount, mediaOkCount, songs: songs.length};
if (!result.loadOk) result.failReason = result.failReason?? "加载失败";
else if (matchedCount === 0) result.failReason = "3 首测试歌一首都没搜到匹配项";
else if (mediaOkCount === 0) result.failReason = "搜到了歌，但没有一条播放链接能打开验证";
else result.passed = true;
return result;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

async function main() {
const songs = JSON.parse(fs.readFileSync(new URL("./test-songs.json", import.meta.url), "utf8"));

// 拉三份订阅清单（只记数量与成败，不信任清单里的任何描述）。
const subscriptions = {};
for (const [key, url] of Object.entries(SUBSCRIPTIONS)) {
try {
const data = await fetchJson(url);
const plugins = Array.isArray(data)? data: Array.isArray(data?.plugins)? data.plugins: [];
subscriptions[key] = { ok: true, url, count: plugins.length, plugins};
} catch (err) {
subscriptions[key] = { ok: false, url, count: 0, plugins: [], error: String(err?.message?? err)};
}
}
for (const [key, sub] of Object.entries(subscriptions)) {
console.log(`订阅 ${key}: ${sub.ok? `ok, ${sub.count} 个插件`: `失败：${sub.error}`}`);
}

const results = [];
for (const entry of PROTOTYPE) {
console.log(`\n== 测 ${entry.name} ==`);
const r = await testOne(entry, subscriptions, songs);
console.log(
` 加载:${r.loadOk? "ok": "失败"} 匹配:${r.summary?.matchedCount?? 0}/${songs.length} ` +
`可播:${r.summary?.mediaOkCount?? 0}/${songs.length} ` +
`试听嫌疑:${r.trialSuspect? "是": "否"} 通过:${r.passed? "是": "否"}` +
(r.failReason? ` 原因:${r.failReason}`: ""),
);
results.push(r);
}

const passed = results.filter((r) => r.passed);
const resultsJson = {
generatedAt: nowIso(),
environment: process.env.GITHUB_ACTIONS? "github-actions": "local",
node: process.version,
testSongs: songs,
subscriptions: Object.fromEntries(
Object.entries(subscriptions).map(([k, v]) => [k, { url: v.url, ok: v.ok, count: v.count, error: v.error?? null}]),
),
plugins: results,
};
const pluginsJson = {
desc: "MusicFree 订阅：经自动测试挑出的插件（能搜、能播）。只收社区公开插件，不提供插件、不托管音频；插件随时可能失效，以仓库里最新的 results.json 为准。",
generatedAt: nowIso(),
plugins: passed.map((r) => ({ name: r.name, url: r.url, version: r.version?? undefined})),
};

fs.writeFileSync("results.json", JSON.stringify(resultsJson, null, 2) + "\n", "utf8");
fs.writeFileSync("plugins.json", JSON.stringify(pluginsJson, null, 2) + "\n", "utf8");
console.log(`\n完成：${passed.length}/${results.length} 个通过，写入 results.json 与 plugins.json`);
}

main().catch((err) => {
console.error(`测试器异常退出：${err?.stack?? err}`);
process.exit(1);
});
