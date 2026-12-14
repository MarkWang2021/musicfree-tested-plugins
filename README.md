# MusicFree 实测插件订阅

自动测试 MusicFree 社区插件，挑出能搜、能播、够快的，生成订阅文件。像 IPTV 测直播源一样，这里测的是插件。

## 订阅文件

- `plugins.json`：本次测试通过的插件清单（MusicFree 里「设置 → 插件设置 → 订阅」粘贴订阅地址即可订阅）。
  - 主订阅（HKCloud）：`https://cloud.taila09cc6.ts.net/musicfree/plugins.json`
  - 备用镜像（jsDelivr，走本仓库）：`https://cdn.jsdelivr.net/gh/MarkWang2021/musicfree-tested-plugins@main/plugins.json`
- `results.json` / `results-all.json`：每一次测试的完整记录——每个插件的加载、搜索、取链是否成功，各步耗时，失败原因原样记录，不放宽判定。

## 测什么

`test-plugins.mjs` 每天 03:00（北京时间）在 officeshare 上自动跑一次：

1. 拉 13 份社区订阅清单（官方示例、qwerwhr、hebijunge 四份、martin 三份、hhym MyGo 58 站、gwjwin、juejijianghuaa、kalisgp 聚合），再加 51 个不在清单里的单个插件（xiajiajun516 聚合、粽子聚合、cnctem 8 个、LmLanmei64 39 个、24bit、GD音乐台），去重后约 338 个插件。
2. 下载插件 `.js`，在 Node `vm` 沙箱里加载（超时 30 秒），不执行宿主任何敏感代码。
3. 用 `test-songs.json` 里的 3 首固定测试歌调 `search`，检查返回里有没有歌名+歌手匹配项。
4. 对匹配项调 `getMediaSource` 拿播放链接，再对链接做 HEAD/Range 请求验证能打开、记延迟。
5. 搜到的曲目时长明显短于原时长（如小于 60 秒）时，标记为试听嫌疑。
6. 按厂商分组，每厂商只留搜索最快的 1–2 个优胜者，写入 `plugins.json`。

过关标准：加载成功、至少 1 首歌搜到匹配项、至少 1 条播放链接能打开验证。连续失败的插件会被剔出订阅。

清单与插件地址以原始公开地址为准；`MF_ENV=officeshare` 时，拉取与下载改走国内出口可达的镜像（gitcode、GitHub Pages、akaere、gh-proxy），但写入 `plugins.json` 的仍是原始地址。

发布用的 `plugins.json` 里，GitHub raw 地址统一走 `gh.linkseek.net.cn` 前缀（国内出口实测：ghproxy.net 全 502、直连不通、linkseek 全 200），已带其他代理前缀的先还原再统一加，非 GitHub 源（jsDelivr、gitee、第三方解析服务器等）不动。

订阅清单每周检查一次有没有新的社区源，有候选只记录、不自动接入。

## 手动跑一次

```bash
npm install
node test-plugins.mjs
```

也可以在 GitHub Actions 页面对 `test.yml` 点 Run workflow 手动触发（定时触发已停，只跑 officeshare 的每天定时）。

## 声明

- 我们不提供插件，不托管音频。这里测的都是社区里公开的插件，订阅文件只是测试结果的筛选清单。
- 插件随时可能失效（厂商改接口、上验证码、作者停更），以仓库里最新的 `results.json` 为准。
- 只收「免费能播完整版」的结果；30 秒试听、VIP 曲不算过关。
