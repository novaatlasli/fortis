# Fortis 交接说明

写于 2026-12-15，对应代码 `0327d8d`（内容 0.3.0，外壳 0.3.0）。给接手的新对话看：读完这一份，就能接着改，不用再翻旧对话。

## 一、它是什么，往哪走

Fortis 起初是一份自重训练计划（参考《囚徒健身》两册，2026-12-09 到 2027-05 底）的手机版，现在定位为“私人秘书”式的全能应用：训练、日程、饮食、学习专注、提醒，下一步接入 Ivy（作者在电脑上自己做的 AI 助手）当大脑。

已定的方向：

- 安卓应用，先给自己用，暂不推广、不上架。
- 代码放公开仓库，个人数据放私有仓库，以后加一个电脑端统计页。
- 离线能用是底线：没网时训练、日程、饮食估算、语音输入都照常工作；联网后才用到大模型。
- Ivy 接入的设想见第八节。

## 二、仓库、发布与账号

| 项 | 位置 |
|---|---|
| 代码 | github.com/novaatlasli/fortis（公开，分支 main） |
| 数据同步 | github.com/novaatlasli/fortis-data（私有），文件 `data/fortis.json` |
| 安装包 | github.com/novaatlasli/fortis/releases，最新 v0.3.0，`Fortis.apk` 约 13.6 MB |
| 网页预览 | claude.ai artifact，slug `7f09d562-cde6-4708-8098-f05d0a6b482b`，上次发布的是内容 0.2.0，已过时 |
| 健身计划文档 | Docs artifact「健身计划（2026年12月—2027年5月）」https://claude.ai/artifact/P2ZWLaJfXurFFm8X8SQgNa |
| 签名文件 | 作者电脑桌面 `Fortis 签名\`（fortis.jks、FORTIS_KEYSTORE_B64.txt、说明.txt）；仓库 secret `FORTIS_KEYSTORE_B64` 已配 |

- GitHub 账号 `novaatlasli`。Claude 的 GitHub App 只装在 fortis 和 fortis-data 两个仓库，云端会话可以直接 push。
- 作者 Chrome 里登录了 GitHub。看 Actions 日志要通过 Claude in Chrome 打开任务页，读 `.js-check-step-line`；未登录的 API 能查运行状态和 Release。
- 签名：别名 `fortis`，RSA 4096，有效期 100 年。jks 丢了就没法覆盖安装旧版，只能卸载重装。
- 应用包名 `io.github.novaatlasli.fortis`。

## 三、架构

整个应用分两层，改动时先想清楚动的是哪一层。

**内容层（网页）**：`src/*.js` 和 `style.css` 由 `build.py` 内联成一个 `dist/index.html`，同时写出 `dist/version.json`（`{version, minShell}`）。界面和逻辑几乎都在这一层，改完 push 到 main，手机打开应用就能热更新，不用重装。

**外壳层（安卓）**：Capacitor 9。需要原生能力（新插件、新权限、小组件）时才改，改完要发新安装包、重装。

- 构建：AGP 9.4.1，Gradle 9.8.2，minSdk 26，compile/target 37，CI 用 Java 21。本地 `npx cap` 要 Node 24（会话里在 `/tmp/n24` 装过）。
- 插件：core、android、local-notifications、app、preferences、filesystem、share、haptics（都是 @9）。
- 自写插件：
  - `FortisNative`：设系统闹钟、屏幕常亮、刷新小组件、applyBundle、bootOk、resetBundle。
  - `Speech`：sherpa-onnx 离线识别，提供 load、start、stop、status。
  - `TodayWidget`：桌面小组件。
- 原生库只保留 arm64-v8a，压缩打包，去掉了用不到的 c-api 和 cxx-api。

**热更新流程**

1. JS 拉 raw.githubusercontent.com 上的 `dist/version.json` 和 `index.html`。
2. 校验 `<!-- FORTIS_BUNDLE x.y.z -->` 标记，写到 DATA 目录 `bundles/<ver>/index.html`。
3. 调 `FortisNative.applyBundle`，它会设置 SharedPreferences `CapWebViewSettings.serverBasePath`，并打上 trial 标记。
4. 下次启动时，MainActivity 检查 attempting/trial 标记：JS 启动成功会调 `bootOk()`；没调就回滚到上一个版本。
5. `minShell` 高于已装的外壳时不更新，这时要提示用户装新包。

**版本号**

- `package.json` 的 version 就是外壳版本（versionName），versionCode 是 CI 的 run_number。
- `app.js` 的 `APP_VERSION` 是内容版本。
- 同一个外壳版本再 push，会覆盖同名 Release 的 apk。

**CI**（`.github/workflows/android.yml`）

1. npm ci，`python3 build.py`，`cap sync`。
2. 下载 sherpa-onnx 1.13.8 的 AAR 到 `android/app/libs`。
3. 解码 keystore，打 release 包。
4. 在 main 上，按 package.json 的版本自动建或更新 Release。

注意：

- 从会话里推 tag 会断连，所以改成由 main 自动发版。
- Maven 中央仓库偶尔返回 429，已加 Gradle 缓存；再遇到就重跑。

**数据**

- 状态保存在 Preferences 的 `fortis.v1`（网页里是 localStorage）。
- 同步：用 GitHub Contents API 把数据 PUT 到 fortis-data。fine-grained PAT 由作者在应用里自己填，只存在手机上，上传前会剔除。90 秒防抖，切到后台时也会同步。

**通知编号**

| 编号 | 用途 |
|---|---|
| 1–4 | 每日提醒：起床、训练、拉伸、睡觉 |
| 301 | 学习提醒 |
| 302 | 休息结束 |
| 303 | 组间休息结束 |
| 2000 起 | 日程提醒；每次重排前先取消上一批（记在 `S.agendaNids`） |

**离线语音**

- 模型是 SenseVoice int8，从 Hugging Face `csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17` 下载 `model.int8.onnx`（239 MB）和 `tokens.txt`，存到 DATA 目录 `asr/`。
- 在 计划 → 设置 → 离线语音 里下载。
- 交互是按住说话；浏览器预览里退回到 Web Speech API。

## 四、文件地图

| 文件 | 内容 |
|---|---|
| `src/data.js` | PLAN（阶段按天数划分：适应 0–11、打底 12–67、增长 68–123、减脂 124–172；减量周在第 47/89/131 天；测试在第 0/47/89/131/171 天；颈部分级关口在第 0/19/40 天）、EX（动作阶梯与升级标准）、SESSIONS（推A、拉A、下肢、推B、拉B）、热身/早晨/睡前/久坐、MEALS、蛋白质表、原则、特殊情况、弹力带 |
| `src/detail.js` | 24 个动作的详情：步骤、感觉、常见错误、注意事项、降阶、进阶 |
| `src/native.js` | `N` 桥：存取、通知、常亮、闹钟、小组件、震动、热更新、同步、导出、返回键、退出、权限；`N.P(name)` 取原生插件 |
| `src/app.js` | 状态、迁移、工具函数、训练轮换 `suggest()`、时间线 `timeline()`（每项都有固定 id：wake / morning / breakfast / lunch / nap / presnack / train / dinner / nsnack / evening / bed）、各页面、弹窗、`boot()` |
| `src/modes.js` | 首页分区；学习、引导、跟练模式；秒表、动作详情、不适记录、每周回顾、小组件信息 |
| `src/food.js` | 离线食物库：约 80 种食材（每 100 克）、约 40 种成品（每份）、10 种做法加油量、份量和量词；提供 `estimateOne`、`estimateMeal` |
| `src/secretary.js` | 日程（合并时间线 `dayTimeline`、自然语言解析 `parseAgenda`、确认卡、改动计划项、提醒）、饮食打卡、喝水、离线语音、左右滑切换 |
| `build.py` | 拼接顺序：data、detail、native、app、modes、food、secretary，最后调用 `boot()` |
| `test/`（不进仓库） | Playwright 脚本，用 `/usr/bin/google-chrome`：flow.py、flow3.py、parse.py、logic.py |

数据结构 `S`：

- `settings`：wake、sleep、train、start、studyMin、breakMin、reminders、syncToken、syncRepo。
- 训练进度：levels、levelHistory、tests、weekly。
- 每日记录 `logs[日期]`：type、done、hit、sleep、protein（旧的手填值）、food[]、water、waterLog[]、discomfort、baseEdit、study。
- 日程：`agenda[]`（id、title、date、time、end、repeat、days、remind、note、skip[]）、`baseEdit{}`（长期改动）、agendaNids、agendaDay。
- 其他：study、sleepStart、lastSync。

## 五、已经做了什么

**0.2.x**

- 首页四个分区：学习、锻炼、跟练、喝水。
- 学习模式：默认 45 分钟后提醒站起来，时长可调。
- 训练：引导模式会记录每组，计时类动作用秒表。早晨和睡前有跟练。
- 记录与提醒：不适记录、每周回顾、每日提醒、闹钟联动、桌面小组件。
- 其他：同步、热更新和回滚；背景随 10 个时段变化，夜里用深色；返回要连续侧滑两次才退出。

**0.3.0**

- 导航改为 今天 / 日程 / 训练 / 记录 / 计划。饮食参考移到 计划 → 饮食。计划和记录里左右滑切子页，日程页左右滑切日期。
- 日程：
  - 一句话识别，能听懂日期、时段、几点几分、“几点多”、时间段、每天、工作日、每周几、提前提醒、“半小时后”。
  - 识别结果先进确认卡，每一项都能改。
  - 计划里的固定项可以改时间、内容、提醒，也能隐藏，可以只改当天或以后都这样。
  - 自己加的事项支持重复和提醒。
- 饮食打卡：
  - 按“食材 + 做法 + 份量”估算热量和蛋白质，结果可改，改克数会按比例重算。
  - 有常吃的快捷按钮；查不到的食物标出来，让用户手填。
- 喝水：点一下 +250 ml，长按选量，可以自定义、减去或撤销上一次。
- 离线语音：见第三节。

**测试情况**：以上功能都在浏览器里自动化测过，**还没在真机上验证**。作者的备用机是 5 年内的安卓机，型号未知。

## 六、已知问题和风险

1. **没上过真机。** 语音模型加载和识别速度、通知（各厂商对省电和自启动的限制）、长按、侧滑，都需要实测。
2. **签名密码写在公开的 workflow 里**（`fortis-release`）。jks 本身是私密的，所以风险不大。要彻底一点，可以改为从 secret 读取，并换一个新密码重新签名；但换签名意味着要卸载重装。
3. **计划项的提醒按当天时间线推算。** 只有打开应用时才按新的一天重排，所以连续多天不打开，提醒时间可能偏。
4. **解析是规则写的。** “几点多”按一刻记；没说上下午的 1–6 点当成下午；“晚上12点”识别不对。确认卡可以兜底，以后可以让 Ivy 来解析。
5. **食物估算误差在 20% 左右。** 油炸类估得偏高。成品每份按中份算。
6. **模型从 Hugging Face 下载。** 作者在国外，没问题；如果以后在国内用，要换镜像（例如 hf-mirror.com）。
7. **安装包只支持 64 位手机。**

## 七、待办

- 作者装好 0.3.0 后，收集真机反馈并修问题，按手机品牌给通知和自启动的设置指引。
- 电脑端统计页：GitHub Pages 加 token 读取 fortis-data。开 Pages 属于改仓库设置，动手前要先问作者。
- 网页预览 artifact 更新到 0.3.0。
- 第六节第 2 条：签名密码改从 secret 读取（可选）。
- Ivy 接入，见下一节。

## 八、Ivy 接入（第三步）的设想

作者那边的 Ivy：最早基于 DeepSeek 的开源项目，已有语音和记忆，是个半成品，正在比较各家厂商的 API。作者希望除了实体以外，能想到的功能都做；对离线的要求不高，本地部署大模型可以以后再说。作者说会把 Ivy 项目发过来，还没发，文件夹路径也还不知道。

目前的方案（还没和作者逐条确认，开工前要对一遍）：

- **大脑**：走 OpenAI 兼容接口，先用 DeepSeek，可切换厂商。API key 由作者自己填，只存在手机上。
- **记忆**：存在手机本地，可同步到私有仓库。
- **工具调用**：把应用已有的功能开放给 Ivy，例如加日程（复用确认卡）、记饮食（复用估算加确认）、开始学习或训练、查记录、调整计划。
- **语音**：先用离线识别输入；语音合成用系统 TTS 或云端，可选。
- **断网时**：退回到现有的规则解析和离线库。
- **联网时**：让 Ivy 估算库里没有的食物，并解析复杂的日程句子。

## 九、合作上要注意的

- 全程用中文。动手做最终成果前，先把问题问清、确认；交付前退到整体看一遍，主动说出最可能被挑的两三处，以及为什么仍然这样做。
- 不要附和，自己判断；觉得某一步不需要，就直说不做。用“首个”，不用“唯一”。
- 文件要放到作者电脑上时，主动申请文件夹权限，直接存（例如桌面）。
- 密码、token、API key、签名 secret 都由作者自己粘贴；授权页面由作者自己点。Claude 可以填非机密的字段，例如 secret 的名字。
