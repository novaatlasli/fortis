// 记忆：原话（messages）是源头，只增不删；记忆分三层；检索索引只是缓存。
// Eva 只能提“新增、修改、作废”三种操作：涉及永久和阶段的先进待确认，日常的直接执行。
const TIERS = { core: '永久', stage: '阶段', daily: '日常' };
const MEM_OPS = { add: '新增', edit: '修改', void: '作废', extend: '延期', finish: '结束', archive: '归档' };
const Mem = (() => {
  const ARCHIVE_DAYS = 30;
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const CJK = '\\u3400-\\u9fff\\uf900-\\ufaff';
  const RUNS = new RegExp(`[${CJK}]+|[a-z0-9]+`, 'g'), isCjk = new RegExp(`^[${CJK}]`);

  /* 中文按相邻两字切开存，系统自带的 FTS4 就能搜中文，不挑安卓版本 */
  function grams(text) {
    const out = [];
    for (const r of String(text).normalize('NFKC').toLowerCase().match(RUNS) || []) {
      if (!isCjk.test(r)) { out.push(r); continue; }
      for (let i = 0; i < r.length; i++) out.push(r.slice(i, i + 2)); // 末尾留一个单字，搜单字时用得上
    }
    return out;
  }
  function matchAll(q) {
    return (q.normalize('NFKC').toLowerCase().match(RUNS) || []).map(r => {
      if (!isCjk.test(r) || r.length === 1) return r + '*';
      const g = []; for (let i = 0; i < r.length - 1; i++) g.push(r.slice(i, i + 2));
      return `"${g.join(' ')}"`;
    }).join(' ');
  }
  const matchAny = q => [...new Set(grams(q).filter(g => g.length > 1 || !isCjk.test(g)))].slice(0, 40).join(' OR ');
  const ftsPut = (kind, ref, text) => ({ sql: 'INSERT INTO fts (kind, ref, body) VALUES (?, ?, ?)', args: [kind, ref, grams(text).join(' ')] });
  const ftsDel = (kind, ref) => ({ sql: 'DELETE FROM fts WHERE rowid IN (SELECT rowid FROM fts WHERE kind = ? AND ref = ?)', args: [kind, ref] });

  /* ---------- 原话 ---------- */
  async function say(role, text, conv, meta) {
    const m = { id: id(), ts: Date.now(), role, text, conv: conv || null };
    await DB.run([{ sql: 'INSERT INTO messages (id, ts, conv, role, text, meta) VALUES (?, ?, ?, ?, ?, ?)', args: [m.id, m.ts, m.conv, role, text, meta ? JSON.stringify(meta) : null] }, ftsPut('msg', m.id, text)]);
    return m;
  }

  /* ---------- 改动：唯一的写入口，改动和记录在同一个事务里 ---------- */
  const get = mid => DB.one('SELECT * FROM memories WHERE id = ?', [mid]);
  function check(m) {
    if (!m.text || !m.text.trim()) throw new Error('内容不能为空');
    if (!TIERS[m.tier]) throw new Error('层级不对');
    if (m.tier === 'stage') { if (!m.starts || !m.ends) throw new Error('阶段记忆要有起止日期'); if (m.ends < m.starts) throw new Error('结束日期早于开始日期'); }
  }
  async function apply(op, mid, data, actor, reason, extra) {
    const now = Date.now(); const old = mid ? await get(mid) : null; let m;
    if (op === 'add') m = { id: id(), tier: data.tier, text: (data.text || '').trim(), starts: data.starts || null, ends: data.ends || null, source: data.source || null, status: 'active', rev: 1, created: now, updated: now };
    else {
      if (!old) throw new Error('这条记忆不存在');
      if (old.status === 'void') throw new Error('这条记忆已经作废');
      m = Object.assign({}, old, { rev: old.rev + 1, updated: now });
      if (op === 'edit') ['tier', 'text', 'starts', 'ends'].forEach(k => { if (data[k] !== undefined) m[k] = k === 'text' ? data[k].trim() : data[k] || null; });
      else if (op === 'extend') m.ends = data.ends;
      else m.status = { void: 'void', finish: 'done', archive: 'archived' }[op];
    }
    if (m.tier !== 'stage') { m.starts = null; m.ends = null; }
    check(m);
    const cols = ['id', 'tier', 'text', 'starts', 'ends', 'source', 'status', 'rev', 'created', 'updated'];
    const st = [op === 'add'
      ? { sql: `INSERT INTO memories (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, args: cols.map(c => m[c]) }
      : { sql: 'UPDATE memories SET tier = ?, text = ?, starts = ?, ends = ?, status = ?, rev = ?, updated = ? WHERE id = ?', args: [m.tier, m.text, m.starts, m.ends, m.status, m.rev, m.updated, m.id] },
      { sql: 'INSERT INTO memory_log (id, ts, mem, op, before, after, actor, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', args: [id(), now, m.id, op, old ? JSON.stringify(old) : null, JSON.stringify(m), actor, reason || null] },
      ftsDel('mem', m.id)];
    if (m.status !== 'void') st.push(ftsPut('mem', m.id, m.text));
    await DB.run(st.concat(extra || [])); return m;
  }

  /* 作者自己动手 */
  const add = data => apply('add', null, data, 'user');
  const edit = (mid, data) => apply('edit', mid, data, 'user');
  const discard = mid => apply('void', mid, {}, 'user');
  const extend = (mid, ends) => apply('extend', mid, { ends }, 'user');
  const finish = mid => apply('finish', mid, {}, 'user');

  /* Eva 提出的操作 */
  async function propose(ops) {
    const res = { applied: 0, pending: 0, refused: [] };
    for (const o of ops) {
      try {
        if (!['add', 'edit', 'void'].includes(o.op)) throw new Error('不支持的操作');
        const old = o.op === 'add' ? null : await get(o.mem); if (o.op !== 'add' && (!old || old.status === 'void')) throw new Error('这条记忆不存在或已作废');
        const data = {}; ['tier', 'text', 'starts', 'ends', 'source'].forEach(k => { if (o[k] !== undefined) data[k] = o[k]; });
        const tier = data.tier || (old && old.tier);
        if (tier === 'daily' && (!old || old.tier === 'daily')) { await apply(o.op, o.mem, data, 'eva', o.reason); res.applied++; continue; }
        if (o.op !== 'void') check(Object.assign({}, old || {}, data));
        await DB.run([{ sql: "INSERT INTO proposals (id, ts, op, mem, data, reason, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')", args: [id(), Date.now(), o.op, o.mem || null, JSON.stringify(data), o.reason || null] }]); res.pending++;
      } catch (e) { res.refused.push({ op: o, why: e.message }); }
    }
    return res;
  }
  const pending = async () => (await DB.all("SELECT p.*, m.text AS old_text, m.tier AS old_tier FROM proposals p LEFT JOIN memories m ON m.id = p.mem WHERE p.status = 'pending' ORDER BY p.ts")).map(p => Object.assign(p, { data: JSON.parse(p.data) }));
  let queue = Promise.resolve(); // 逐个处理，连点两次也只生效一次
  const decide = (pid, yes) => { const r = queue.then(() => decideOne(pid, yes)); queue = r.catch(() => {}); return r; };
  async function decideOne(pid, yes) {
    const p = await DB.one("SELECT * FROM proposals WHERE id = ? AND status = 'pending'", [pid]); if (!p) return;
    const mark = { sql: 'UPDATE proposals SET status = ?, decided = ? WHERE id = ?', args: [yes ? 'accepted' : 'rejected', Date.now(), pid] };
    if (yes) await apply(p.op, p.mem, JSON.parse(p.data), 'eva', p.reason, [mark]); else await DB.run([mark]);
  }

  /* ---------- 读取 ---------- */
  const list = tier => DB.all(`SELECT * FROM memories WHERE tier = ? AND status ${tier === 'daily' ? "IN ('active','archived')" : "= 'active'"} ORDER BY ${tier === 'stage' ? 'ends, created' : 'updated DESC'} LIMIT 300`, [tier]);
  const due = day => DB.all("SELECT * FROM memories WHERE tier = 'stage' AND status = 'active' AND ends < ? ORDER BY ends", [day]);
  const log = (since, n) => DB.all('SELECT * FROM memory_log WHERE ts >= ? ORDER BY ts DESC LIMIT ?', [since || 0, n || 200]);
  /* 每次对话都带上的前两层 */
  async function context(day) {
    const core = (await list('core')).reverse(), stage = (await list('stage')).filter(m => m.starts <= day);
    return [core.length ? '【永久】\n' + core.map(m => '- ' + m.text).join('\n') : '', stage.length ? '【阶段】\n' + stage.map(m => `- ${m.text}（${m.starts} 至 ${m.ends}${m.ends < day ? '，已到期' : ''}）`).join('\n') : ''].filter(Boolean).join('\n\n');
  }
  /* 先要求全部匹配；没有结果再按匹配的多少排序 */
  async function search(q, n) {
    n = n || 20; const strict = matchAll(q); if (!strict) return [];
    let hits = await DB.all('SELECT kind, ref FROM fts WHERE fts MATCH ? LIMIT 300', [strict]);
    if (!hits.length) {
      const any = matchAny(q); if (!any) return []; const want = new Set(any.split(' OR '));
      hits = (await DB.all('SELECT kind, ref, body FROM fts WHERE fts MATCH ? LIMIT 2000', [any]))
        .map(h => Object.assign(h, { score: new Set(h.body.split(' ').filter(g => want.has(g))).size })).sort((a, b) => b.score - a.score).slice(0, 300);
    }
    const out = [];
    for (const [kind, table, ts] of [['mem', 'memories', 'updated'], ['msg', 'messages', 'ts']]) {
      const refs = hits.filter(h => h.kind === kind); if (!refs.length) continue;
      const score = new Map(refs.map(h => [h.ref, h.score || 0]));
      const rows = await DB.all(`SELECT *, ${ts} AS at FROM ${table} WHERE id IN (${refs.map(() => '?').join(',')})`, refs.map(h => h.ref));
      rows.forEach(r => out.push(Object.assign(r, { kind, score: score.get(r.id) })));
    }
    return out.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, n);
  }
  async function reindex() {
    await DB.run([{ sql: 'DELETE FROM fts' }]);
    for (const [kind, sql] of [['msg', 'SELECT rowid AS r, id, text FROM messages WHERE rowid > ? ORDER BY rowid LIMIT 500'], ['mem', "SELECT rowid AS r, id, text FROM memories WHERE status <> 'void' AND rowid > ? ORDER BY rowid LIMIT 500"]]) {
      let last = -1; for (;;) { const rows = await DB.all(sql, [last]); if (!rows.length) break; last = rows[rows.length - 1].r; await DB.run(rows.map(x => ftsPut(kind, x.id, x.text))); }
    }
  }
  /* 每天一次：日常记忆满 30 天归档，归档后仍能搜到 */
  async function daily() {
    const d = ymd(new Date()); if (!DB.ok || (await DB.getKv('memDaily')) === d) return;
    const old = await DB.all("SELECT id FROM memories WHERE tier = 'daily' AND status = 'active' AND updated < ?", [Date.now() - ARCHIVE_DAYS * 864e5]);
    for (const m of old) await apply('archive', m.id, {}, 'app');
    await DB.putKv('memDaily', d);
  }
  /* 整体导出、合并（备份文件和云端恢复共用）：原话和改动记录按编号去重，记忆取版本高的 */
  const TABLES = { messages: ['id', 'ts', 'conv', 'role', 'text', 'meta'], memories: ['id', 'tier', 'text', 'starts', 'ends', 'source', 'status', 'rev', 'created', 'updated'], memory_log: ['id', 'ts', 'mem', 'op', 'before', 'after', 'actor', 'reason'], proposals: ['id', 'ts', 'op', 'mem', 'data', 'reason', 'status', 'decided'] };
  async function dump() { const o = {}; for (const t of Object.keys(TABLES)) o[t] = await DB.all(`SELECT ${TABLES[t].join(', ')} FROM ${t}`); return o; }
  async function merge(o) {
    const st = [];
    for (const t of Object.keys(TABLES)) for (const r of o[t] || []) {
      const c = TABLES[t], ins = `INSERT OR IGNORE INTO ${t} (${c.join(', ')}) VALUES (${c.map(() => '?').join(', ')})`;
      st.push({ sql: ins, args: c.map(k => r[k] === undefined ? null : r[k]) });
      if (t === 'memories') st.push({ sql: 'UPDATE memories SET tier = ?, text = ?, starts = ?, ends = ?, status = ?, updated = ?, rev = ? WHERE id = ? AND (rev < ? OR (rev = ? AND updated < ?))', args: [r.tier, r.text, r.starts, r.ends, r.status, r.updated, r.rev, r.id, r.rev, r.rev, r.updated] });
      if (t === 'proposals' && r.status !== 'pending') st.push({ sql: "UPDATE proposals SET status = ?, decided = ? WHERE id = ? AND status = 'pending'", args: [r.status, r.decided, r.id] });
    }
    for (let i = 0; i < st.length; i += 500) await DB.run(st.slice(i, i + 500));
    if (st.length) await reindex();
  }
  return { say, get, add, edit, discard, extend, finish, propose, pending, decide, list, due, log, context, search, reindex, daily, dump, merge, grams };
})();
