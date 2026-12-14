#!/usr/bin/env node
/**
* MusicFree 社区插件测试器（全量）。
*
* 做法：拉 13 份社区订阅清单（官方示例、qwerwhr、hebijunge 四份、martin 三份、
* hhym MyGo 58 站、gwjwin、juejijianghuaa、kalisgp 聚合），
* 再加 51 个不在清单里的单个插件（xiajiajun516 聚合、粽子聚合、cnctem 8 个、24bit、GD音乐台、
* LmLanmei64 39 个），去重后逐个测——
* 下载.js 文件，用 Node vm 沙箱加载（不执行宿主任何敏感代码），
* 调 search 搜 3 首固定测试歌，调 getMediaSource 拿播放链接，
* 再对播放链接做 HEAD/Range 请求验证能打开、记延迟。
* 按厂商分组，每厂商只留搜索最快的 1-2 个优胜者，写入 plugins.json。
*
* 清单与插件地址以原始公开地址为准；MF_ENV=officeshare 时，
* 拉取与下载改走国内出口可达的镜像（gitcode、GitHub Pages、akaere、gh-proxy）。
* results.json 里记的仍是原始地址；只有 plugins.json 的发布地址例外：
* GitHub raw 地址统一走 gh.linkseek.net.cn 前缀（国内出口实测最稳），
* 非 GitHub 源不动。
*
* 只测社区里公开的插件，不提供插件、不托管音频。
* 判定不放宽：失败就是失败，原因原样记进 results-all.json / results.json。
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
// 以下均为原始公开地址。MF_ENV=officeshare 时拉取改走镜像（见 fetchUrl）。
official: "https://raw.githubusercontent.com/maotoumao/MusicFreePlugins/master/plugins.json",
qwerwhr: "https://cdn.jsdelivr.net/gh/qwerwhr/musicfree-plugins@main/plugins.json",
hebijunge_main: "https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/sub/padao/main.json",
hebijunge_dj: "https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/sub/padao/dj.json",
hebijunge_radio: "https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/sub/padao/radio.json",
hebijunge_music: "https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/sub/padao/music.json",
martin_z: "https://raw.githubusercontent.com/martin65536/z-music-plugins/main/manifest.json",
martin_yuanli: "https://raw.githubusercontent.com/martin65536/z-music-plugins/main/yuanli/manifest.json",
martin_xiaochen: "https://raw.githubusercontent.com/martin65536/z-music-plugins/main/xiaochen/manifest.json",
hhym_mygo: "https://raw.githubusercontent.com/hhym/musicfree-mygo-plugins/main/plugins.json",
gwjwin: "https://raw.githubusercontent.com/gwjwin/MusicFreePlugins/main/plugins.json",
juejijianghuaa: "https://raw.githubusercontent.com/juejijianghuaa/MusicFreePlugins/master/plugins.json",
kalisgp_hub: "https://raw.githubusercontent.com/kalisgp-cmyk/MusicFreePluginsHub/main/dist/plugins.json",
};

// 不在任何订阅清单里的单个插件。
const DIRECT = [
{
name: "聚合插件（xiajiajun516）",
source: "direct",
url: "https://raw.githubusercontent.com/xiajiajun516/MusicFreePlugins/master/musicfree-aggregate-plugin.js",
},
{
name: "粽子音源",
source: "direct",
url: "https://raw.githubusercontent.com/ZONGZI-000/zongzi-musicfree-plugin/master/zongzimusic.js",
},
{
name: "cnctem-QQ音乐",
source: "direct",
url: "https://raw.githubusercontent.com/cnctem/MusicFreePlugins/main/QQ%E9%9F%B3%E4%B9%90.js",
},
{
name: "cnctem-bili",
source: "direct",
url: "https://raw.githubusercontent.com/cnctem/MusicFreePlugins/main/bili.js",
},
{
name: "cnctem-五音",
source: "direct",
url: "https://raw.githubusercontent.com/cnctem/MusicFreePlugins/main/%E4%BA%94%E9%9F%B3.js",
},
{
name: "cnctem-咪咕",
source: "direct",
url: "https://raw.githubusercontent.com/cnctem/MusicFreePlugins/main/%E5%92%AA%E5%92%95.js",
},
{
name: "cnctem-喜马拉雅",
source: "direct",
url: "https://raw.githubusercontent.com/cnctem/MusicFreePlugins/main/%E5%96%9C%E9%A9%AC%E6%8B%89%E9%9B%85.js",
},
{
name: "cnctem-网易云",
source: "direct",
url: "https://raw.githubusercontent.com/cnctem/MusicFreePlugins/main/%E7%BD%91%E6%98%93%E4%BA%91.js",
},
{
name: "cnctem-酷我",
source: "direct",
url: "https://raw.githubusercontent.com/cnctem/MusicFreePlugins/main/%E9%85%B7%E6%88%91.js",
},
{
name: "cnctem-酷狗",
source: "direct",
url: "https://raw.githubusercontent.com/cnctem/MusicFreePlugins/main/%E9%85%B7%E7%8B%97.js",
},
{
name: "LmLanmei64-0yvPlbubg5VhVTtwPQXmd",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/0yvPlbubg5VhVTtwPQXmd.js",
},
{
name: "LmLanmei64-5CVQwD5ZuIKm6ysdwWvgu",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/5CVQwD5ZuIKm6ysdwWvgu.js",
},
{
name: "LmLanmei64-Ciallo(仅网易)",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/Ciallo%28%E4%BB%85%E7%BD%91%E6%98%93%29.js",
},
{
name: "LmLanmei64-Ew98FtF5cVq1czILeIiAw",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/Ew98FtF5cVq1czILeIiAw.js",
},
{
name: "LmLanmei64-GD音乐台",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/GD%E9%9F%B3%E4%B9%90%E5%8F%B0.js",
},
{
name: "LmLanmei64-GitCode",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/GitCode.js",
},
{
name: "LmLanmei64-QQ(迟言接口)",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/QQ%28%E8%BF%9F%E8%A8%80%E6%8E%A5%E5%8F%A3%29.js",
},
{
name: "LmLanmei64-QQ音乐",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/QQ%E9%9F%B3%E4%B9%90.js",
},
{
name: "LmLanmei64-WebDav v0.1.2",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/WebDav%20v0.1.2.js",
},
{
name: "LmLanmei64-WebDav_lrc",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/WebDav_lrc.js",
},
{
name: "LmLanmei64-Youtube",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/Youtube.js",
},
{
name: "LmLanmei64-bilibili",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/bilibili.js",
},
{
name: "LmLanmei64-soundcloak",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/soundcloak/plugin.js",
},
{
name: "LmLanmei64-wy",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/wy.js",
},
{
name: "LmLanmei64-wyradio_helper",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/wyradio_helper/plugin.js",
},
{
name: "LmLanmei64-元力QQ",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E5%85%83%E5%8A%9BQQ.js",
},
{
name: "LmLanmei64-元力咪咕",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E5%85%83%E5%8A%9B%E5%92%AA%E5%92%95.js",
},
{
name: "LmLanmei64-元力网易",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E5%85%83%E5%8A%9B%E7%BD%91%E6%98%93.js",
},
{
name: "LmLanmei64-元力酷我",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E5%85%83%E5%8A%9B%E9%85%B7%E6%88%91.js",
},
{
name: "LmLanmei64-元力酷狗",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E5%85%83%E5%8A%9B%E9%85%B7%E7%8B%97.js",
},
{
name: "LmLanmei64-咪咕Domdkw",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E5%92%AA%E5%92%95Domdkw.js",
},
{
name: "LmLanmei64-哔哩哔哩_Cookie v0.7.3",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E5%93%94%E5%93%A9%E5%93%94%E5%93%A9_Cookie%20v0.7.3.js",
},
{
name: "LmLanmei64-小秋音乐（歌词）",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E5%B0%8F%E7%A7%8B%E9%9F%B3%E4%B9%90%EF%BC%88%E6%AD%8C%E8%AF%8D%EF%BC%89.js",
},
{
name: "LmLanmei64-歌曲宝",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E6%AD%8C%E6%9B%B2%E5%AE%9D.js",
},
{
name: "LmLanmei64-歌词宝",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E6%AD%8C%E8%AF%8D%E5%AE%9D.js",
},
{
name: "LmLanmei64-歌词网",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E6%AD%8C%E8%AF%8D%E7%BD%91.js",
},
{
name: "LmLanmei64-溯音网易",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E6%BA%AF%E9%9F%B3%E7%BD%91%E6%98%93.js",
},
{
name: "LmLanmei64-爱听",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E7%88%B1%E5%90%AC.js",
},
{
name: "LmLanmei64-碳酸歌词",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E7%A2%B3%E9%85%B8%E6%AD%8C%E8%AF%8D.js",
},
{
name: "LmLanmei64-碳酸氢钠",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E7%A2%B3%E9%85%B8%E6%B0%A2%E9%92%A0.js",
},
{
name: "LmLanmei64-网易(bimiao音源)",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E7%BD%91%E6%98%93%28bimiao%E9%9F%B3%E6%BA%90%29.js",
},
{
name: "LmLanmei64-网易(念心音源)",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E7%BD%91%E6%98%93%28%E5%BF%B5%E5%BF%83%E9%9F%B3%E6%BA%90%29.js",
},
{
name: "LmLanmei64-网易云电台",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E7%BD%91%E6%98%93%E4%BA%91%E7%94%B5%E5%8F%B0.js",
},
{
name: "LmLanmei64-酷我",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E9%85%B7%E6%88%91.js",
},
{
name: "LmLanmei64-酷我Q",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E9%85%B7%E6%88%91Q.js",
},
{
name: "LmLanmei64-酷我_猫",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E9%85%B7%E6%88%91_%E7%8C%AB.js",
},
{
name: "LmLanmei64-酷狗(念心音源)",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E9%85%B7%E7%8B%97%28%E5%BF%B5%E5%BF%83%E9%9F%B3%E6%BA%90%29.js",
},
{
name: "LmLanmei64-酷狗Q",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E9%85%B7%E7%8B%97Q.js",
},
{
name: "LmLanmei64-闻音酷我",
source: "direct",
url: "https://raw.githubusercontent.com/LmLanmei64/MusicFreePlugins/master/dist/%E9%97%BB%E9%9F%B3%E9%85%B7%E6%88%91.js",
},
{
name: "24bit无损",
source: "direct",
url: "https://raw.githubusercontent.com/tankaiha/musicfree-plugin-24bit/main/src/24bit.js",
},
{
name: "GD音乐台",
source: "direct",
url: "https://raw.githubusercontent.com/wlp20190201301-sudo/musicfree-gdmusic/main/gdmusic.js",
},
];

const CONCURRENCY = 4;

// 去重键：去掉代理前缀、jsDelivr 还原成 raw 地址、去掉末尾斜杠。
function canonicalUrl(u) {
let s = String(u ?? "").trim();
for (const p of ["https://gh-proxy.com/", "https://cdn.akaere.online/", "https://ghproxy.net/", "https://gh-proxy.net/"]) {
if (s.startsWith(p)) s = s.slice(p.length);
}
const m = s.match(/^https:\/\/cdn\.jsdelivr\.net\/gh\/([^@\/]+)\/([^@\/]+)@([^\/]+)\/(.+)$/);
if (m) s = `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
return s.replace(/\/$/, "");
}

// officeshare 国内出口：raw.githubusercontent.com 与 cdn.jsdelivr.net 均不通。
// MF_ENV=officeshare 时，拉取与下载按以下映射走镜像；其余环境用原始地址。
// 官方清单走 gitcode，qwerwhr 清单走 GitHub Pages，hebijunge 清单走 akaere，
// 其余 raw/jsdelivr 地址走 gh-proxy.com 前缀。
const OFFICESHARE = process.env.MF_ENV === "officeshare";
const OFFICIAL_LIST = "https://raw.githubusercontent.com/maotoumao/MusicFreePlugins/master/plugins.json";
const QWERWHR_LIST = "https://raw.githubusercontent.com/qwerwhr/musicfree-plugins/main/plugins.json";
function fetchUrl(u) {
if (!OFFICESHARE) return String(u ?? "").trim();
const c = canonicalUrl(u);
if (c === OFFICIAL_LIST) return "https://raw.gitcode.com/maotoumao/MusicFreePlugins/raw/master/plugins.json";
if (c === QWERWHR_LIST) return "https://qwerwhr.github.io/musicfree-plugins/plugins.json";
if (c.startsWith("https://raw.githubusercontent.com/hebijunge/")) return "https://cdn.akaere.online/" + c;
if (c.startsWith("https://raw.githubusercontent.com/") || c.startsWith("https://cdn.jsdelivr.net/")) return "https://gh-proxy.com/" + c;
return c;
}

// 发布用：plugins.json 里的插件地址统一走 gh.linkseek.net.cn 代理。
// officeshare 国内出口实测：ghproxy.net 3 次全是 HTTP 502，直连
// raw.githubusercontent.com 3 次全不通，gh.linkseek.net.cn 3 次全 200。
// 只处理 GitHub raw 地址：直连的加上前缀；已带其他代理前缀的
//（ghproxy.net、gh-proxy.com、akaere、mirror.ghproxy.com、linkseek 等）
// 先剥掉前缀、还原出原始 raw 地址，再统一加 linkseek 前缀。
// 非 GitHub 源（jsDelivr、gitee、第三方解析服务器等）不动。
// 只改 plugins.json 的发布地址；去重、排名、results.json 里的原始地址都不变。
const PUBLISH_PROXY = "https://gh.linkseek.net.cn/";
const PROXY_PREFIXES = [
"https://gh-proxy.com/",
"https://gh-proxy.net/",
"https://ghproxy.net/",
"https://cdn.akaere.online/",
"https://mirror.ghproxy.com/",
"https://gh.linkseek.net.cn/",
];
function publishUrl(u) {
let s = String(u ?? "").trim();
for (let i = 0; i < 3; i++) {
const p = PROXY_PREFIXES.find((x) => s.startsWith(x));
if (!p) break;
s = s.slice(p.length);
}
if (s.startsWith("https://raw.githubusercontent.com/")) return PUBLISH_PROXY + s;
return u;
}

function median(arr) {
const a = [...arr].sort((x, y) => x - y);
const mid = Math.floor(a.length / 2);
return a.length % 2 ? a[mid] : Math.round((a[mid - 1] + a[mid]) / 2);
}

// 按插件名分厂商。顺序有讲究：名字里带多个厂商词时先判定的优先
//（如“云音乐（酷我非VIP）”是酷我不是网易云；“元力MG”是咪咕）。
function vendorOf(name) {
const n = String(name ?? "");
if (/咪咕|元力MG/i.test(n)) return "咪咕";
if (/酷我|KW/i.test(n)) return "酷我";
if (/酷狗|KG/i.test(n)) return "酷狗";
if (/网易|WY|云云/i.test(n)) return "网易云";
if (/QQ|Q音|腾讯/i.test(n)) return "QQ音乐";
if (/喜马拉雅/i.test(n)) return "喜马拉雅";
if (/汽水|qishui/i.test(n)) return "汽水";
if (/bilibili|哔哩|B站/i.test(n)) return "B站";
if (/youtube/i.test(n)) return "Youtube";
if (/navidrome|webdav/i.test(n)) return "自建";
if (/audiomack|suno|udio/i.test(n)) return "海外";
if (/歌词/i.test(n)) return "歌词";
return "其他";
}



const LOAD_TIMEOUT_MS = 30_000;
const SEARCH_TIMEOUT_MS = 30_000;
const MEDIA_TIMEOUT_MS = 30_000;
const URL_CHECK_TIMEOUT_MS = 15_000;
const QUALITIES = ["standard", "low", "high", "super"];

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

const nowIso = () => new Date().toISOString();

// 插件自己的异步请求可能在竞速输掉后才 reject，不接住就会抛到进程外炸掉整轮。
process.on("unhandledRejection", (err) => {
console.error(`未捕获的异步 rejection（已忽略，继续跑）：${err?.message ?? err}`);
});

function withTimeout(promise, ms, label) {
promise.catch(() => {});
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
// 只看状态码与响应头，不读响应体：直播流会无限续，读完永远等不到。
try { await res.body?.cancel(); } catch { /* ignore */ }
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

// 1) 拉全部订阅清单
const subscriptions = {};
for (const [key, url] of Object.entries(SUBSCRIPTIONS)) {
try {
const data = await fetchJson(fetchUrl(url));
const plugins = Array.isArray(data)? data: Array.isArray(data?.plugins)? data.plugins: [];
subscriptions[key] = { ok: true, url, fetchedUrl: fetchUrl(url), count: plugins.length, plugins };
} catch (err) {
subscriptions[key] = { ok: false, url, fetchedUrl: fetchUrl(url), count: 0, plugins: [], error: String(err?.message?? err) };
}
}
for (const [key, sub] of Object.entries(subscriptions)) {
console.log(`订阅 ${key}: ${sub.ok? `ok, ${sub.count} 个插件`: `失败：${sub.error}`}`);
}

// 2) 去重（按规范化后的插件文件 URL）
const seen = new Map();
let rawTotal = 0;
for (const [key, sub] of Object.entries(subscriptions)) {
if (!sub.ok) continue;
for (const p of sub.plugins) {
rawTotal++;
const canon = canonicalUrl(p.url);
if (!canon) continue;
if (!seen.has(canon)) {
seen.set(canon, { name: p.name, source: key, sources: [key], url: fetchUrl(p.url), canonical: canon, version: p.version ?? null });
} else {
const e = seen.get(canon);
if (!e.sources.includes(key)) e.sources.push(key);
}
}
}
for (const d of DIRECT) {
rawTotal++;
const canon = canonicalUrl(d.url);
if (!seen.has(canon)) {
seen.set(canon, { name: d.name, source: d.source, sources: [d.source], url: fetchUrl(d.url), canonical: canon, version: null });
} else {
const e = seen.get(canon);
if (!e.sources.includes(d.source)) e.sources.push(d.source);
}
}
const entries = [...seen.values()];
console.log(`去重：原始 ${rawTotal} 条，去重后 ${entries.length} 个插件`);

// 3) 并发测试（断点续跑：每测完一个就追加写 results-all.partial.jsonl，重启时跳过已测的）
const PARTIAL = "results-all.partial.jsonl";
const resumed = new Map();
try {
const lines = fs.readFileSync(PARTIAL, "utf8").split("\n").filter(Boolean);
for (const line of lines) { const r = JSON.parse(line); if (r?.canonical) resumed.set(r.canonical, r); }
} catch { /* 没有就从头跑 */ }
if (resumed.size) console.log(`断点续跑：已跳过 ${resumed.size} 个已测插件`);
const results = new Array(entries.length);
let idx = 0, done = 0;
async function worker() {
while (idx < entries.length) {
const i = idx++;
const entry = entries[i];
const prev = resumed.get(entry.canonical);
if (prev) {
results[i] = prev;
done++;
if (done % 10 === 0) console.log(`进度 ${done}/${entries.length}`);
continue;
}
console.log(`[${i + 1}/${entries.length}] 测 ${entry.name}（${entry.sources.join(",")}）`);
const r = await testOne(entry, subscriptions, songs);
fs.appendFileSync(PARTIAL, JSON.stringify(r) + "\n", "utf8");
r.sources = entry.sources;
r.canonical = entry.canonical;
r.vendor = vendorOf(entry.name);
const sms = r.search.filter((s) => s.matched && typeof s.searchMs === "number").map((s) => s.searchMs);
r.searchMedianMs = sms.length ? median(sms) : null;
const okMedia = r.media.filter((m) => m.ok && typeof m.ms === "number");
r.mediaMs = okMedia.length ? okMedia[0].ms : null;
results[i] = r;
done++;
if (done % 10 === 0) console.log(`进度 ${done}/${entries.length}`);
}
}
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

// 4) 按厂商分组排名，每厂商留最多 2 个优胜者
const ranking = {};
for (const r of results) {
(ranking[r.vendor] ??= []).push(r);
}
const winners = [];
for (const [vendor, list] of Object.entries(ranking)) {
const passed = list.filter((r) => r.passed).sort((a, b) =>
(a.searchMedianMs ?? 1e9) - (b.searchMedianMs ?? 1e9) || (a.mediaMs ?? 1e9) - (b.mediaMs ?? 1e9));
const top = passed.slice(0, 2);
for (const w of top) winners.push({ name: w.name, url: w.canonical ?? w.url, version: w.version ?? undefined, vendor, searchMedianMs: w.searchMedianMs, mediaMs: w.mediaMs });
console.log(`厂商 ${vendor}：${list.length} 个测完，${passed.length} 个通过，优胜 ${top.map((t) => t.name).join("、") || "无"}`);
}

const passedCount = results.filter((r) => r.passed).length;
const resultsJson = {
generatedAt: nowIso(),
environment: process.env.MF_ENV || (process.env.GITHUB_ACTIONS ? "github-actions" : "local"),
node: process.version,
testSongs: songs,
subscriptions: Object.fromEntries(Object.entries(subscriptions).map(([k, v]) => [k, { url: v.url, fetchedUrl: v.fetchedUrl ?? null, ok: v.ok, count: v.count, error: v.error ?? null }])),
dedup: { rawTotal, uniqueCount: entries.length },
plugins: results,
ranking: Object.fromEntries(Object.entries(ranking).map(([v, list]) => [v, list.map((r) => ({ name: r.name, passed: r.passed, searchMedianMs: r.searchMedianMs, mediaMs: r.mediaMs, failReason: r.failReason })) ])),
winners,
};
const pluginsJson = {
desc: "MusicFree 订阅：经自动测试挑出的插件（能搜、能播）。只收社区公开插件，不提供插件、不托管音频；插件随时可能失效，以仓库里最新的 results.json 为准。",
generatedAt: nowIso(),
plugins: winners.map((w) => ({ name: w.name, url: publishUrl(w.url), version: w.version })),
};
fs.writeFileSync("results-all.json", JSON.stringify(resultsJson, null, 2) + "\n", "utf8");
fs.writeFileSync("results.json", JSON.stringify(resultsJson, null, 2) + "\n", "utf8");
fs.writeFileSync("plugins.json", JSON.stringify(pluginsJson, null, 2) + "\n", "utf8");
console.log(`
完成：${passedCount}/${results.length} 个通过，优胜 ${winners.length} 个，写入 results-all.json、results.json 与 plugins.json`);
}

main().catch((err) => {
console.error(`测试器异常退出：${err?.stack?? err}`);
process.exit(1);
});
