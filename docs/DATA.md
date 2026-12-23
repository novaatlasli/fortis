# 数据底层（0.4.0）

## 存储

- 手机上用系统自带的 SQLite，文件 `databases/fortis.db`。外壳插件 `FortisDb` 只管执行、备份和损坏恢复；表结构和升级语句在 `src/db.js` 的 `MIGRATIONS`。改结构只在末尾追加一组，不改已发布的。
- 应用状态 `S` 仍在内存里用，`save()` 时比对出改动的行再写：`logs` 按天一行，`agenda` 按条一行，其余在 `kv`（键名前缀 `s:`）。
- 启动顺序在 `Store.init()`：库里有数据就读库；没有就把 0.3.0 的存档（localStorage 或 Preferences）搬进来，读回核对一致才启用。旧存档保留，只去掉明文令牌。
- `Store.mode`：`db` 正常；`temp` 表示这次数据库打不开，先记在临时本，下次逐日并回；`local` 是浏览器或还没迁移过。
- 每天第一次切到后台时备份到 `files/backups/`，留最近 7 天和 6 个月的每月第一份。数据库损坏时，坏文件改名留存，从最近的备份恢复。
- 令牌和同步钥匙用系统密钥库加密存放（`Secret`），不进数据库、备份、导出文件。数据不进谷歌云备份。

## 记忆（src/memory.js）

- `messages` 原话，触发器禁止删改。`memories` 三层：`core` 永久、`stage` 阶段（必须有起止日期）、`daily` 日常。记忆只作废不删除，每次改动前后的内容都在 `memory_log`。
- Eva 只能调用 `Mem.propose([{op: 'add'|'edit'|'void', ...}])`。涉及永久和阶段的进 `proposals` 等本人确认，日常的直接写。
- `Mem.context(日期)` 返回每次对话要带的前两层；`Mem.due(日期)` 返回到期的阶段记忆；`Mem.search(词)` 检索原话和记忆。
- 中文按相邻两字切开，存进 FTS4，不挑安卓版本。索引可以用 `Mem.reindex()` 重建。日常记忆满 30 天归档，仍可搜到。

## 同步（src/sync.js）

- `data/fortis.json` 明文，训练、日程、饮食。`private/*.enc` 密文，记忆和对话，按月分文件，只传有变化的。
- 加密：PBKDF2-SHA256（60 万次）由口令算出钥匙，gzip 后用 AES-256-GCM，文件路径作为附加校验数据。口令不保存；忘记口令只影响云端那一份。
- 云端版本不是本机上次传的，就停下来让本人选恢复或覆盖。加密部分先合并再上传。
- 电脑上解开：`node tools/fortis-open.mjs <fortis-data 文件夹> [输出文件夹]`。

## 测试

- `python3 build.py && python3 test/base.py`：浏览器里测内容层。
- 推到 `base-*` 或 `test-*` 分支，会在安卓 11、14、16 模拟器上装正式签名的安装包测试（`test/device.mjs`），安卓 14 那一台先装 0.3.0 再覆盖升级。截图在运行结果的附件里。
