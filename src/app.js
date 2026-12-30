// Fortis app
const APP_VERSION = '0.4.2';
const KEY = 'fortis.v1';

/* ---------- 存储 ---------- */
const Store = {
  mem: null,
  load() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { s = this.mem; }
    return migrate(s);
  },
  mode: 'local', // db：手机上的正常状态；local：浏览器，或还没迁移过；temp：数据库这次打不开，先记临时本
  note: '', dirty: false, job: null,
  save(s) { this.put(s); Sync.soon(syncDone); scheduleWidget(); },
  /* 只存不同步。数据库空闲时立刻写，正在写就等这一轮写完再写一次 */
  put(s) {
    this.mem = s; this.dirty = true;
    if (this.mode === 'db') { if (!this.job) this.job = this.drain(); return; }
    const out = this.mode === 'temp' ? Object.assign({}, s, { settings: Object.assign({}, s.settings, { syncToken: '' }) }) : s;
    try { localStorage.setItem(KEY + (this.mode === 'temp' ? '.temp' : ''), JSON.stringify(out)); } catch (e) { /* 预览环境可能不允许存储 */ }
    if (N.isNative && this.mode === 'local') N.persist(s);
  },
  async drain() {
    try { while (this.dirty) { this.dirty = false; await DB.writeState(this.mem); } this.note = ''; }
    catch (e) { this.dirty = true; this.note = (e && e.message) || '写入失败'; toast('这次改动没有存上：' + this.note); }
    this.job = null;
  },
  async flush() { if (this.mode !== 'db') return; if (this.job) await this.job; if (this.dirty) { this.job = this.drain(); await this.job; } },

  /* 启动时接上数据库；旧版本的存档自动搬进来 */
  async init() {
    if (!N.isNative) return;
    const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
    const old = ls.get(KEY) || await N.restore();
    try {
      if (!(await DB.open())) throw new Error(DB.err);
      // ready 是核对通过才写的标记；没有它说明上次迁移没走完，清掉重来
      const ready = await DB.getKv('ready'); if (!ready) await DB.run(['kv', 'logs', 'agenda'].map(t => ({ sql: 'DELETE FROM ' + t })));
      const inDb = ready ? await DB.readState() : null;
      const token = (await Secret.get('syncToken')) || (old && old.settings && old.settings.syncToken) || '';
      S = migrate(inDb || (old ? JSON.parse(JSON.stringify(old)) : null)); S.settings.syncToken = token;
      if (!inDb) { const seen = new Set(); S.agenda.forEach(x => { if (!x.id || seen.has(x.id)) x.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); seen.add(x.id); }); }
      const temp = inDb && ls.get(KEY + '.temp'); if (temp) mergeTemp(S, temp);
      await DB.writeState(S);
      if (!inDb) {
        const back = migrate(await DB.readState()); back.settings.syncToken = token;
        if (canon(back) !== canon(S)) throw new Error('搬过来的数据核对不上');
        const done = [DB.kvStmt('ready', Date.now())];
        if (old) done.push(DB.kvStmt('migrated', { at: Date.now(), days: Object.keys(S.logs).length }));
        if (old && old.lastSync && !DB.info.recovered) done.push(DB.kvStmt('sync', { adopt: true })); // 以前同步过的同一台手机，第一次不用问
        await DB.run(done);
      }
      this.mode = 'db'; this.note = ''; ls.set(KEY + '.db', '1'); if (temp) ls.set(KEY + '.temp', null);
      if (old && old.settings && old.settings.syncToken && await Secret.set('syncToken', token)) { // 旧存档留作最后的备份，去掉里面的明文令牌
        old.settings.syncToken = ''; const t = JSON.stringify(old); ls.set(KEY, t); await N.scrubLegacy(t);
      }
    } catch (e) {
      this.note = (e && e.message) || '读取失败';
      if (ls.get(KEY + '.db')) { // 数据库里已有正式数据，这次却打不开：先记在临时本里，下次打开时并回去
        this.mode = 'temp'; S = migrate(ls.get(KEY + '.temp') || (old && { settings: old.settings, levels: old.levels })); S.settings.syncToken = await Secret.get('syncToken');
      } else { this.mode = 'local'; S = migrate(old); }
    }
  },
};
/* 临时本里的都是新增内容：逐日并回，不动数据库里原有的 */
function mergeTemp(s, t) {
  for (const d of Object.keys(t.logs || {})) {
    const a = s.logs[d], b = t.logs[d]; if (!a) { s.logs[d] = b; continue; }
    const m = Object.assign({}, a, b, { sets: Object.assign({}, a.sets, b.sets) });
    ['food', 'waterLog', 'discomfort'].forEach(k => { if (a[k] || b[k]) m[k] = (a[k] || []).concat(b[k] || []); });
    ['water', 'protein'].forEach(k => { if (a[k] != null || b[k] != null) m[k] = (a[k] || 0) + (b[k] || 0); });
    if (a.study && b.study) m.study = { min: a.study.min + b.study.min, breaks: a.study.breaks + b.study.breaks };
    s.logs[d] = m;
  }
  const ids = new Set(s.agenda.map(x => x.id)); (t.agenda || []).forEach(x => { if (!ids.has(x.id)) s.agenda.push(x); });
  for (const k of ['weekly', 'tests']) for (const i of Object.keys(t[k] || {})) s[k][i] = Object.assign({}, s[k][i], t[k][i]);
}
const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(i => [i, x[i]])) : x);
const syncDone = r => { if (r && r.ok) { S.lastSync = Date.now(); Store.put(S); } };
function defaults() {
  const levels = {};
  Object.keys(EX).forEach(k => { if (EX[k].ladder) levels[k] = EX[k].start || 0; });
  return {
    v: 1,
    settings: { wake: '07:00', sleep: '23:00', train: '16:30', start: PLAN.defaultStart, studyMin: 45, breakMin: 2,
      reminders: { morning: true, train: true, stretch: true, bed: true }, syncToken: '', syncRepo: 'novaatlasli/fortis-data' },
    levels, logs: {}, weekly: {}, tests: {}, levelHistory: [], agenda: [], baseEdit: {}, study: null, sleepStart: null, created: new Date().toISOString(),
  };
}
function migrate(s) {
  const d = defaults();
  if (!s || typeof s !== 'object') return d;
  s.settings = Object.assign(d.settings, s.settings || {});
  s.levels = Object.assign(d.levels, s.levels || {});
  s.settings.reminders = Object.assign({ morning: true, train: true, stretch: true, bed: true }, s.settings.reminders || {});
  s.logs = s.logs || {}; s.weekly = s.weekly || {}; s.tests = s.tests || {}; s.levelHistory = s.levelHistory || [];
  s.agenda = s.agenda || []; s.baseEdit = s.baseEdit || {};
  s.v = 1;
  return s;
}
let S = Store.load();
const save = () => Store.save(S);

/* ---------- 工具 ---------- */
const $ = sel => document.querySelector(sel);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const today = () => ymd(new Date());
const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fmt = m => { m = ((m % 1440) + 1440) % 1440; return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`; };
const nowMins = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const mondayOf = s => { const d = parse(s); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return ymd(d); };
const cnDate = s => { const d = parse(s); return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]}`; };
const shortDate = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };

/* ---------- 计划推算 ---------- */
const dayIdx = s => diffDays(S.settings.start, s);
function phaseOf(i) { return PLAN.phases.find(p => i >= p.from && i <= p.to) || null; }
function deloadOf(i) { return PLAN.deloads.find(d => i >= d && i <= d + 6); }
const isDeload = i => deloadOf(i) !== undefined;
function weekNo(i) { return Math.floor(i / 7) + 1; }
const TRAIN = PLAN.seq;
const isTrainType = t => TRAIN.includes(t);
const typeName = t => SESSIONS[t] ? SESSIONS[t].name : t === 'ball' ? '休息·娱乐局' : t === 'rest' ? '休息' : '';

function logOf(s, create) {
  if (!S.logs[s] && create) S.logs[s] = { sets: {} };
  return S.logs[s];
}
function doneTrain(s) { const l = S.logs[s]; return !!(l && l.done && isTrainType(l.type)); }

function suggest(s) {
  const i = dayIdx(s);
  if (i < 0) return { type: 'pre', why: `计划从 ${cnDate(S.settings.start)} 开始` };
  const dates = Object.keys(S.logs).filter(d => d < s && doneTrain(d)).sort();
  const last = dates[dates.length - 1];
  const next = last ? TRAIN[(TRAIN.indexOf(S.logs[last].type) + 1) % TRAIN.length] : 'pushA';
  let run = 0; for (let k = 1; k <= 3; k++) { if (doneTrain(addDays(s, -k))) run++; else break; }
  const mon = mondayOf(s); let wk = 0;
  for (let d = mon; d < s; d = addDays(d, 1)) if (doneTrain(d)) wk++;
  if (run >= 3) return { type: 'rest', next, why: '已经连续练了 3 天，今天休息。' };
  if (wk >= 5) return { type: 'rest', next, why: '这周已经练满 5 次，今天休息。' };
  return { type: next, next, why: last ? `上次练的是${typeName(S.logs[last].type)}，按顺序轮到${typeName(next)}。` : '计划的第一次训练。' };
}
function typeOf(s) { const l = S.logs[s]; return (l && l.type) || suggest(s).type; }

function sessionItems(type, s) {
  const i = dayIdx(s); const ph = phaseOf(i); const sess = SESSIONS[type];
  if (!sess) return [];
  return sess.items.filter(it => !it.from || (ph && (ph.id === 'build' || ph.id === 'cut'))).map(it => {
    let sets = it.sets;
    if (ph && ph.id === 'adapt') sets = Math.min(sets, 3);
    if (isDeload(i)) sets = Math.max(1, Math.ceil(sets / 2));
    return Object.assign({}, it, { sets });
  });
}

function milestones(s) {
  const i = dayIdx(s); const out = [];
  PLAN.phases.forEach(p => { if (p.from > i) out.push({ day: p.from, name: `进入${p.name}` }); });
  PLAN.deloads.forEach(d => { if (d > i) out.push({ day: d, name: '减量周和测试' }); });
  const fin = PLAN.tests[PLAN.tests.length - 1]; if (fin.day > i) out.push({ day: fin.day, name: '终测' });
  out.sort((a, b) => a.day - b.day);
  return out;
}

/* 升级判断 */
function lvlOf(ex) { return S.levels[ex] || 0; }
function upgradeReady(key, ex) {
  const E = EX[ex]; if (!E || !E.ladder) return false;
  const L = lvlOf(ex); const step = E.ladder[L]; if (!step || !step.up || L >= E.ladder.length - 1) return false;
  const [ns, nr] = step.up;
  const hits = Object.keys(S.logs).sort().reverse().map(d => S.logs[d].sets && S.logs[d].sets[key]).filter(x => x && x.lvl === L).slice(0, 2);
  if (hits.length < 2) return false;
  return hits.every(h => (h.reps || []).filter(r => r >= nr).length >= ns);
}
function nextLevel(ex) {
  const E = EX[ex]; let n = lvlOf(ex) + 1;
  while (E.ladder[n] && E.ladder[n].gate && lvlOf('neck') < E.ladder[n].gate - 1) n++;
  return Math.min(n, E.ladder.length - 1);
}
function neckGateOpen() {
  const L = lvlOf('neck'); if (L >= 2) return false;
  return dayIdx(today()) >= PLAN.neckGates[L + 1];
}

/* 按当天安排选饮食轮换：训练日对应默认星期的菜单，休息日用周三或周日的 */
const MEAL_BY_TYPE = { pushA: 1, pullA: 2, legs: 4, pushB: 5, pullB: 6 };
function mealFor(s) {
  const t = typeOf(s); if (MEAL_BY_TYPE[t] != null) return MEALS[MEAL_BY_TYPE[t]];
  const wd = parse(s).getDay(); return MEALS[wd === 0 || wd === 6 ? 0 : 3];
}

/* 时间线 */
function timeline(s) {
  const st = S.settings; const W = mins(st.wake); let Sl = mins(st.sleep); if (Sl <= W) Sl += 1440;
  const T = mins(st.train); const type = typeOf(s); const meal = mealFor(s);
  const isMon = parse(s).getDay() === 1; const items = [];
  items.push({ id: 'wake', t: W, tt: '起床', td: '喝 300–500 ml 温水，拉开窗帘见光' + (isMon ? '；空腹称体重、量腰围' : '') });
  items.push({ id: 'morning', t: W + 5, tt: '早晨激活 10 分钟', td: '颈部活动度、猫牛式、髋屈肌拉伸、臀桥、开书', key: 'morning' });
  items.push({ id: 'breakfast', t: W + 30, tt: '早餐', td: meal.b });
  const L = Math.max(720, W + 240);
  items.push({ id: 'lunch', t: L, tt: '午餐', td: meal.l });
  if (L + 40 < 900) items.push({ id: 'nap', t: L + 40, tt: '午睡（可选）', td: '不超过 30 分钟，15:00 以后不睡' });
  if (isTrainType(type)) {
    const sess = SESSIONS[type];
    items.push({ id: 'presnack', t: T - 60, tt: '训练前加餐', td: meal.s });
    items.push({ id: 'train', t: T, tt: `主训练：${sess.name}`, td: `约 ${sess.mins} 分钟，先热身 10 分钟`, key: 'train' });
    items.push({ id: 'dinner', t: T + sess.mins + 25, tt: '晚餐', td: meal.d });
  } else if (type !== 'pre') {
    items.push({ id: 'train', t: T, tt: type === 'ball' ? '娱乐局' : '休息', td: type === 'ball' ? '双打、对拉为主，1.5–2 小时就收' : '多走路，6000–8000 步就够' });
    items.push({ id: 'dinner', t: Math.max(1095, T + 120), tt: '晚餐', td: meal.d + '；主食少半拳' });
  }
  items.push({ id: 'nsnack', t: Sl - 75, tt: '睡前加餐', td: meal.n });
  items.push({ id: 'evening', t: Sl - 30, tt: '睡前拉伸，填打卡', td: '桥、L 形、扭转三项静止，再拉髋和胸', key: 'evening' });
  items.push({ id: 'bed', t: Sl, tt: '上床', td: '手机放到够不着的地方' });
  items.sort((a, b) => a.t - b.t);
  return { items, W, Sl };
}
function nowOnTimeline(tl) {
  let n = nowMins();
  if (n < tl.W - 60) {
    // 起床前一小时以前：还在“昨晚”。如果睡觉时间过了午夜，先看是否还没到睡觉点
    if (tl.Sl > 1440 && n + 1440 < tl.Sl) { n += 1440; }
    else return { n, cur: -1, night: true };
  }
  let cur = -1; tl.items.forEach((it, k) => { if (it.t <= n) cur = k; });
  return { n, cur };
}

/* ---------- 主题 ---------- */
function bandNow() { const m = nowMins(); return BANDS.find(b => m >= b.from && m < b.to) || BANDS[0]; }
function applyTheme() {
  const b = S.previewBand ? BANDS.find(x => x.id === S.previewBand) : bandNow();
  const r = document.documentElement.style;
  r.setProperty('--sky1', b.sky[0]); r.setProperty('--sky2', b.sky[1]); r.setProperty('--sky3', b.sky[2]);
  r.setProperty('--sun', b.sun); r.setProperty('--accent', b.dark ? b.sun : '#ff7a2f');
  document.body.classList.toggle('dark', b.dark);
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = b.sky[0];
  N.bars(b.sky[0], b.sky[2], !!b.dark);
  return b;
}

/* ---------- 图标 ---------- */
const I = {
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dumb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12"/></svg>',
  bowl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 11h18a9 9 0 0 1-18 0Z"/><path d="M8 7c0-1.5 1-2 1-3.5M12 7c0-1.5 1-2 1-3.5M16 7c0-1.5 1-2 1-3.5"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/></svg>',
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1.3Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M8 14h3"/></svg>',
  timer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/></svg>',
};

/* ---------- 视图状态 ---------- */
const V = { tab: 'today', recSub: 'week', planSub: 'phase', date: null };
function viewDate() { return V.date || today(); }

/* ---------- 渲染 ---------- */
function render() {
  const b = applyTheme();
  if (V.mode) { $('#main').innerHTML = renderMode(b); $('#nav').style.display = 'none'; fabDraw(); return; }
  $('#nav').style.display = '';
  const pages = { today: pageToday, agenda: pageAgenda, train: pageTrain, rec: pageRec, plan: pagePlan };
  $('#main').innerHTML = pages[V.tab](b);
  document.querySelectorAll('.nav button').forEach(x => x.classList.toggle('on', x.dataset.tab === V.tab));
  const ds = $('.day-strip .on'); if (ds) ds.parentElement.scrollLeft = ds.offsetLeft - 60;
  fabDraw();
}

function skyArc() {
  const st = S.settings; const W = mins(st.wake); let Sl = mins(st.sleep); if (Sl <= W) Sl += 1440;
  let n = nowMins(); if (n < W - 60 && Sl > 1440) n += 1440;
  const day = n >= W && n <= Sl; const T = mins(st.train);
  const w = 340, P0 = [16, 84], P1 = [w / 2, -20], P2 = [w - 16, 84];
  const pt = t => [(1 - t) * (1 - t) * P0[0] + 2 * (1 - t) * t * P1[0] + t * t * P2[0], (1 - t) * (1 - t) * P0[1] + 2 * (1 - t) * t * P1[1] + t * t * P2[1]];
  const f = Math.min(1, Math.max(0, (n - W) / (Sl - W)));
  const ft = Math.min(1, Math.max(0, (T - W) / (Sl - W)));
  const [sx, sy] = pt(day ? f : 0.5); const [tx, ty] = pt(ft);
  const done = []; for (let k = 0; k <= 30; k++) done.push(pt(f * k / 30).map(v => v.toFixed(1)).join(','));
  const body = day
    ? `<circle cx="${sx}" cy="${sy}" r="16" fill="var(--sun)" opacity=".28"/><circle cx="${sx}" cy="${sy}" r="9" fill="var(--sun)"/>`
    : `<circle cx="${sx}" cy="${sy + 6}" r="9" fill="var(--sun)"/><circle cx="${sx + 4}" cy="${sy + 3}" r="8" fill="var(--sky1)"/>`;
  return `<svg class="arc" viewBox="0 0 ${w} 96" preserveAspectRatio="none" aria-hidden="true">
    <path d="M${P0} Q${P1} ${P2}" fill="none" stroke="var(--head)" stroke-opacity=".28" stroke-width="2" stroke-dasharray="3 6"/>
    ${day ? `<polyline points="${done.join(' ')}" fill="none" stroke="var(--head)" stroke-opacity=".75" stroke-width="2.5" stroke-linecap="round"/>` : ''}
    <circle cx="${tx}" cy="${ty}" r="4" fill="var(--head)" opacity=".7"/>
    ${body}
  </svg>
  <div class="arc-labels"><span>起床 ${st.wake}</span><span>训练 ${st.train}</span><span>睡觉 ${st.sleep}</span></div>`;
}

function pageToday(b) {
  const s = viewDate(); const i = dayIdx(s); const ph = phaseOf(i); const sg = suggest(s); const type = typeOf(s);
  const tl = dayTimeline(s); const isToday = s === today(); const pos = isToday ? nowOnTimeline(tl) : { cur: -1 };
  const lg = S.logs[s] || {}; const ms = milestones(s)[0];
  const total = PLAN.totalDays; const pct = Math.min(100, Math.max(0, (i + 1) / total * 100));
  let head;
  if (i < 0) head = `<div class="dayline"><span class="daynum">${-i}<small>天后开始</small></span></div>`;
  else if (i >= total) head = `<div class="dayline"><span class="daynum">完成<small>计划已结束</small></span></div>`;
  else head = `<div class="dayline"><span class="daynum">第 ${i + 1}<small>/ ${total} 天</small></span>
      ${ph ? `<span class="phase-tag">${ph.name}${isDeload(i) ? '·减量周' : ''}</span>` : ''}</div>`;

  const cur = pos.cur >= 0 ? tl.items[pos.cur] : null; const nxt = tl.items[pos.cur + 1];
  const untilWake = (tl.W - pos.n + 1440) % 1440;
  const nowCard = isToday && pos.night ? `<section class="sheet now"><div class="when">现在</div><div class="what">睡觉时间</div>
      <div class="detail">离 ${S.settings.wake} 起床还有 ${Math.floor(untilWake / 60)} 小时 ${untilWake % 60} 分钟。睡够 8 小时，明天练得动。</div></section>`
    : isToday ? `<section class="sheet now">
      <div class="when">${cur ? '现在' : '今天第一件事'}</div>
      <div class="what">${esc((cur || tl.items[0]).tt)}</div>
      <div class="detail">${esc((cur || tl.items[0]).td)}</div>
      ${nxt ? `<p class="muted" style="margin-top:10px">${fmt(nxt.t)} ${esc(nxt.tt)}，还有 ${Math.max(0, nxt.t - pos.n)} 分钟</p>` : ''}
      ${cur && cur.key === 'train' && isTrainType(type) ? `<button class="btn go block" style="margin-top:12px" data-act="goTrain">开始${typeName(type)}</button>` : ''}
    </section>` : '';

  const typeChips = ['pushA', 'pullA', 'legs', 'pushB', 'pullB', 'rest', 'ball'].map(t =>
    `<button class="chip ${type === t ? 'on' : ''}" data-act="setType" data-type="${t}">${typeName(t)}</button>`).join('');
  const typeCard = i >= 0 && i < total ? `<section class="sheet">
      <div class="spread"><h2 style="margin:0">${isTrainType(type) ? SESSIONS[type].full : typeName(type)}</h2>
        ${lg.done ? '<span class="flag go" style="margin:0">已完成</span>' : ''}</div>
      <p>${esc(lg.type ? '你手动选了今天的安排。' : sg.why)}</p>
      <details class="how"><summary>换一个安排</summary>
        <div class="row wrap" style="margin-top:8px">${typeChips}</div>
        ${lg.type ? '<button class="btn ghost small" style="margin-top:10px" data-act="setType" data-type="">恢复推荐</button>' : ''}
      </details>
      ${isTrainType(type) ? `<button class="btn block" style="margin-top:12px" data-act="goTrain">${lg.done ? '查看训练记录' : '去训练'}</button>` : ''}
    </section>` : '';

  const tlHtml = `<section class="sheet"><div class="spread"><h2 style="margin:0">${isToday ? '完美的一天' : cnDate(s)}</h2>
      <div class="row"><button class="btn ghost small" data-act="editDay">改日程</button><button class="step" data-act="day" data-d="-1" aria-label="前一天">‹</button><button class="step" data-act="day" data-d="1" aria-label="后一天">›</button></div></div>
      <ul class="tl">${tl.items.map((it, k) => {
        const cls = k < pos.cur ? 'past' : k === pos.cur ? 'cur' : '';
        const dn = (it.key === 'morning' && lg.morning) || (it.key === 'evening' && lg.evening) || (it.key === 'train' && lg.done);
        return `<li class="${cls} ${dn ? 'done' : ''} ${it.ev ? 'mine' : ''}"><span class="t">${it.allDay ? '全天' : fmt(it.t)}</span><span class="dot"></span><div><div class="tt">${esc(it.tt)}</div>${it.td ? `<div class="td">${esc(it.td)}</div>` : ''}</div></li>`;
      }).join('')}</ul>
      <p class="muted" style="margin-top:8px">时间是建议。点“改日程”可以插入事项、挪时间、设提醒。</p></section>`;

  const checks = `<section class="sheet"><h2>打卡</h2>
      ${chk('morning', '早晨激活', '10 分钟', lg.morning)}
      ${chk('evening', '睡前拉伸', '10–15 分钟', lg.evening)}
      <div class="check"><span class="lab">昨晚睡了<small>小时，目标 8；睡前点“去睡了”会自动算</small></span><input class="num-in" type="number" step="0.5" min="0" max="14" inputmode="decimal" data-bind="sleep" value="${lg.sleep ?? ''}"></div>
    </section>`;

  const goals = goalCard();
  return `<header class="sky">
      <div class="sky-top"><span class="sky-date">${cnDate(s)}　${b.name}</span><button class="icon-btn" data-act="settings" aria-label="设置">${I.gear}</button></div>
      <div class="hello">${esc(b.hello)}</div>
      ${head}
      ${skyArc()}
      ${i >= 0 && i < total ? `<div class="progress"><i style="width:${pct}%"></i></div>` : ''}
      ${ms ? `<div class="milestone">${ms.day - i} 天后：${ms.name}</div>` : ''}
    </header>
    ${isToday ? tiles() : ''}${nowCard}${isToday && [0, 1].includes(parse(s).getDay()) && dayIdx(s) >= 7 ? reviewCard(parse(s).getDay() === 0 ? mondayOf(s) : addDays(mondayOf(s), -7), parse(s).getDay() === 0 ? '这周回顾' : '上周回顾') : ''}${typeCard}${foodCard(s)}${tlHtml}${checks}${goals}`;
}
function chk(key, lab, sub, on) {
  return `<div class="check"><button class="box ${on ? 'on' : ''}" data-act="toggle" data-key="${key}" aria-label="${lab}" aria-pressed="${!!on}"></button><span class="lab">${lab}<small>${sub}</small></span></div>`;
}
function latestWeekly(k) { const ks = Object.keys(S.weekly).sort().reverse(); for (const w of ks) if (S.weekly[w][k] != null && S.weekly[w][k] !== '') return S.weekly[w][k]; return null; }
function latestTest(k) { const ks = Object.keys(S.tests).map(Number).sort((a, b) => b - a); for (const t of ks) if (S.tests[t][k] != null && S.tests[t][k] !== '') return S.tests[t][k]; return null; }
function goalCard() {
  const cur = { weight: latestWeekly('weight'), waist: latestWeekly('waist'), pullup: latestTest('pullup'), pushup: latestTest('pushup') };
  return `<section class="sheet"><h2>离五月目标</h2>${PLAN.goals.map(g => `<div class="goal"><div><b>${g.name}</b><div class="muted">起点 ${g.start} ${g.unit}</div></div>
    <div><div class="gv">${cur[g.key] != null ? esc(cur[g.key]) + ' ' + g.unit : '还没记录'}</div><div class="gt">目标 ${g.target}${/\d$/.test(g.target) ? ' ' + g.unit : ''}</div></div></div>`).join('')}</section>`;
}

/* 训练页 */
function pageTrain() {
  const s = viewDate(); const i = dayIdx(s); const type = typeOf(s); const lg = S.logs[s] || {};
  const ph = phaseOf(i);
  if (!isTrainType(type)) {
    const sg = suggest(s);
    return `<div class="page-title">训练</div>
      <section class="sheet"><h2>${typeName(type) || '还没开始'}</h2><p>${esc(sg.why || '')}</p>
      ${type === 'pre' ? '' : `<p>休息日想打球就打娱乐局。</p><p class="muted">${BALL_RULE}</p>
      <h3>想练也可以，选一个</h3><div class="row wrap">${TRAIN.map(t => `<button class="chip" data-act="setType" data-type="${t}">${typeName(t)}${t === sg.next ? '（下一个）' : ''}</button>`).join('')}</div>`}
      </section>`;
  }
  const sess = SESSIONS[type]; const items = sessionItems(type, s);
  const flags = [];
  if (ph && ph.id === 'adapt') flags.push('<span class="flag warn">适应期：每个动作最多 3 组，不做到力竭</span>');
  if (isDeload(i)) flags.push('<span class="flag warn">减量周：组数减半，不做到力竭</span>');
  const testDay = PLAN.tests.find(t => t.day === i || (t.day === 0 && i <= 1));
  if (testDay) flags.push(`<span class="flag go">今天有${testDay.name}，在“记录 → 测试”里填</span>`);
  const dis = activeDiscomfort();
  dis.forEach(d => flags.push(`<span class="flag warn">${d.part}不适：${esc(DISCOMFORT_ADVICE[d.part])}</span>`));
  return `<div class="page-title">训练</div>
    <section class="sheet sess-head"><div class="kind">${sess.name}</div><div class="sub">${esc(sess.full)}，约 ${sess.mins} 分钟 · ${cnDate(s)}</div>${flags.join('')}
      <details class="how"><summary>热身 10 分钟</summary><ul class="plain">${WARMUP.map(w => `<li>${esc(w)}</li>`).join('')}</ul></details>
      ${s === today() && !lg.done ? '<button class="btn go block" style="margin-top:12px" data-act="guideStart">开始引导训练</button><p class="muted" style="margin-top:6px">一屏一个动作，做完一组自动开始组间计时，屏幕保持常亮。也可以在下面的列表里自己记。</p>' : ''}
      <button class="btn ghost small" style="margin-top:10px" data-act="discomfortOpen">身体不适</button>
    </section>
    <section class="sheet">${items.map(it => exBlock(it, s)).join('')}</section>
    <section class="sheet">
      ${lg.done ? `<p><b>这次训练已完成。</b></p><button class="btn ghost block" data-act="undoDone">撤销完成</button>`
        : `<button class="btn go block" data-act="finish">完成训练</button><p class="muted" style="margin-top:8px">完成后，下一次会自动轮到${typeName(TRAIN[(TRAIN.indexOf(type) + 1) % 5])}。</p>`}
    </section>`;
}
function exBlock(it, s) {
  const E = EX[it.ex]; const lg = S.logs[s] || {}; const rec = (lg.sets || {})[it.key] || {};
  const ladder = E.ladder; const L = ladder ? lvlOf(it.ex) : null; const step = ladder ? ladder[L] : null;
  const unit = (step && step.unit) || E.unit || '';
  const reps = rec.reps || [];
  const bubbles = []; for (let k = 0; k < Math.max(it.sets, reps.length); k++) {
    const v = reps[k]; const act = v == null && unit === '秒' ? 'sw' : 'set';
    bubbles.push(`<button class="set ${v != null ? 'on' : ''}" data-act="${act}" data-key="${it.key}" data-ex="${it.ex}" data-k="${k}" aria-label="第 ${k + 1} 组">${v != null ? v + (unit === '秒' ? '″' : '') : k + 1}</button>`);
  }
  let title = E.name, lvlRow = '';
  if (ladder) {
    title = it.backoff ? '俯卧撑补量组' : E.name;
    lvlRow = `<div class="ex-lvl"><button class="step" data-act="lvl" data-ex="${it.ex}" data-d="-1" aria-label="降一式">−</button>
      <span class="lv">${esc(step.n)}</span><button class="step" data-act="lvl" data-ex="${it.ex}" data-d="1" aria-label="升一式">＋</button></div>`;
  }
  let up = '';
  if (ladder && !it.backoff && it.ex !== 'neck' && upgradeReady(it.key, it.ex)) {
    up = `<div class="upgrade">连续两次达标，可以升到“${esc(ladder[nextLevel(it.ex)].n)}”<button class="btn go small" data-act="lvlUp" data-ex="${it.ex}">升级</button></div>`;
  }
  if (it.ex === 'neck' && neckGateOpen()) {
    up = `<div class="upgrade">已到第 ${lvlOf('neck') + 2} 级最早开始的日子。练的时候和第二天都不疼、左转没有更差，才升。<button class="btn go small" data-act="lvlUp" data-ex="neck">升级</button></div>`;
  }
  const howTxt = DETAIL[it.ex] ? '' : [step && step.how, it.alt, E.how, E.cue].filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('');
  const prev = lastRecord(it.key, s);
  const upStd = step && step.up ? `升级标准：${step.up[0]} 组 × ${step.up[1]}${unit || ''}${step.side ? '（每侧）' : ''}` : '';
  return `<div class="ex"><div class="ex-title">${esc(title)}</div>${lvlRow}
    <div class="ex-target"><b>${it.sets} 组 × ${esc(it.reps)}</b>${it.rest ? `，组间 ${it.rest >= 120 ? it.rest / 60 + ' 分钟' : it.rest + ' 秒'}` : ''}</div>
    ${it.ex === 'neck' ? '' : `<div class="sets">${bubbles.join('')}${it.rest ? `<button class="timer-btn" data-act="timer" data-sec="${it.rest}">${I.timer}计时</button>` : ''}</div>`}
    ${it.ex === 'neck' ? `<div class="sets"><button class="set ${reps.length ? 'on' : ''}" data-act="neckDone" data-key="${it.key}">${reps.length ? '✓' : '做完'}</button></div>` : ''}
    ${prev ? `<div class="last">上次：${prev}</div>` : ''}
    ${up}
    ${DETAIL[it.ex] ? `<p class="d-key small">${esc(DETAIL[it.ex].key)}</p>${detailHtml(it, false)}` : howTxt || upStd ? `<details class="how"><summary>怎么做${upStd ? '、升级标准' : ''}</summary>${howTxt}${upStd ? `<p class="muted">${upStd}</p>` : ''}</details>` : ''}
  </div>`;
}
function lastRecord(key, s) {
  const d = Object.keys(S.logs).filter(x => x < s && S.logs[x].sets && S.logs[x].sets[key] && (S.logs[x].sets[key].reps || []).length).sort().pop();
  if (!d) return '';
  const r = S.logs[d].sets[key]; const E = EX[key] ? EX[key] : null;
  return `${shortDate(d)}，${r.reps.join(' / ')}`;
}

/* 饮食页 */
function planFood() {
  const s = viewDate(); const i = dayIdx(s); const meal = mealFor(s);
  const cut = i >= 124; const type = typeOf(s);
  const kcal = cut ? 2300 : 2600;
  const adj = type === 'legs' ? '下肢日：午餐和晚餐主食各多半拳。' : (type === 'rest') ? '休息日：主食各少半拳，蛋白质照常。' : type === 'ball' ? '打了娱乐局，主食不用减。' : '';
  return `<section class="sheet"><div class="spread"><h2 style="margin:0">今天吃什么</h2><button class="linkbtn" data-act="tab" data-tab="today">‹ 回去打卡</button></div><p class="muted">${isTrainType(type) ? typeName(type) + '日' : '休息日'}的菜单，约 ${kcal} 千卡${cut ? '（显线期）' : ''}。${adj}</p>
      ${[['早餐', meal.b], ['午餐', meal.l], ['训练前', meal.s], ['晚餐', meal.d], ['睡前', meal.n]].map(([k, v]) => `<div class="meal"><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`).join('')}
      ${cut ? '<p class="muted">显线期：晚餐主食减半，训练前加餐只保留香蕉，肉蛋奶不减。</p>' : ''}
    </section>
    <section class="sheet"><h2>食堂怎么打饭</h2><ul class="plain"><li>主食 1.5–2 拳，训练日晚餐可再多半拳</li><li>肉、鱼、蛋或豆腐 1.5–2 个手掌大</li><li>蔬菜至少 1 拳</li><li>少选油炸、勾芡和汤汁很油的菜；含糖饮料、酒、夜宵都不吃</li></ul>
      <h3>喝水</h3><p>每天 2.5–3 L，打球再多 1 L，尿液淡黄就够了。</p>
      <h3>蛋白粉</h3><p>不会让肌肉长得更快，只是让你更容易吃够。经常不到 120 g 就每天固定加一勺；能吃够就不用买。选分离乳清、正规品牌、最好有第三方检测认证。</p>
      <h3>蛋白质参考</h3><table class="tbl"><tr><th>食物</th><th>分量</th><th>蛋白质</th></tr>${PROTEIN_TABLE.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</table>
      <p class="muted">数值是常见参考值，约数。微波炉不能直接加热带壳的整个鸡蛋。</p>
    </section>
    <section class="sheet"><h2>离线食物库</h2><p class="muted">饮食打卡按这里估算：食材每 100 克的热量和蛋白质，加上做法带进来的油。共 ${FOODS.length} 种食材、${DISHES.length} 种成品。</p>
      <details class="how"><summary>做法怎么算</summary><table class="tbl"><tr><th>做法</th><th>每 100 克多算</th></tr>${METHODS.map(m => `<tr><td>${m.n}</td><td>${m.add} 千卡</td></tr>`).join('')}</table><p class="muted">写了“少油”减半，“很油”加一半。</p></details>
      <details class="how"><summary>食材（每 100 克）</summary><table class="tbl"><tr><th>食材</th><th>千卡</th><th>蛋白</th><th>小/中/大份</th></tr>${FOODS.map(f => `<tr><td>${f.n}</td><td>${f.k}</td><td>${f.p}</td><td>${f.por.join('/')} g</td></tr>`).join('')}</table></details>
      <details class="how"><summary>成品（每份）</summary><table class="tbl"><tr><th>名称</th><th>千卡</th><th>蛋白</th></tr>${DISHES.map(f => `<tr><td>${f.n}（${f.u}）</td><td>${f.k}</td><td>${f.p}</td></tr>`).join('')}</table></details>
    </section>`;
}

/* 记录页 */
const REC_SUBS = [['week', '本周'], ['chart', '曲线'], ['test', '测试'], ['hist', '历史']];
const PLAN_SUBS = [['phase', '阶段'], ['food', '饮食'], ['rule', '原则'], ['ex', '动作'], ['special', '特殊情况'], ['set', '设置']];
const recBody = k => ({ week: recWeek, chart: recChart, test: recTest, hist: recHist }[k])();
function pageRec() {
  const subs = REC_SUBS;
    return `<div class="page-title">记录</div><div class="tabs-sub">${subs.map(([k, n]) => `<button class="chip ${V.recSub === k ? 'on' : ''}" data-act="recSub" data-k="${k}">${n}</button>`).join('')}</div><div class="daywrap tall"><div id="day">${recBody(V.recSub)}</div></div>`;
}
function weekStats(mon) {
  let train = 0, ball = 0, sl = [], pr = [];
  for (let k = 0; k < 7; k++) { const d = addDays(mon, k); const l = S.logs[d]; if (!l) continue;
    if (doneTrain(d)) train++; if (l.type === 'ball') ball++; if (l.sleep) sl.push(+l.sleep); if (protOf(l)) pr.push(protOf(l)); }
  const avg = a => a.length ? (a.reduce((x, y) => x + y, 0) / a.length) : null;
  return { train, ball, sleep: avg(sl), prot: avg(pr) };
}
function recWeek() {
  const mon = mondayOf(today()); const w = S.weekly[mon] || {}; const st = weekStats(mon);
  const sc = (k, n) => `<div class="field"><label>${n}</label><div class="seg">${[...Array(10)].map((_, j) => `<button class="chip ${+w[k] === j + 1 ? 'on' : ''}" style="padding:4px 9px" data-act="score" data-k="${k}" data-v="${j + 1}">${j + 1}</button>`).join('')}</div></div>`;
  return `${reviewCard(mon, '本周回顾')}<section class="sheet"><h2>这周（${shortDate(mon)} 起）</h2>
      <div class="goal"><span>主训练</span><span class="gv">${st.train} / 5</span></div>
      <div class="goal"><span>娱乐局</span><span class="gv">${st.ball} 次</span></div>
      <div class="goal"><span>平均睡眠</span><span class="gv">${st.sleep != null ? st.sleep.toFixed(1) + ' 小时' : '—'}</span></div>
      <div class="goal"><span>平均蛋白质</span><span class="gv">${st.prot != null ? Math.round(st.prot) + ' g' : '—'}</span></div>
    </section>
    <section class="sheet"><h2>周一早上测</h2><p class="muted">空腹，在肚脐水平量腰围，自然呼气后量，不吸肚子。</p>
      <div class="field"><label>体重（kg）</label><input type="number" step="0.1" inputmode="decimal" data-bindw="weight" value="${w.weight ?? ''}"></div>
      <div class="field"><label>腰围（cm）</label><input type="number" step="0.5" inputmode="decimal" data-bindw="waist" value="${w.waist ?? ''}"></div>
      <h3>这一周的感受</h3>${sc('energy', '精力')}${sc('strength', '力量')}${sc('sleepQ', '睡眠')}${sc('joint', '关节')}
      <div class="field"><label>本周调整</label></div><div class="tin sub ml"><textarea class="ta" data-bindw="note" rows="3" placeholder="输入本周调整">${esc(w.note || '')}</textarea>${micBtn()}</div>
    </section>
    <section class="sheet"><h2>调整规则</h2><table class="tbl">
      <tr><td>前 18 周，体重连续 2 周下降</td><td>每天多吃约 200 千卡</td></tr>
      <tr><td>前 18 周，体重每周涨超过 0.3 kg 且腰围在涨</td><td>每天少吃约 200 千卡</td></tr>
      <tr><td>显线期，连续 2 周每周降不到 0.2 kg</td><td>再少吃约 150 千卡，或多走 3000 步</td></tr>
      <tr><td>显线期，每周降超过 0.5 kg 或力量明显下滑</td><td>每天多吃约 150 千卡</td></tr>
      <tr><td>某个动作连续两次没进步</td><td>先查睡眠和蛋白质；第三次还没进步，换离心或辅助版本练 1–2 周</td></tr>
      <tr><td>多个动作停滞、睡不好、浑身发沉</td><td>提前进入减量周</td></tr></table></section>`;
}
function lineChart(pts, unit) {
  if (pts.length < 2) return `<p class="muted">至少记两次才能画出曲线${pts.length ? `（目前 ${pts[0].y} ${unit}）` : ''}。</p>`;
  const W = 340, H = 150, px = 30, py = 18;
  const xs = pts.map(p => p.x), ys = pts.map(p => +p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs); let y0 = Math.min(...ys), y1 = Math.max(...ys); if (y0 === y1) { y0 -= 1; y1 += 1; }
  const X = x => px + (x - x0) / Math.max(1, x1 - x0) * (W - px - 10), Y = y => py + (1 - (y - y0) / (y1 - y0)) * (H - py * 2);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">
    <line x1="${px}" x2="${W - 10}" y1="${H - py}" y2="${H - py}" stroke="var(--line)"/>
    <text x="0" y="${Y(y1) + 4}" font-size="11" fill="var(--ink3)">${y1}</text><text x="0" y="${Y(y0) + 4}" font-size="11" fill="var(--ink3)">${y0}</text>
    <polyline points="${pts.map(p => `${X(p.x)},${Y(+p.y)}`).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map(p => `<circle cx="${X(p.x)}" cy="${Y(+p.y)}" r="3.5" fill="var(--accent)"/>`).join('')}
    <text x="${px}" y="${H - 2}" font-size="11" fill="var(--ink3)">${esc(pts[0].lab)}</text><text x="${W - 10}" y="${H - 2}" font-size="11" fill="var(--ink3)" text-anchor="end">${esc(pts[pts.length - 1].lab)}</text>
  </svg>`;
}
function recChart() {
  const wk = Object.keys(S.weekly).sort();
  const ser = k => wk.filter(w => S.weekly[w][k] !== '' && S.weekly[w][k] != null).map(w => ({ x: dayIdx(w), y: S.weekly[w][k], lab: shortDate(w) }));
  const tk = Object.keys(S.tests).map(Number).sort((a, b) => a - b);
  const tser = k => tk.filter(t => S.tests[t][k] !== '' && S.tests[t][k] != null).map(t => ({ x: t, y: S.tests[t][k], lab: shortDate(addDays(S.settings.start, t)) }));
  return `<section class="sheet"><h2>体重（kg）</h2>${lineChart(ser('weight'), 'kg')}</section>
    <section class="sheet"><h2>腰围（cm）</h2>${lineChart(ser('waist'), 'cm')}</section>
    <section class="sheet"><h2>标准引体（个）</h2>${lineChart(tser('pullup'), '个')}</section>
    <section class="sheet"><h2>标准俯卧撑（个）</h2>${lineChart(tser('pushup'), '个')}</section>`;
}
const TEST_FIELDS = [['pullup', '标准引体（个）'], ['pushup', '标准俯卧撑（个）'], ['dip', '双杠臂屈伸（个）'], ['legraise', '举腿当前式（个）'],
  ['plank', '平板支撑（秒）'], ['hang', '双手悬垂（秒）'], ['rope', '1 分钟跳绳（次）'], ['neckTurn', '大角度左转感受']];
function recTest() {
  const i = dayIdx(today());
  const cur = [...PLAN.tests].reverse().find(t => t.day <= Math.max(i, 0)) || PLAN.tests[0];
  const t = S.tests[cur.day] || {};
  return `<section class="sheet"><h2>${cur.name}</h2><p class="muted">${shortDate(addDays(S.settings.start, cur.day))}${cur.note ? '，' + cur.note : ''}。热身后每项只测一组，项与项之间休息 3–5 分钟。倒立和颈部不测最大值。</p>
      ${TEST_FIELDS.map(([k, n]) => `<div class="field"><label>${n}</label><input type="${k === 'neckTurn' ? 'text' : 'number'}" inputmode="${k === 'neckTurn' ? 'text' : 'numeric'}" data-bindt="${k}" data-day="${cur.day}" value="${esc(t[k] ?? '')}"></div>`).join('')}
      <p class="muted">测试日早上空腹拍正面、侧面、背面三张照片，同一地点、同样光线。</p></section>
    <section class="sheet"><h2>全部测试</h2><table class="tbl"><tr><th>项目</th>${PLAN.tests.map(x => `<th>${shortDate(addDays(S.settings.start, x.day))}</th>`).join('')}</tr>
      ${TEST_FIELDS.slice(0, 7).map(([k, n]) => `<tr><td>${n.replace(/（.*）/, '')}</td>${PLAN.tests.map(x => `<td>${esc((S.tests[x.day] || {})[k] ?? '')}</td>`).join('')}</tr>`).join('')}</table>
      <p class="muted">起点自述：体重 69 kg，腰围 84 cm，引体 4 个，俯卧撑 10 个，平板约 60 秒。</p></section>`;
}
function recHist() {
  const t = today(); const rows = [];
  for (let k = 0; k < 28; k++) { const d = addDays(t, -k); if (dayIdx(d) < 0) break; const l = S.logs[d]; if (!l) continue;
    const ty = l.type || ''; const sets = l.sets ? Object.keys(l.sets).filter(x => (l.sets[x].reps || []).length).length : 0;
    rows.push(`<tr><td>${shortDate(d)} ${WEEK[parse(d).getDay()]}</td><td>${typeName(ty) || '—'}${l.done ? ' ✓' : ''}</td><td>${sets ? sets + ' 个动作' : ''}</td><td>${l.sleep ? l.sleep + 'h' : ''}${protOf(l) ? ' ' + protOf(l) + 'g' : ''}${kcalOf(l) ? ' ' + kcalOf(l) + '千卡' : ''}</td></tr>`); }
  return `<section class="sheet"><h2>最近 4 周</h2>${rows.length ? `<table class="tbl"><tr><th>日期</th><th>安排</th><th>记录</th><th>睡眠/蛋白</th></tr>${rows.join('')}</table>` : '<p>还没有记录。今天练完点“完成训练”，这里就会出现。</p>'}</section>`;
}

/* 计划页 */
const planBody = k => ({ phase: planPhase, food: planFood, rule: planRule, ex: planEx, special: planSpecial, set: planSet }[k])();
function pagePlan() {
  const subs = PLAN_SUBS;
  return `<div class="page-title">计划</div><div class="tabs-sub">${subs.map(([k, n]) => `<button class="chip ${V.planSub === k ? 'on' : ''}" data-act="planSub" data-k="${k}">${n}</button>`).join('')}</div><div class="daywrap tall"><div id="day">${planBody(V.planSub)}</div></div>`;
}
function planPhase() {
  const i = dayIdx(today());
  return `<section class="sheet"><h2>四个阶段</h2>${PLAN.phases.map(p => `<div class="phase-row ${i >= p.from && i <= p.to ? 'cur' : ''}"><span class="bar"></span><div>
      <div class="spread"><span class="pn">${p.name}</span><span class="muted">${shortDate(addDays(S.settings.start, p.from))}–${shortDate(addDays(S.settings.start, p.to))}</span></div>
      <div class="muted">${p.focus.join('；')}</div></div></div>`).join('')}
      <h3>减量周和测试</h3><ul class="plain">${PLAN.deloads.map(d => `<li>${shortDate(addDays(S.settings.start, d))}–${shortDate(addDays(S.settings.start, d + 6))} 减量周，第一天测试</li>`).join('')}
      <li>${shortDate(addDays(S.settings.start, 171))} 前后终测</li><li>春节那周没法正常练，就当减量周，后面的顺延</li></ul></section>
    <section class="sheet"><h2>每周怎么排</h2><ul class="plain">${RULES_WEEK.map(r => `<li>${r}</li>`).join('')}</ul><h3>娱乐局</h3><p>${BALL_RULE}</p></section>`;
}
function planRule() {
  return `<section class="sheet"><h2>核心原则</h2>${PRINCIPLES.map(([a, b]) => `<div class="goal" style="grid-template-columns:1fr"><b>${a}</b><span class="muted" style="font-size:14px">${b}</span></div>`).join('')}</section>
    <section class="sheet"><h2>早晨激活</h2><ul class="plain">${MORNING.map(x => `<li>${x}</li>`).join('')}</ul>
      <h3>睡前拉伸</h3><ul class="plain">${EVENING.map(x => `<li>${x}</li>`).join('')}</ul>
      <h3>久坐打断（每 50 分钟）</h3><ul class="plain">${SITBREAK.map(x => `<li>${x}</li>`).join('')}</ul></section>`;
}
function planEx() {
  const lad = Object.keys(EX).filter(k => EX[k].ladder);
  const flat = Object.keys(EX).filter(k => !EX[k].ladder);
  return lad.map(k => { const E = EX[k]; const L = lvlOf(k);
    return `<section class="sheet"><div class="spread"><h2 style="margin:0">${E.name}</h2><div class="row"><button class="step" data-act="lvl" data-ex="${k}" data-d="-1">−</button><button class="step" data-act="lvl" data-ex="${k}" data-d="1">＋</button></div></div>
      ${E.cue ? `<p class="muted">${esc(E.cue)}</p>` : ''}
      ${E.ladder.map((st, j) => `<div class="phase-row ${j === L ? 'cur' : ''}"><span class="bar"></span><div><div class="pn">${esc(st.n)}${j === L ? '（当前）' : ''}</div>
        ${st.how ? `<div class="muted" style="font-size:14px">${esc(st.how)}</div>` : ''}${st.up ? `<div class="muted">升级：${st.up[0]} 组 × ${st.up[1]}${st.unit || ''}${st.side ? '（每侧）' : ''}</div>` : ''}</div></div>`).join('')}</section>`; }).join('')
    + `<section class="sheet"><h2>其他动作</h2>${flat.map(k => `<div class="goal" style="grid-template-columns:1fr"><b>${EX[k].name}</b><span class="muted" style="font-size:14px">${esc(EX[k].how)}</span></div>`).join('')}</section>`;
}
function planSpecial() {
  return `<section class="sheet"><h2>特殊情况</h2>${SPECIAL.map(([a, b]) => `<div class="goal" style="grid-template-columns:1fr"><b>${a}</b><span class="muted" style="font-size:14px">${b}</span></div>`).join('')}</section>`;
}
function planSet() {
  const st = S.settings;
  return `<section class="sheet"><h2>作息</h2><p class="muted">时间线、提醒都按这里算。</p>
      ${PK.row('time', '起床', 'data-binds="wake"', st.wake)}${PK.row('time', '训练', 'data-binds="train"', st.train)}${PK.row('time', '睡觉', 'data-binds="sleep"', st.sleep)}${PK.row('date', '计划开始日', 'data-binds="start"', st.start)}
      ${N.isNative ? `<div class="lvr"><span>起床闹钟<small class="sm">在手机的“时钟”应用里添加 ${st.wake} 的闹钟</small></span><button class="btn ghost small" data-act="alarmSet">添加</button></div>` : ''}</section>
    ${remindSettings()}
    ${voiceSettings()}
    <section class="sheet"><h2>语音按钮</h2><div class="check"><button class="box ${st.fab === false ? '' : 'on'}" data-act="fabToggle" aria-pressed="${st.fab !== false}" aria-label="悬浮语音按钮"></button><span class="lab">悬浮语音按钮<small>可拖动；推向屏幕边缘可收起，点按恢复</small></span></div></section>
    ${memorySettings()}
    <section class="sheet"><h2>看看不同时段的样子</h2><div class="row wrap">${BANDS.map(b => `<button class="chip ${S.previewBand === b.id ? 'on' : ''}" data-act="preview" data-b="${b.id}">${b.name}</button>`).join('')}
      <button class="chip ${!S.previewBand ? 'on' : ''}" data-act="preview" data-b="">跟随时间</button></div></section>
    <section class="sheet"><h2>数据</h2><p class="muted">数据存在这台设备上${DB.ok ? `，每天自动备份一次（现有 ${DB.info.backups || 0} 份）` : ''}。换设备或卸载之前先导出备份。</p>
      <div class="row wrap"><button class="btn ghost small" data-act="export">导出备份</button><label class="btn ghost small" style="display:inline-block">导入备份<input type="file" accept="application/json,.json" id="importFile" hidden></label></div>
      <p class="muted">备份文件没有加密，里面有日程和记忆，请妥善保管。</p></section>
    <section class="sheet"><h2>同步</h2><p class="muted">填一个只能访问 fortis-data 仓库的 GitHub 令牌，记录会自动同步，电脑上可以查看。令牌加密存在这台手机上。</p>
      <div class="field"><label>令牌</label><input type="password" autocomplete="off" data-binds="syncToken" value="${st.syncToken ? '••••••••' : ''}" placeholder="github_pat_…"></div>
      <div class="field"><label>加密口令</label><button class="btn ghost small" data-act="passOpen">${Base.hasKey ? '已设置' : '设置'}</button></div>
      <p class="muted">记忆和对话加密后才上传，没有口令就只存在手机里。</p>
      <div class="row wrap"><button class="btn ghost small" data-act="syncNow">现在同步</button><button class="btn ghost small" data-act="syncPull">从云端恢复</button><span class="muted">${Sync.blocked ? '自动同步已暂停：云端有另一台设备的记录，点“现在同步”处理' : S.lastSync ? '上次同步 ' + new Date(S.lastSync).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '还没同步过'}</span></div></section>
    ${permSettings()}
    ${diagSettings()}
    <section class="sheet"><h2>版本</h2><p class="muted">Fortis ${APP_VERSION}${N.isNative ? '' : '（浏览器预览）'}</p>
      ${N.isNative ? '<div class="row wrap"><button class="btn ghost small" data-act="updateCheck">检查更新</button><button class="btn ghost small" data-act="resetBundle">退回安装包版本</button></div>' : ''}</section>`;
}

function recordSet(s, key, ex, k, v) {
  const l = logOf(s, true); const E = EX[ex];
  const rec = l.sets[key] || (l.sets[key] = { lvl: E.ladder ? lvlOf(ex) : null, reps: [] });
  if (E.ladder) rec.lvl = lvlOf(ex);
  if (v != null) rec.reps[k] = v; else rec.reps.splice(k, 1);
  rec.reps = rec.reps.filter(x => x != null);
  if (!l.type) l.type = typeOf(s);
  save();
}

/* ---------- 浮层：记次数、计时 ---------- */
let modal = null, toneOn = null;
function openPad(key, ex, k) {
  const s = viewDate(); const lg = logOf(s, true); const rec = lg.sets[key] || { lvl: EX[ex].ladder ? lvlOf(ex) : null, reps: [] };
  const step = EX[ex].ladder ? EX[ex].ladder[lvlOf(ex)] : null; const unit = (step && step.unit) || EX[ex].unit || '个';
  let v = rec.reps[k] != null ? rec.reps[k] : (rec.reps[k - 1] != null ? rec.reps[k - 1] : (unit === '秒' ? 30 : 8));
  modal = { kind: 'pad', key, ex, k, v, unit };
  drawModal();
}
function drawModal() {
  fabDraw();
  let root = $('#modal'); if (toneOn && !(modal && modal.kind === 'tone')) toneClose();
  if (modal && modal.kind === 'tone') toneOn = modal;
  root.classList.toggle('still', !!(modal && root.firstChild)); if (!modal) { root.innerHTML = ''; return; }
  if (modal.kind === 'pad') {
    const quick = modal.unit === '秒' ? [15, 20, 30, 45, 60, 90, 120, 150] : [3, 5, 6, 8, 10, 12, 15, 20];
    root.innerHTML = `<div class="overlay" data-act="closeModal"><div class="panel" data-stop>
      <div class="spread"><b>第 ${modal.k + 1} 组做了</b><button class="btn ghost small" data-act="closeModal">取消</button></div>
      <div class="big-clock">${modal.v}<small style="font-size:22px"> ${modal.unit}</small></div>
      <div class="pad">${[-5, -1, 1, 5].map(d => `<button data-act="padD" data-d="${d}">${d > 0 ? '+' + d : d}</button>`).join('')}
        ${quick.map(q => `<button class="${q === modal.v ? 'sel' : ''}" data-act="padSet" data-v="${q}">${q}</button>`).join('')}</div>
      <div class="row"><button class="btn ghost" data-act="padClear" style="flex:1">清除这组</button><button class="btn go" data-act="padSave" style="flex:2">记下</button></div>
    </div></div>`;
  } else if (modal.kind === 'sw') { root.innerHTML = swHtml();
  } else if (modal.kind === 'discomfort') { root.innerHTML = discomfortHtml();
  } else if (modal.kind === 'export') {
    root.innerHTML = `<div class="overlay" data-act="closeModal"><div class="panel" data-stop>
      <div class="spread"><b>备份数据</b><button class="btn ghost small" data-act="closeModal">关闭</button></div>
      <p class="muted">复制下面这段文字，存到备忘录或发给自己。恢复时把它存成 .json 文件再导入。</p>
      <textarea readonly rows="8" style="width:100%;font-size:12px;border:1px solid var(--line);background:var(--sheet2);border-radius:12px;padding:10px">${esc(modal.txt)}</textarea>
      <button class="btn go block" style="margin-top:10px" data-act="copyExport">复制</button></div></div>`;
  } else if (modal.kind === 'import') {
    const n = Object.keys(modal.data.logs || {}).length;
    root.innerHTML = `<div class="overlay" data-act="closeModal"><div class="panel" data-stop>
      <b>导入备份</b><p>备份里有 ${n} 天的记录。导入会替换这台设备上现在的全部记录。</p>
      <div class="row"><button class="btn ghost" style="flex:1" data-act="closeModal">取消</button><button class="btn go" style="flex:2" data-act="doImport">替换并导入</button></div></div></div>`;
  } else if (remindModals[modal.kind]) { root.innerHTML = remindModals[modal.kind]();
  } else if (modal.kind === 'voice') { root.innerHTML = voiceHtml();
  } else if (baseModals[modal.kind]) { root.innerHTML = baseModals[modal.kind]();
  } else if (modal.kind === 'agenda') { root.innerHTML = agendaCardHtml();
  } else if (modal.kind === 'base') { root.innerHTML = baseCardHtml();
  } else if (modal.kind === 'food') { root.innerHTML = foodCardHtml();
  } else if (modal.kind === 'water') { root.innerHTML = waterMenuHtml();
  } else if (modal.kind === 'timer') {
    const left = Math.max(0, Math.ceil((modal.end - Date.now()) / 1000));
    root.innerHTML = `<div class="overlay" data-act="closeModal"><div class="panel" data-stop>
      <div class="spread"><b>组间休息</b><button class="btn ghost small" data-act="closeModal">关闭</button></div>
      <div class="big-clock" id="clock">${Math.floor(left / 60)}:${pad2(left % 60)}</div>
      <div class="row"><button class="btn ghost" style="flex:1" data-act="tAdd" data-d="-15">−15 秒</button><button class="btn ghost" style="flex:1" data-act="tAdd" data-d="15">+15 秒</button></div>
      <p class="muted" style="text-align:center">到点会震动提示，不用等它走完也可以直接开始下一组。</p></div></div>`;
  }
}
let timerTick = null;
function startTimer(sec) {
  modal = { kind: 'timer', end: Date.now() + sec * 1000, fired: false }; drawModal();
  clearInterval(timerTick);
  timerTick = setInterval(() => {
    if (!modal || modal.kind !== 'timer') { clearInterval(timerTick); return; }
    const left = Math.max(0, Math.ceil((modal.end - Date.now()) / 1000));
    const c = $('#clock'); if (c) c.textContent = `${Math.floor(left / 60)}:${pad2(left % 60)}`;
    if (left === 0 && !modal.fired) { modal.fired = true; beep(); toast('休息结束，开始下一组'); }
  }, 250);
}
function beep() {
  try { navigator.vibrate && navigator.vibrate([300, 120, 300]); } catch (e) {}
  try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(); const g = a.createGain();
    o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = .15; o.start(); setTimeout(() => { o.stop(); a.close(); }, 450); } catch (e) {}
  N.buzz(500);
}
let toastT = null;
function toast(msg) {
  let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => { t.style.display = 'none'; }, 2600);
}

/* ---------- 事件 ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (el.classList.contains('overlay') && e.target !== el) return;
  const a = el.dataset.act; const s = viewDate();
  switch (a) {
    case 'tab': V.tab = el.dataset.tab; if (V.tab !== 'today') window.scrollTo(0, 0); render(); break;
    case 'settings': V.tab = 'plan'; V.planSub = 'set'; render(); window.scrollTo(0, 0); break;
    case 'goTrain': V.tab = 'train'; render(); window.scrollTo(0, 0); break;
    case 'day': { const d = addDays(s, +el.dataset.d); V.date = d === today() ? null : d; render(); break; }
    case 'setType': { const l = logOf(s, true); if (el.dataset.type) l.type = el.dataset.type; else delete l.type; save(); render(); break; }
    case 'toggle': { const l = logOf(s, true); l[el.dataset.key] = !l[el.dataset.key]; save(); render(); break; }
    case 'set': openPad(el.dataset.key, el.dataset.ex, +el.dataset.k); break;
    case 'padD': modal.v = Math.max(0, modal.v + +el.dataset.d); drawModal(); break;
    case 'padSet': modal.v = +el.dataset.v; drawModal(); break;
    case 'padSave': case 'padClear': recordSet(s, modal.key, modal.ex, modal.k, a === 'padSave' ? modal.v : null); modal = null; drawModal(); render(); break;
    case 'neckDone': { const l = logOf(s, true); const rec = l.sets[el.dataset.key] || (l.sets[el.dataset.key] = { lvl: lvlOf('neck'), reps: [] });
      rec.reps = rec.reps.length ? [] : [1]; rec.lvl = lvlOf('neck'); save(); render(); break; }
    case 'closeModal': modal = null; drawModal(); break;
    case 'timer': startTimer(+el.dataset.sec); break;
    case 'tAdd': modal.end += +el.dataset.d * 1000; modal.fired = false; break;
    case 'lvl': { const E = EX[el.dataset.ex]; const n = lvlOf(el.dataset.ex) + +el.dataset.d; if (n >= 0 && n < E.ladder.length) { S.levels[el.dataset.ex] = n; S.levelHistory.push({ ex: el.dataset.ex, lvl: n, date: today(), up: +el.dataset.d > 0 }); save(); render(); toast(`${E.name}：${E.ladder[n].n}`); } break; }
    case 'lvlUp': { const ex = el.dataset.ex; S.levels[ex] = ex === 'neck' ? lvlOf('neck') + 1 : nextLevel(ex); S.levelHistory.push({ ex, lvl: S.levels[ex], date: today(), up: true }); save(); render(); toast(`升级了：${EX[ex].ladder[S.levels[ex]].n}`); break; }
    case 'finish': { const l = logOf(s, true); l.type = typeOf(s); l.done = true; save(); render(); toast('练完了，记得吃晚饭、补蛋白质'); break; }
    case 'undoDone': { const l = logOf(s, true); l.done = false; save(); render(); break; }
    case 'prot': { const l = logOf(s, true); l.protein = (l.protein || 0) + +el.dataset.g; save(); render(); break; }
    case 'protAdd': { const v = +($('#protIn').value || 0); if (v > 0) { const l = logOf(s, true); l.protein = (l.protein || 0) + v; save(); render(); } break; }
    case 'protReset': { const l = logOf(s, true); l.protein = 0; save(); render(); break; }
    case 'recSub': V.recSub = el.dataset.k; render(); break;
    case 'planSub': V.planSub = el.dataset.k; render(); break;
    case 'score': { const mon = mondayOf(today()); const w = S.weekly[mon] || (S.weekly[mon] = {}); w[el.dataset.k] = +el.dataset.v; save(); render(); break; }
    case 'preview': S.previewBand = el.dataset.b || null; save(); render(); break;
    case 'export': exportData(); break;
    case 'copyExport': N.copy(modal.txt).then(() => toast('已复制'), () => toast('复制失败，请长按文字手动复制')); break;
    case 'doImport': { const mem = modal.data.memory; delete modal.data.memory; delete modal.data.lastSync; const t = S.settings.syncToken; S = migrate(modal.data); S.settings.syncToken = t; save(); if (mem && DB.ok) Mem.merge(mem).catch(err => toast('记忆没有导入：' + err.message)); modal = null; drawModal(); render(); scheduleAgenda(); toast('已导入'); break; }
  }
});
document.addEventListener('change', e => {
  const el = e.target; const s = viewDate();
  if (el.dataset.bind) { const l = logOf(s, true); l[el.dataset.bind] = el.value === '' ? null : +el.value; save(); }
  else if (el.dataset.bindw) { const mon = mondayOf(today()); const w = S.weekly[mon] || (S.weekly[mon] = {}); w[el.dataset.bindw] = el.dataset.bindw === 'note' ? el.value : (el.value === '' ? null : +el.value); save(); }
  else if (el.dataset.bindt) { const d = +el.dataset.day; const t = S.tests[d] || (S.tests[d] = {}); t[el.dataset.bindt] = el.dataset.bindt === 'neckTurn' ? el.value : (el.value === '' ? null : +el.value); save(); }
  else if (el.dataset.binds) {
    if (el.dataset.binds === 'syncToken') { if (/^•+$/.test(el.value)) return; const t = el.value.trim(); S.settings.syncToken = t; Secret.set('syncToken', t).then(ok => { save(); toast(!t ? '令牌已清除' : ok || !N.isNative ? '令牌已保存' : '令牌没能存进手机，重启后要再填一次'); render(); }); return; }
    if (el.value) { S.settings[el.dataset.binds] = el.value; save(); if (el.type !== 'hidden') { render(); toast('已保存'); } scheduleAgenda(); } }
  else if (el.id === 'importFile' && el.files[0]) importData(el.files[0]);
});
async function exportData() {
  const o = Object.assign({}, S, { settings: Object.assign({}, S.settings, { syncToken: '' }) }); if (DB.ok) o.memory = await Mem.dump();
  const txt = JSON.stringify(o); const name = `fortis-backup-${today()}.json`;
  if (N.isNative) { N.exportFile(name, txt).catch(() => { modal = { kind: 'export', txt }; drawModal(); }); return; }
  modal = { kind: 'export', txt }; drawModal();
}
function importData(file) {
  const r = new FileReader();
  r.onload = () => { try { const d = JSON.parse(r.result); if (!d || !d.logs) throw 0; modal = { kind: 'import', data: d }; drawModal(); }
    catch (e) { toast('这个文件不是 Fortis 的备份'); } };
  r.readAsText(file);
}

/* ---------- 启动 ---------- */
let widgetT = null;
function scheduleWidget() { if (!N.isNative) return; clearTimeout(widgetT); widgetT = setTimeout(() => { try { N.widget(widgetInfo()); } catch (e) {} }, 800); }
function swTick() {
  if (!modal || modal.kind !== 'sw' || !modal.running) return;
  const sec = Math.floor((Date.now() - modal.t0) / 1000); const c = $('#swClock'); if (c) c.firstChild.textContent = sec;
  const it = { ex: modal.ex, reps: '' }; const tgt = targetSeconds(it); if (tgt && sec === tgt && !modal.hit) { modal.hit = true; beep(); }
}
async function boot() {
  await Store.init();
  $('#nav').innerHTML = `<div class="nav-in">${[['today', '今天', I.sun], ['agenda', '日程', I.cal], ['train', '训练', I.dumb], ['rec', '记录', I.chart], ['plan', '计划', I.map]]
    .map(([k, n, ic]) => `<button data-act="tab" data-tab="${k}">${ic}<span>${n}</span></button>`).join('')}</div>`;
  agendaInit(); if (S.study && S.study.running) V.mode = 'study';
  render(); voiceInit().then(fabDraw);
  setInterval(() => { studyTick(); guideTick(); followTick(); swTick(); }, 250);
  setInterval(() => { if (!modal && !V.mode && V.tab === 'today' && !typing() && !pressOpen() && !Rec.on) render(); else applyTheme(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !modal && !V.mode) render(); });
  if (N.isNative) {
    const r = await N.bootOk(); if (r && r.rolledBack) toast('上次的更新没能正常启动，已退回之前的版本');
    scheduleWidget(); setTimeout(scheduleAgenda, 1500); N.cleanShare();
    setTimeout(() => N.checkUpdate(APP_VERSION, (v, needShell) => toast(needShell ? `有新版本 ${v}，需要先装新的安装包` : `新版本 ${v} 已下载，下次打开生效`)), 4000);
    N.onResume(() => { if (!modal) render(); scheduleWidget(); if (remindStale()) scheduleAgenda(); });
    N.onPause(async () => { await Store.flush(); await DB.dailyBackup(); if (S.settings.syncToken && !Sync.blocked) Sync.now(S).then(syncDone); });
    if (Store.mode !== 'db') toast('数据库没有打开，记录会先临时保存。详情见 设置 → 诊断'); else if (DB.info.recovered) toast(DB.info.recovered === '空库' ? '数据库损坏且没有备份，已重建' : `数据库损坏，已从备份 ${DB.info.recovered} 恢复`);
    Mem.daily().then(() => DB.dailyBackup()).catch(() => {});
    N.onBack(() => { if (Rec.on) recEnd('cancel'); else if (pressOpen()) pressOpen().remove(); else if (modal) { modal = null; drawModal(); } else if (V.mode) { document.querySelector('[data-act=modeClose]')?.click(); } else if (V.tab !== 'today' || V.date) { V.tab = 'today'; V.date = null; V.agDate = null; render(); } else if (Date.now() - (window.__lastBack || 0) < 2000) N.exitApp(); else { window.__lastBack = Date.now(); toast('再滑一次退出'); } });
  }
}
window.Fortis = { get state() { return S; }, set state(v) { S = migrate(v); save(); render(); }, render, suggest, timeline, typeOf, upgradeReady, version: APP_VERSION };
