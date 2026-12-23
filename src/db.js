// 数据库层：手机上用 SQLite（外壳插件 FortisDb），浏览器预览里没有，照旧用 localStorage。
// 表结构只能往后加：改结构就在 MIGRATIONS 末尾追加一组语句，不要改已经发布过的那几组。
const DB = (() => {
  const MIGRATIONS = [[
    // 应用状态：S 拆成行存放，改了哪一行就只写哪一行
    'CREATE TABLE kv (k TEXT PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL)',
    'CREATE TABLE logs (date TEXT PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL)',
    'CREATE TABLE agenda (id TEXT PRIMARY KEY, ord INTEGER NOT NULL, date TEXT, json TEXT NOT NULL, updated INTEGER NOT NULL)',
    // 原话：只增不改不删，由触发器把关
    `CREATE TABLE messages (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, conv TEXT, role TEXT NOT NULL CHECK (role IN ('user','eva')), text TEXT NOT NULL, meta TEXT)`,
    'CREATE INDEX messages_ts ON messages (ts)',
    `CREATE TRIGGER messages_no_delete BEFORE DELETE ON messages BEGIN SELECT RAISE(ABORT, '原话不能删除'); END`,
    `CREATE TRIGGER messages_no_update BEFORE UPDATE OF id, ts, role, text ON messages BEGIN SELECT RAISE(ABORT, '原话不能修改'); END`,
    // 记忆：core 永久，stage 阶段，daily 日常
    `CREATE TABLE memories (id TEXT PRIMARY KEY, tier TEXT NOT NULL CHECK (tier IN ('core','stage','daily')), text TEXT NOT NULL,
      starts TEXT, ends TEXT, source TEXT, status TEXT NOT NULL CHECK (status IN ('active','archived','done','void')),
      rev INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL)`,
    'CREATE INDEX memories_tier ON memories (tier, status)',
    `CREATE TRIGGER memories_no_delete BEFORE DELETE ON memories BEGIN SELECT RAISE(ABORT, '记忆只能作废，不能删除'); END`,
    // 改动记录：每次改动前后的内容都留着
    `CREATE TABLE memory_log (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, mem TEXT NOT NULL,
      op TEXT NOT NULL CHECK (op IN ('add','edit','void','extend','finish','archive')), before TEXT, after TEXT,
      actor TEXT NOT NULL CHECK (actor IN ('user','eva','app')), reason TEXT)`,
    'CREATE INDEX memory_log_ts ON memory_log (ts)',
    `CREATE TRIGGER memory_log_no_delete BEFORE DELETE ON memory_log BEGIN SELECT RAISE(ABORT, '改动记录不能删除'); END`,
    `CREATE TRIGGER memory_log_no_update BEFORE UPDATE ON memory_log BEGIN SELECT RAISE(ABORT, '改动记录不能修改'); END`,
    // 待确认：Eva 想写入永久或阶段记忆，先放这里
    `CREATE TABLE proposals (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, op TEXT NOT NULL CHECK (op IN ('add','edit','void')), mem TEXT,
      data TEXT NOT NULL, reason TEXT, status TEXT NOT NULL CHECK (status IN ('pending','accepted','rejected')), decided INTEGER)`,
    // 检索索引：从原话和记忆算出来的缓存，随时可以重建
    'CREATE VIRTUAL TABLE fts USING fts4(kind, ref, body, notindexed=kind, notindexed=ref)',
  ]];
  let P = null, ok = false, info = {}, err = '';

  async function open() {
    P = N.P('FortisDb'); if (!P) return false;
    try {
      info = await P.open();
      if (info.version > MIGRATIONS.length) throw new Error('数据库是更新版本的应用建的，请先更新 Fortis');
      for (let v = info.version || 0; v < MIGRATIONS.length; v++) await P.exec({ statements: MIGRATIONS[v].map(sql => ({ sql })), version: v + 1 });
      info = await P.info(); ok = true; err = '';
    } catch (e) { ok = false; err = (e && e.message) || '打不开'; }
    return ok;
  }
  const run = statements => P.exec({ statements });
  const all = async (sql, args) => (await P.query({ sql, args: args || [] })).rows;
  const one = async (sql, args) => (await all(sql, args))[0] || null;
  const getKv = async k => { const r = await one('SELECT json FROM kv WHERE k = ?', [k]); return r ? JSON.parse(r.json) : null; };
  const putKv = (k, v) => run([kvStmt(k, v)]);
  const kvStmt = (k, v) => ({ sql: 'INSERT OR REPLACE INTO kv (k, json, updated) VALUES (?, ?, ?)', args: [k, JSON.stringify(v), Date.now()] });

  /* ---------- 应用状态 S ---------- */
  let cache = new Map(); // 上次写进库里的内容，用来比对出改动的行
  function split(s) {
    const rows = new Map();
    for (const k of Object.keys(s)) {
      if (s[k] === undefined) continue;
      if (k === 'logs') for (const d of Object.keys(s.logs)) rows.set('l:' + d, JSON.stringify(s.logs[d]));
      else if (k === 'agenda') (s.agenda || []).forEach((ev, i) => rows.set('a:' + ev.id, i + '|' + JSON.stringify(ev)));
      else rows.set('s:' + k, JSON.stringify(k === 'settings' ? Object.assign({}, s.settings, { syncToken: '' }) : s[k]));
    }
    return rows;
  }
  async function writeState(s) {
    const rows = split(s), st = [], now = Date.now();
    for (const [key, val] of rows) {
      if (cache.get(key) === val) continue;
      const id = key.slice(2);
      if (key[0] === 'l') st.push({ sql: 'INSERT OR REPLACE INTO logs (date, json, updated) VALUES (?, ?, ?)', args: [id, val, now] });
      else if (key[0] === 'a') { const p = val.indexOf('|'), json = val.slice(p + 1); st.push({ sql: 'INSERT OR REPLACE INTO agenda (id, ord, date, json, updated) VALUES (?, ?, ?, ?, ?)', args: [id, +val.slice(0, p), JSON.parse(json).date || null, json, now] }); }
      else st.push({ sql: 'INSERT OR REPLACE INTO kv (k, json, updated) VALUES (?, ?, ?)', args: [key, val, now] });
    }
    for (const key of cache.keys()) if (!rows.has(key)) {
      const id = key.slice(2);
      st.push(key[0] === 'l' ? { sql: 'DELETE FROM logs WHERE date = ?', args: [id] } : key[0] === 'a' ? { sql: 'DELETE FROM agenda WHERE id = ?', args: [id] } : { sql: 'DELETE FROM kv WHERE k = ?', args: [key] });
    }
    if (!st.length) return 0;
    st.push(kvStmt('savedAt', now));
    await run(st); cache = rows; return st.length - 1;
  }
  async function readState() {
    const kv = await all("SELECT k, json FROM kv WHERE k LIKE 's:%'"); if (!kv.length) return null;
    const s = {}; kv.forEach(r => { s[r.k.slice(2)] = JSON.parse(r.json); });
    s.logs = {}; (await all('SELECT date, json FROM logs ORDER BY date')).forEach(r => { s.logs[r.date] = JSON.parse(r.json); });
    const ag = await all('SELECT json FROM agenda ORDER BY ord'); s.agenda = ag.map(r => JSON.parse(r.json));
    cache = split(s); return s;
  }
  async function dailyBackup() {
    if (!ok) return; const d = ymd(new Date()); if (info.lastBackup === d) return;
    try { info = await P.backup(); } catch (e) {}
  }
  return { MIGRATIONS, open, run, all, one, getKv, putKv, kvStmt, writeState, readState, dailyBackup,
    get ok() { return ok; }, get info() { return info; }, get err() { return err; }, refresh: async () => { if (ok) info = await P.info(); return info; } };
})();

/* ---------- 机密：同步令牌、加密钥匙 ---------- */
const Secret = {
  async get(key) { const f = N.P('FortisNative'); if (!f) return ''; try { return (await f.secretGet({ key })).value || ''; } catch (e) { return ''; } },
  async set(key, value) { const f = N.P('FortisNative'); if (!f) return false; try { await f.secretSet({ key, value: value || '' }); return true; } catch (e) { return false; } },
};
