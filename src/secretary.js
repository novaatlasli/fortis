// 私人秘书：日程、自然语言解析、饮食打卡、喝水、离线语音、左右滑切换
/* ---------- 日程数据 ---------- */
const REPEAT_NAME = { once: '一次', daily: '每天', weekdays: '工作日', weekly: '每周' };
const REMIND_OPTS = [[-1, '不提醒'], [0, '准时'], [5, '提前 5 分钟'], [10, '提前 10 分钟'], [15, '提前 15 分钟'], [30, '提前 30 分钟'], [60, '提前 1 小时']];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function agendaInit() {
  S.agenda = S.agenda || []; S.baseEdit = S.baseEdit || {};
}
function occurs(ev, s) {
  if ((ev.skip || []).includes(s)) return false;
  if (ev.repeat === 'once' || !ev.repeat) return ev.date === s;
  if (s < ev.date) return false;
  const wd = parse(s).getDay();
  if (ev.repeat === 'daily') return true;
  if (ev.repeat === 'weekdays') return wd >= 1 && wd <= 5;
  if (ev.repeat === 'weekly') return (ev.days || []).includes(wd);
  return false;
}
/* 把基础时间线、改动和自己加的事项合成一天的日程 */
function dayTimeline(s) {
  agendaInit();
  const tl = timeline(s); const day = (S.logs[s] && S.logs[s].baseEdit) || {};
  const toT = (hm, ref) => { let t = mins(hm); if (ref >= 1440 && t < tl.W) t += 1440; return t; };
  const items = [];
  tl.items.forEach(it => {
    const e = Object.assign({}, S.baseEdit[it.id] || {}, day[it.id] || {});
    if (e.hidden) return;
    items.push(Object.assign({}, it, { base: true, t: e.t ? toT(e.t, it.t) : it.t, tt: e.tt || it.tt, td: e.td != null && e.td !== '' ? e.td : it.td,
      edited: !!(S.baseEdit[it.id] || day[it.id]), remind: e.remind != null ? e.remind : -1 }));
  });
  S.agenda.filter(ev => occurs(ev, s)).forEach(ev => {
    let t = ev.time ? mins(ev.time) : tl.W + 1; if (ev.time && t < tl.W - 60 && tl.Sl > 1440) t += 1440;
    items.push({ ev: ev.id, t, allDay: !ev.time, tt: ev.title || '（没写事项）', td: [ev.end ? `到 ${ev.end}` : '', ev.note || ''].filter(Boolean).join('，'),
      remind: ev.remind, repeat: ev.repeat });
  });
  items.sort((a, b) => a.t - b.t || (a.ev ? 1 : 0) - (b.ev ? 1 : 0));
  return { items, W: tl.W, Sl: tl.Sl };
}

/* ---------- 自然语言 → 日程 ---------- */
const CN_D = '零〇一二两三四五六七八九十';
const NUM = `(?:\\d{1,2}|[${CN_D}]{1,3})`;
const WD_MAP = { 日: 0, 天: 0, 七: 0, 7: 0, 一: 1, 1: 1, 二: 2, 2: 2, 三: 3, 3: 3, 四: 4, 4: 4, 五: 5, 5: 5, 六: 6, 6: 6 };
function cn2n(x) {
  if (x == null) return null; x = String(x).replace(/^[零〇]/, ''); if (x === '') return 0;
  if (/^\d+$/.test(x)) return +x; return cnNum(x);
}
/* ref：“今天、明天”从哪天算；def：没说日期时放在哪天（日程页正在看的那天） */
function parseAgenda(text, ref, def) {
  ref = ref || today();
  const ctx = { date: null, pm: false, def: def || ref };
  const parts = text.replace(/\s+/g, ' ').split(/[，,。；;！!？?\n]|然后|接着|之后再/).map(x => x.trim()).filter(Boolean);
  const out = [];
  parts.forEach(c => { const r = parseClause(c, ctx, ref); if (!r) return; if (r.onlyRemind != null) { if (out.length) out[out.length - 1].remind = r.onlyRemind; return; } out.push(r); });
  return out;
}
function parseClause(c, ctx, ref) {
  ctx.text = c; let rest = c; const cut = re => { const m = rest.match(re); if (m) rest = rest.replace(m[0], ' '); return m; };
  const r = { title: '', date: null, time: '', end: '', repeat: 'once', days: [], remind: 10, note: '', approx: false };
  // 重复
  let m;
  if ((m = cut(/每个?工作日|工作日(每天)?|周一到周五每天|每周一到周五/))) r.repeat = 'weekdays';
  else if ((m = cut(/每(天|日)|天天/))) r.repeat = 'daily';
  else if ((m = cut(/每(个)?(周|星期|礼拜)([一二三四五六日天1-7、和及与,]+)/))) { r.repeat = 'weekly'; r.days = [...new Set([...m[3]].map(ch => WD_MAP[ch]).filter(x => x != null))]; }
  // 提醒
  if ((m = cut(/(不用|不要|别)提醒(我)?/))) r.remind = -1;
  else if ((m = cut(new RegExp(`提前(${NUM}|半)(个)?(分钟|分|小时)(提醒(我)?)?`)))) { const n = m[1] === '半' ? 0.5 : cn2n(m[1]); r.remind = Math.round(m[3] === '小时' ? n * 60 : n); }
  else if ((m = cut(/(到时候|到点)?提醒(我|一下)?/))) r.remind = 0;
  // 相对时间：半小时后、20 分钟后
  if ((m = cut(new RegExp(`(${NUM}|半)(个)?(小时|分钟)(后|以后|之后)`)))) {
    const n = m[1] === '半' ? 0.5 : cn2n(m[1]); const d = new Date(Date.now() + (m[3] === '小时' ? n * 60 : n) * 60000);
    r.date = ymd(d); r.time = fmt(d.getHours() * 60 + d.getMinutes()); if (r.remind === 10) r.remind = 0;
  }
  // 日期
  const base = parse(ref); const wdNow = base.getDay();
  if ((m = cut(/大后天/))) r.date = addDays(ref, 3);
  else if ((m = cut(/后天/))) r.date = addDays(ref, 2);
  else if ((m = cut(/明天|明早|明晚|明儿/))) { r.date = addDays(ref, 1); if (/晚/.test(m[0])) ctx.forcePm = true; }
  else if ((m = cut(/今天|今早|今晚|今儿/))) { r.date = ref; if (/晚/.test(m[0])) ctx.forcePm = true; }
  else if ((m = cut(/(下下|下个?|这个?|本)?(周|星期|礼拜)([一二三四五六日天1-7])/))) {
    const want = WD_MAP[m[3]]; const mon = mondayOf(ref); const off = (want + 6) % 7;
    let d = addDays(mon, off); if (m[1] && m[1].startsWith('下下')) d = addDays(d, 14); else if (m[1] && m[1].startsWith('下')) d = addDays(d, 7); else if (!m[1] && d < ref) d = addDays(d, 7);
    r.date = d;
  } else if ((m = cut(new RegExp(`(${NUM})月(${NUM})(日|号)?`)))) {
    const mo = cn2n(m[1]), dd = cn2n(m[2]); let y = base.getFullYear(); let d = ymd(new Date(y, mo - 1, dd)); if (diffDays(d, ref) > 1) d = ymd(new Date(y + 1, mo - 1, dd)); r.date = d;
  } else if ((m = cut(new RegExp(`(${NUM})(号|日)`)))) {
    const dd = cn2n(m[1]); let d = ymd(new Date(base.getFullYear(), base.getMonth(), dd)); if (d < ref) d = ymd(new Date(base.getFullYear(), base.getMonth() + 1, dd)); r.date = d;
  }
  // 时段
  let period = null;
  if ((m = cut(/凌晨|半夜|夜里|早上|早晨|清早|上午|中午|下午|傍晚|晚上|晚间|今晚|夜晚/))) period = m[0];
  if (!period && ctx.forcePm) period = '晚上';
  ctx.forcePm = false;
  // 时刻
  const TIME = `(${NUM})\\s*(?:[:：](\\d{2})|点(?:钟)?\\s*(半|一刻|三刻|多|(?:${NUM})分?)?)`;
  if (!r.time && (m = cut(new RegExp(`${TIME}\\s*(?:到|至|-|~|—|－)\\s*(?:(凌晨|早上|上午|中午|下午|傍晚|晚上))?\\s*${TIME}`)))) {
    r.time = hm(m[1], m[2], m[3], period, ctx, r); r.end = hm(m[5], m[6], m[7], m[4] || period, ctx, r, mins(r.time));
  } else if (!r.time && (m = cut(new RegExp(TIME)))) r.time = hm(m[1], m[2], m[3], period, ctx, r);
  if (!r.time && period && !/凌晨|半夜|夜里/.test(period)) { /* 只说了“下午”：不猜具体时间，留给你填 */ r.note = `${period}`; }
  // 事项
  let t = rest.replace(/\s+/g, '').replace(/^[的在,，、]+/, '');
  for (let k = 0; k < 4; k++) t = t.replace(/^(我们|我|要|得|需要|有个|有一个|有场|有|再|就|还|准备|打算|开始|记得|帮我|给我|加个|加一个|安排)/, '');
  t = t.replace(/(了|吧|啊|呢|哦|一下)+$/, '').replace(/^(的|个)/, '');
  const FIX = { 会: '开会', 课: '上课', 饭: '吃饭', 球: '打球', 干什么: '', 做什么: '', 干嘛: '', 什么: '' };
  if (FIX[t] != null) t = FIX[t];
  r.title = t;
  if (!r.title && !r.time && !r.date) return r.remind !== 10 ? { onlyRemind: r.remind } : null;
  if (r.date) ctx.date = r.date; else r.date = ctx.date || ctx.def;
  if (r.repeat !== 'once' && !r.date) r.date = ref;
  if (r.approx) r.note = (r.note ? r.note + '，' : '') + '说的是“' + c.match(new RegExp(`${NUM}点多`))?.[0] + '”，先按一刻记';
  return r;
}
function hm(hs, mm, tail, period, ctx, r, after) {
  let h = cn2n(hs); let mi = 0;
  if (mm) mi = +mm; else if (tail === '半') mi = 30; else if (tail === '一刻') mi = 15; else if (tail === '三刻') mi = 45; else if (tail === '多') { mi = 15; r.approx = true; }
  else if (tail) mi = cn2n(tail.replace('分', '')) || 0;
  const P = period || '';
  if (/下午|傍晚|晚上|晚间|今晚|夜晚/.test(P)) { if (h < 12) h += 12; ctx.pm = true; }
  else if (/中午/.test(P)) { if (h <= 3) h += 12; }
  else if (/凌晨|半夜|夜里|早上|早晨|清早|上午/.test(P)) { if (h === 12) h = 0; ctx.pm = false; }
  else {
    const prev = after != null ? after : ctx.last;
    if (h <= 12 && prev != null && h * 60 + mi < prev && (h + 12) * 60 + mi > prev && h < 12) h += 12; // 承接前一个时间，比如“下午3点开会，5点吃饭”
    else if (h >= 1 && h <= 6 && !/起床|早饭|早餐|跑步|晨/.test(ctx.text || '')) h += 12; // 没说上午下午时，1–6 点多半是下午
  }
  if (h >= 24) h -= 24;
  const t = h * 60 + mi; ctx.last = t;
  return fmt(t);
}

/* ---------- 日程页 ---------- */
V.agDate = null;
function agDate() { return V.agDate || today(); }
function pageAgenda() {
  agendaInit();
  const s = agDate(); const tl = dayTimeline(s); const isToday = s === today(); const pos = isToday ? nowOnTimeline(tl) : { cur: -1 };
  const strip = [...Array(7)].map((_, k) => { const d = addDays(today(), k); const lab = k === 0 ? '今天' : k === 1 ? '明天' : WEEK[parse(d).getDay()];
    return `<button class="chip ${d === s ? 'on' : ''}" data-act="agDay" data-d="${d}">${lab}<small style="opacity:.7"> ${shortDate(d)}</small></button>`; }).join('');
  const reps = S.agenda.filter(e => e.repeat && e.repeat !== 'once');
  return `<div class="page-title">日程</div>
    <section class="sheet"><h2>说一句，或写一句</h2>
      <div class="say"><input id="agIn" type="text" enterkeyhint="done" placeholder="明天10点多有个会，12点和同学吃饭">${micBtn('agIn', 'agParse')}<button class="btn go small" data-act="agParse">识别</button></div>
      <p class="muted" style="margin-top:6px">能听懂今天、明天、周三、12月20号、下午3点、10点半、到11点、每天、每周一三五、提前10分钟提醒。识别完会先给你看，可以改了再加。</p></section>
    <div class="tabs-sub day-strip">${strip}</div>
    <section class="sheet"><div class="spread"><h2 style="margin:0">${cnDate(s)}</h2><button class="btn ghost small" data-act="agAdd">＋ 添加</button></div>
      <ul class="tl ag">${tl.items.map((it, k) => {
        const cls = k < pos.cur ? 'past' : k === pos.cur ? 'cur' : '';
        return `<li class="${cls} ${it.ev ? 'mine' : ''}" data-act="${it.ev ? 'agEdit' : 'baseEdit'}" data-id="${it.ev || it.id}"><span class="t">${it.allDay ? '全天' : fmt(it.t)}</span><span class="dot"></span>
          <div><div class="tt">${esc(it.tt)}${it.remind >= 0 ? ' <span class="tag">提醒</span>' : ''}${it.repeat && it.repeat !== 'once' ? ` <span class="tag">${REPEAT_NAME[it.repeat]}</span>` : ''}${it.base && it.edited ? ' <span class="tag">改过</span>' : ''}</div>
          ${it.td ? `<div class="td">${esc(it.td)}</div>` : ''}</div></li>`; }).join('')}</ul>
      <p class="muted" style="margin-top:8px">点任意一项可以改时间、内容、提醒，或者藏起来。带颜色的是你自己加的。</p></section>
    ${reps.length ? `<section class="sheet"><h2>重复的安排</h2>${reps.map(e => `<div class="check" data-act="agEdit" data-id="${e.id}"><span class="lab">${esc(e.title)}<small>${repeatText(e)} ${e.time || '全天'}${e.remind >= 0 ? '，提醒' : ''}</small></span><span class="muted">›</span></div>`).join('')}</section>` : ''}
    ${hiddenBase()}`;
}
function repeatText(e) { return e.repeat === 'weekly' ? '每周' + (e.days || []).slice().sort((a, b) => (a + 6) % 7 - (b + 6) % 7).map(d => '日一二三四五六'[d]).join('、') : REPEAT_NAME[e.repeat] || ''; }
function hiddenBase() {
  const h = Object.keys(S.baseEdit || {}).filter(k => S.baseEdit[k].hidden); if (!h.length) return '';
  const names = { wake: '起床', morning: '早晨激活', breakfast: '早餐', lunch: '午餐', nap: '午睡', presnack: '训练前加餐', train: '训练', dinner: '晚餐', nsnack: '睡前加餐', evening: '睡前拉伸', bed: '上床' };
  return `<section class="sheet"><h2>藏起来的计划项</h2><div class="row wrap">${h.map(k => `<button class="chip" data-act="baseShow" data-id="${k}">${names[k] || k} 恢复</button>`).join('')}</div></section>`;
}

/* 确认卡 / 编辑卡 */
function openAgendaCard(rows, mode, id) { modal = { kind: 'agenda', rows, mode: mode || 'new', id }; drawModal(); }
function agendaCardHtml() {
  const M = modal; const rows = M.rows;
  const rowHtml = (r, k) => `<div class="ag-row">
    <div class="field"><label>事项</label><input type="text" data-r="${k}" data-f="title" value="${esc(r.title)}" placeholder="要做什么" class="${r.title ? '' : 'need'}"></div>
    <div class="ag-grid">
      <label>日期<input type="date" data-r="${k}" data-f="date" value="${r.date}"></label>
      <label>开始<input type="time" data-r="${k}" data-f="time" value="${r.time}"></label>
      <label>结束<input type="time" data-r="${k}" data-f="end" value="${r.end}"></label>
      <label>重复<select data-r="${k}" data-f="repeat">${Object.keys(REPEAT_NAME).map(x => `<option value="${x}" ${r.repeat === x ? 'selected' : ''}>${REPEAT_NAME[x]}</option>`).join('')}</select></label>
      <label>提醒<select data-r="${k}" data-f="remind">${REMIND_OPTS.map(([v, n]) => `<option value="${v}" ${+r.remind === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    </div>
    ${r.repeat === 'weekly' ? `<div class="row wrap" style="margin-top:6px">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button class="chip ${(r.days || []).includes(d) ? 'on' : ''}" data-act="agDayT" data-r="${k}" data-d="${d}">周${'日一二三四五六'[d]}</button>`).join('')}</div>` : ''}
    <div class="field"><label>备注</label><input type="text" data-r="${k}" data-f="note" value="${esc(r.note || '')}" placeholder="地点、带什么"></div>
    ${!r.time ? '<p class="muted">没有时间就是全天事项，排在一天最前面。</p>' : ''}
    ${M.mode === 'new' && rows.length > 1 ? `<button class="btn ghost small" data-act="agRowDel" data-r="${k}">这条不要</button>` : ''}
  </div>`;
  const ev = M.mode === 'edit' ? S.agenda.find(e => e.id === M.id) : null;
  return `<div class="overlay" data-act="closeModal"><div class="panel tall" data-stop>
    <div class="spread"><b>${M.mode === 'edit' ? '改这一项' : M.src ? '识别出 ' + rows.length + ' 项，确认一下' : '添加事项'}</b><button class="btn ghost small" data-act="closeModal">取消</button></div>
    ${M.src ? `<p class="muted">你说的：${esc(M.src)}</p>` : ''}
    ${rows.map(rowHtml).join('')}
    ${M.mode === 'new' ? '<button class="btn ghost small" data-act="agRowAdd">＋ 再加一条</button>' : ''}
    ${ev ? `<div class="row wrap" style="margin-top:10px">${ev.repeat !== 'once' ? `<button class="btn ghost small" data-act="agSkip">只删 ${shortDate(agDate())} 这一次</button>` : ''}<button class="btn ghost small warnbtn" data-act="agDel">删除${ev.repeat !== 'once' ? '全部' : ''}</button></div>` : ''}
    <button class="btn go block" style="margin-top:12px" data-act="agSave">${M.mode === 'edit' ? '保存' : '加到日程'}</button>
  </div></div>`;
}
function baseCardHtml() {
  const M = modal; const r = M.row;
  return `<div class="overlay" data-act="closeModal"><div class="panel tall" data-stop>
    <div class="spread"><b>改计划里的“${esc(M.orig.tt)}”</b><button class="btn ghost small" data-act="closeModal">取消</button></div>
    <div class="field"><label>名称</label><input type="text" data-bf="tt" value="${esc(r.tt)}"></div>
    <div class="ag-grid"><label>时间<input type="time" data-bf="t" value="${r.t}"></label>
      <label>提醒<select data-bf="remind">${REMIND_OPTS.map(([v, n]) => `<option value="${v}" ${+r.remind === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <div class="field"><label>内容</label></div><textarea data-bf="td" rows="3" class="ta">${esc(r.td)}</textarea>
    <div class="seg2" style="margin-top:10px"><button class="chip ${r.scope === 'day' ? 'on' : ''}" data-act="bScope" data-v="day">只改 ${shortDate(agDate())}</button><button class="chip ${r.scope === 'always' ? 'on' : ''}" data-act="bScope" data-v="always">以后都这样</button></div>
    <p class="muted">${['train'].includes(M.id) ? '训练时间改“以后都这样”，等于改了设置里的训练时间。' : '“以后都这样”的时间固定下来，不再跟着起床、训练时间自动推算。'}</p>
    <div class="row wrap" style="margin-top:6px"><button class="btn ghost small" data-act="bHide">藏起来</button>${M.edited ? '<button class="btn ghost small" data-act="bReset">恢复默认</button>' : ''}</div>
    <button class="btn go block" style="margin-top:12px" data-act="bSave">保存</button>
  </div></div>`;
}
function openBaseEdit(id) {
  const s = agDate(); const it = dayTimeline(s).items.find(x => x.id === id); const orig = timeline(s).items.find(x => x.id === id); if (!it || !orig) return;
  modal = { kind: 'base', id, orig, edited: it.edited, row: { tt: it.tt, td: it.td, t: fmt(it.t), remind: it.remind, scope: 'day' } }; drawModal();
}

/* ---------- 提醒 ---------- */
async function scheduleAgenda() {
  agendaInit(); const ln = N.P('LocalNotifications'); if (!ln) return;
  const old = S.agendaNids || [];
  if (old.length) await ln.cancel({ notifications: old.map(id => ({ id })) }).catch(() => {});
  const list = []; let id = 2000; const now = Date.now(); const t0 = today();
  S.agenda.forEach(ev => {
    if (ev.remind == null || ev.remind < 0) return;
    const at = (ev.time ? mins(ev.time) : 8 * 60) - ev.remind; const H = ((Math.floor(at / 60) % 24) + 24) % 24, Mi = ((at % 60) + 60) % 60;
    const body = (ev.time ? ev.time + ' ' : '') + (ev.note || (ev.remind ? `${ev.remind} 分钟后开始` : '现在开始'));
    if (ev.repeat === 'once' || !ev.repeat) {
      const d = parse(ev.date); d.setHours(0, 0, 0, 0); const when = d.getTime() + at * 60000; if (when > now) list.push({ id: id++, title: ev.title, body, schedule: { at: new Date(when), allowWhileIdle: true } });
    } else if (ev.repeat === 'daily') list.push({ id: id++, title: ev.title, body, schedule: { on: { hour: H, minute: Mi }, allowWhileIdle: true } });
    else { const days = ev.repeat === 'weekdays' ? [1, 2, 3, 4, 5] : ev.days || [];
      days.forEach(wd => list.push({ id: id++, title: ev.title, body, schedule: { on: { weekday: wd + 1, hour: H, minute: Mi }, allowWhileIdle: true } })); }
  });
  // 计划里设了提醒的项：按今天推算的时间每天提醒，每次打开应用会按新的时间重排
  dayTimeline(t0).items.filter(x => x.base && x.remind >= 0).forEach(x => { const at = x.t - x.remind;
    list.push({ id: id++, title: x.tt, body: x.td || '', schedule: { on: { hour: Math.floor(((at % 1440) + 1440) % 1440 / 60), minute: ((at % 60) + 60) % 60 }, allowWhileIdle: true } }); });
  const ok = list.length ? await N.permission() : true; if (!ok) return;
  if (list.length) await ln.schedule({ notifications: list.slice(0, 300).map(n => Object.assign(n, { smallIcon: 'ic_stat_fortis' })) }).catch(() => {});
  S.agendaNids = list.map(n => n.id); Store.put(S);
}

/* ---------- 饮食打卡 ---------- */
const QUICK_FOOD = [['鸡蛋', '鸡蛋1个'], ['牛奶', '牛奶250ml'], ['鸡胸 100 g', '鸡胸100克'], ['瘦肉 100 g', '瘦肉100克'], ['米饭一碗', '米饭1碗'], ['酸奶', '酸奶1杯'], ['香蕉', '香蕉1根'], ['蛋白粉', '蛋白粉1勺']];
const protOf = l => Math.round(((l && l.protein) || 0) + ((l && l.food) || []).reduce((a, f) => a + (+f.p || 0), 0));
const kcalOf = l => Math.round(((l && l.food) || []).reduce((a, f) => a + (+f.kcal || 0), 0));
function kcalGoal(s) { return dayIdx(s) >= 124 ? 2300 : 2600; }
function foodCard(s) {
  const lg = S.logs[s] || {}; const p = protOf(lg), k = kcalOf(lg), w = lg.water || 0, wg = waterGoal(s);
  const food = lg.food || []; const meals = ['b', 'l', 'd', 's'].filter(m => food.some(f => f.meal === m));
  return `<section class="sheet"><div class="spread"><h2 style="margin:0">饮食打卡</h2><button class="linkbtn" data-act="foodRef">菜单和参考表 ›</button></div>
    <div class="trio">
      <div><b>${k}</b><small>千卡 / 约 ${kcalGoal(s)}</small><div class="meter"><i style="width:${Math.min(100, k / kcalGoal(s) * 100)}%"></i></div></div>
      <div><b>${p}</b><small>克蛋白 / 120–140</small><div class="meter"><i style="width:${Math.min(100, p / 130 * 100)}%"></i></div></div>
      <div><b>${(w / 1000).toFixed(w % 100 ? 2 : 1)}</b><small>升水 / ${(wg / 1000).toFixed(1)}</small><div class="meter"><i style="width:${Math.min(100, w / wg * 100)}%"></i></div></div>
    </div>
    <div class="row" style="margin-top:10px"><button class="btn water" data-act="waterAdd" data-ml="250" data-hold="water">喝水 +250 ml<small>长按选量</small></button><button class="btn ghost small" data-act="waterMenu">…</button></div>
    <div class="say" style="margin-top:12px"><input id="foodIn" type="text" enterkeyhint="done" placeholder="吃了什么：油炸大牛排，一碗米饭">${micBtn('foodIn', 'foodParse')}<button class="btn go small" data-act="foodParse">估算</button></div>
    <div class="quick">${QUICK_FOOD.map(([n], j) => `<button class="chip" data-act="foodQuick" data-j="${j}">${n}</button>`).join('')}</div>
    ${meals.length ? meals.map(m => `<div class="meal-log"><span class="k">${MEAL_NAME[m]}</span><div>${food.filter(f => f.meal === m).map(f => `<div class="fi" data-act="foodEdit" data-id="${f.id}"><span>${esc(f.name)}${f.g ? `<small> ${f.g} g</small>` : ''}</span><span class="muted">${f.kcal} 千卡 · ${f.p} g</span></div>`).join('')}</div></div>`).join('')
      : '<p class="muted" style="margin-top:8px">说或写吃了什么，会按食材、做法、份量估算热量和蛋白质，估完可以改。</p>'}
    ${lg.protein ? `<p class="muted">另有手动加的蛋白质 ${lg.protein} g。<button class="linkbtn" data-act="protReset">清掉</button></p>` : ''}
  </section>`;
}
function openFoodCard(text) {
  const r = estimateMeal(text); if (!r.items.length) { toast('没听出吃了什么'); return; }
  modal = { kind: 'food', meal: r.meal, src: text, rows: r.items.map(foodRow) }; drawModal();
}
function foodRow(it) { return { name: it.name, g: it.g, kcal: it.kcal, p: it.p, kpg: it.g ? it.kcal / it.g : null, ppg: it.g ? it.p / it.g : null, unknown: !!it.unknown }; }
function foodCardHtml() {
  const M = modal; const tot = M.rows.reduce((a, r) => [a[0] + (+r.kcal || 0), a[1] + (+r.p || 0)], [0, 0]);
  return `<div class="overlay" data-act="closeModal"><div class="panel tall" data-stop>
    <div class="spread"><b>${M.edit ? '改这一项' : '估算结果，确认一下'}</b><button class="btn ghost small" data-act="closeModal">取消</button></div>
    ${M.src ? `<p class="muted">你说的：${esc(M.src)}</p>` : ''}
    <div class="seg2">${['b', 'l', 'd', 's'].map(m => `<button class="chip ${M.meal === m ? 'on' : ''}" data-act="fMeal" data-m="${m}">${MEAL_NAME[m]}</button>`).join('')}</div>
    ${M.rows.map((r, k) => `<div class="ag-row">
      <div class="field"><label>吃的</label><input type="text" data-fr="${k}" data-f="name" value="${esc(r.name)}"></div>
      ${r.unknown ? '<p class="muted warn-t">库里没有这个，先自己填个大概；以后接上 Ivy 联网时会帮你估。</p>' : ''}
      <div class="ag-grid three"><label>克数<input type="number" inputmode="numeric" data-fr="${k}" data-f="g" value="${r.g ?? ''}" placeholder="${r.g == null && !r.unknown ? '按份' : ''}"></label>
        <label>千卡<input type="number" inputmode="numeric" data-fr="${k}" data-f="kcal" value="${r.kcal}"></label>
        <label>蛋白 g<input type="number" inputmode="decimal" data-fr="${k}" data-f="p" value="${r.p}"></label></div>
      ${M.rows.length > 1 || M.edit ? `<button class="btn ghost small" data-act="fRowDel" data-r="${k}">${M.edit ? '删除这一项' : '这条不要'}</button>` : ''}
    </div>`).join('')}
    <p class="muted" id="fTot">合计 ${Math.round(tot[0])} 千卡，蛋白质 ${Math.round(tot[1] * 10) / 10} g。<span>改克数会按比例重算。数值是常见做法的估算，偏差 20% 左右很正常。</span></p>
    <button class="btn go block" data-act="fSave">${M.edit ? '保存' : '记下'}</button>
  </div></div>`;
}
function waterMenuHtml() {
  const lg = S.logs[today()] || {}; const hist = lg.waterLog || [];
  return `<div class="overlay" data-act="closeModal"><div class="panel" data-stop>
    <div class="spread"><b>喝了多少</b><button class="btn ghost small" data-act="closeModal">关闭</button></div>
    <div class="pad">${[100, 200, 250, 330, 500].map(v => `<button data-act="waterPick" data-ml="${v}">${v}<small> ml</small></button>`).join('')}<button data-act="waterPick" data-ml="750">750<small> ml</small></button></div>
    <div class="row"><input class="num-in" style="flex:1" type="number" inputmode="numeric" id="waterCustom" placeholder="自己填 ml"><button class="btn go small" data-act="waterCustom">加上</button><button class="btn ghost small" data-act="waterCustomSub">减去</button></div>
    <p class="muted" style="margin-top:10px">今天 ${((lg.water || 0) / 1000).toFixed(2)} L${hist.length ? '，最近：' + hist.slice(-5).map(x => (x > 0 ? '+' : '') + x).join('、') : ''}</p>
    ${hist.length ? '<button class="btn ghost block" data-act="waterUndoLast">撤销上一次</button>' : ''}
  </div></div>`;
}
function addWater(ml) {
  const l = logOf(today(), true); l.water = Math.max(0, (l.water || 0) + ml); (l.waterLog = l.waterLog || []).push(ml); if (l.waterLog.length > 40) l.waterLog.shift();
  save(); toast(`${ml > 0 ? '喝水 +' + ml : '减去 ' + -ml} ml，今天 ${(l.water / 1000).toFixed(2)} L`);
}

/* ---------- 离线语音 ---------- */
const ASR = {
  files: [['model.int8.onnx', 239233841], ['tokens.txt', 315894]],
  sources: { cn: ['国内源', 'https://www.modelscope.cn/models/pengzhendong/sherpa-onnx-sense-voice-zh-en-ja-ko-yue/resolve/master/'],
    intl: ['国际源', 'https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/'] },
};
const Voice = { state: 'none', pct: 0, err: '' };
async function voiceInit(force) {
  const sp = N.P('Speech'), fs = N.P('Filesystem');
  if (!sp || !fs) { Voice.state = (window.SpeechRecognition || window.webkitSpeechRecognition) ? 'web' : 'none'; return; }
  try {
    for (const [f, size] of ASR.files) { const st = await fs.stat({ path: 'asr/' + f, directory: 'DATA' }); if (+st.size !== size) throw 0; }
  } catch (e) { Voice.state = 'nofile'; return; }
  // 上两次加载都没走完（多半是模型把应用带崩了），就不再自动加载，避免一打开就退出
  const tries = +localStorage.getItem('fortis.asrTries') || 0;
  if (tries >= 2 && !force) { Voice.state = 'error'; Voice.err = '语音模型连续两次加载中断，已停止自动加载。'; return; }
  localStorage.setItem('fortis.asrTries', tries + 1);
  Voice.state = 'loading'; rerenderVoice();
  try {
    const u = async f => (await fs.getUri({ path: 'asr/' + f, directory: 'DATA' })).uri; const t0 = Date.now();
    await sp.load({ model: await u('model.int8.onnx'), tokens: await u('tokens.txt') }); Voice.state = 'ready'; Voice.loadMs = Date.now() - t0;
  } catch (e) { Voice.state = 'error'; Voice.err = (e && e.message) || '加载失败'; }
  localStorage.removeItem('fortis.asrTries');
  rerenderVoice();
}
async function voiceDownload(src) {
  const fs = N.P('Filesystem'), sp = N.P('Speech'); if (!fs || Voice.state === 'downloading') return;
  Voice.state = 'downloading'; Voice.pct = 0; Voice.err = ''; rerenderVoice(); N.keepAwake(true);
  const total = ASR.files.reduce((a, f) => a + f[1], 0); let done = 0;
  const h = await fs.addListener('progress', p => showVoicePct(Math.min(99, Math.round((done + (p.bytes || 0)) / total * 100))));
  try {
    await fs.mkdir({ path: 'asr', directory: 'DATA', recursive: true }).catch(() => {}); // 下载接口不会自己建文件夹
    for (const [f, size] of ASR.files) { await fs.downloadFile({ url: ASR.sources[src][1] + f, path: 'asr/' + f, directory: 'DATA', progress: true, recursive: true }); done += size; }
    if (!(await sp.verify()).ok) throw new Error('文件不完整');
    await voiceInit(true); if (Voice.state === 'ready') toast('离线语音已就绪');
  } catch (e) { Voice.state = 'nofile'; Voice.err = `下载没有完成（${(e && e.message) || '网络中断'}）。可以换一个下载源，或从文件导入。`; rerenderVoice(); }
  N.keepAwake(false);
  h && h.remove && h.remove();
}
async function voiceImport() {
  const sp = N.P('Speech'); if (!sp || Voice.state === 'importing') return;
  const h = await sp.addListener('import', p => { if (Voice.state !== 'importing') { Voice.state = 'importing'; Voice.err = ''; rerenderVoice(); } showVoicePct(p.pct); });
  try {
    const r = await sp.importFiles(); Voice.state = 'nofile'; const nm = { 'model.int8.onnx': '模型', 'tokens.txt': '词表' };
    if (!r.picked) Voice.err = '';
    else if (r.missing.length) Voice.err = [r.saved.length ? `已导入${r.saved.map(x => nm[x]).join('、')}` : '', r.bad.length ? `无法识别：${r.bad.join('、')}（文件不完整或选错）` : '', `还缺${r.missing.map(x => `${nm[x]} ${x}`).join('、')}`].filter(Boolean).join('；') + '。';
    if (r.picked && !r.missing.length) { await voiceInit(true); if (Voice.state === 'ready') toast('离线语音已就绪'); } else rerenderVoice();
  } catch (e) { Voice.state = 'nofile'; Voice.err = '导入没有完成：' + ((e && e.message) || ''); rerenderVoice(); }
  h && h.remove && h.remove();
}
function showVoicePct(p) { Voice.pct = p; const el = $('#vPct'); if (el) el.textContent = p + '%'; }
async function voiceDelete() {
  const fs = N.P('Filesystem'); if (!fs) return;
  for (const [f] of ASR.files) await fs.deleteFile({ path: 'asr/' + f, directory: 'DATA' }).catch(() => {});
  Voice.state = 'nofile'; Voice.err = ''; render(); toast('已删除语音模型');
}
function rerenderVoice() { if (V.tab === 'plan' && V.planSub === 'set' && !modal && !V.mode) render(); }
function voiceSettings() {
  const st = Voice.state; let body;
  if (st === 'none') body = '<p class="muted">安装安卓应用后可用。</p>';
  else if (st === 'web') body = '<p class="muted">浏览器里用的是浏览器自带的语音识别，要联网。手机上用离线模型。</p>';
  else if (st === 'nofile') body = `<p class="muted">模型约 240 MB，只需下载一次，之后断网也能听写。建议连接 Wi-Fi，下载时停留在 Fortis，不要锁屏。</p>
      ${Voice.err ? `<p class="warn-t">${esc(Voice.err)}</p>` : ''}<div class="row wrap"><button class="btn go small" data-act="vDown" data-src="cn">从国内源下载</button><button class="btn ghost small" data-act="vDown" data-src="intl">从国际源下载</button><button class="btn ghost small" data-act="vImport">从文件导入</button></div>`;
  else if (st === 'downloading' || st === 'importing') body = `<p>${st === 'importing' ? '正在导入' : '正在下载'} <b id="vPct">${Voice.pct}%</b></p><p class="muted">完成前不要关闭应用。</p>`;
  else if (st === 'loading') body = '<p class="muted">正在加载模型，几秒钟。</p>';
  else if (st === 'ready') body = '<p class="muted">已就绪。在日程和饮食打卡的输入框旁边，按住麦克风说话，松开就识别。</p><button class="btn ghost small" data-act="vDel">删除模型（腾出 240 MB）</button>';
  else body = `<p class="warn-t">${esc(Voice.err)}</p><div class="row wrap"><button class="btn go small" data-act="vLoad">重新加载</button><button class="btn ghost small" data-act="vDel">删除模型</button></div>`;
  return `<section class="sheet"><h2>离线语音</h2>${body}</section>`;
}
const MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
function micBtn(target, then) { return `<button class="mic" data-mic="${target}" data-then="${then}" aria-label="按住说话">${MIC}</button>`; }
let micSess = null;
async function micDown(el) {
  if (Voice.state === 'ready') {
    micSess = { el, t: Date.now() }; el.classList.add('rec'); N.buzz(20);
    try { const r = await N.P('Speech').start(); if (r && r.granted) { el.classList.remove('rec'); micSess = null; toast('麦克风已允许，请重新按住说话'); } } catch (e) { el.classList.remove('rec'); micSess = null; toast((e && e.message) || '没法录音'); }
  } else if (Voice.state === 'web') {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition; const rec = new R(); rec.lang = 'zh-CN'; rec.interimResults = false;
    micSess = { el, web: rec, text: '' }; el.classList.add('rec');
    rec.onresult = e => { micSess && (micSess.text = [...e.results].map(r => r[0].transcript).join('')); };
    rec.onend = () => { const s = micSess; if (!s) return; micSess = null; el.classList.remove('rec'); micDone(el, s.text); };
    try { rec.start(); } catch (e) {}
  } else if (Voice.state === 'downloading') toast('语音模型还在下载');
  else if (Voice.state === 'loading') toast('语音模型正在加载');
  else { toast('先在 计划 → 设置 里下载离线语音模型'); }
}
async function micUp() {
  const s = micSess; if (!s) return;
  if (s.web) { try { s.web.stop(); } catch (e) {} return; }
  micSess = null; s.el.classList.remove('rec'); s.el.classList.add('busy');
  if (Date.now() - s.t < 400) { await N.P('Speech').stop().catch(() => {}); s.el.classList.remove('busy'); toast('按住说，说完再松开'); return; }
  try { const r = await N.P('Speech').stop(); s.el.classList.remove('busy'); micDone(s.el, (r && r.text) || ''); }
  catch (e) { s.el.classList.remove('busy'); toast((e && e.message) || '识别失败'); }
}
function micDone(el, text) {
  text = (text || '').replace(/[。.]$/, '');
  if (!text) { toast('没听清，再说一次'); return; }
  const inp = document.getElementById(el.dataset.mic); if (inp) inp.value = text;
  const then = el.dataset.then; if (then) document.querySelector(`[data-act="${then}"]`)?.click();
}

/* ---------- 事件 ---------- */
let holdT = null, held = false, holdXY = null;
document.addEventListener('pointerdown', e => {
  const mic = e.target.closest('[data-mic]'); if (mic) { e.preventDefault(); micDown(mic); return; }
  const el = e.target.closest('[data-hold]'); if (!el) return;
  held = false; holdXY = [e.clientX, e.clientY]; clearTimeout(holdT);
  holdT = setTimeout(() => { held = true; N.buzz(30); if (el.dataset.hold === 'water') { modal = { kind: 'water' }; drawModal(); } }, 480);
});
document.addEventListener('pointermove', e => { if (holdXY && Math.hypot(e.clientX - holdXY[0], e.clientY - holdXY[1]) > 12) { clearTimeout(holdT); holdXY = null; } });
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { clearTimeout(holdT); holdXY = null; if (micSess) micUp(); }));
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-hold],[data-mic]')) e.preventDefault(); });
document.addEventListener('click', e => { if (held) { held = false; e.stopPropagation(); e.preventDefault(); } if (e.target.closest('[data-mic]')) { e.stopPropagation(); } }, true);

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  if (el.classList.contains('overlay') && e.target !== el) return;
  const a = el.dataset.act;
  switch (a) {
    case 'agDay': V.agDate = el.dataset.d === today() ? null : el.dataset.d; render(); break;
    case 'agParse': { const inp = $('#agIn'); const txt = (inp && inp.value || '').trim(); if (!txt) { toast('先说或写一句'); break; }
      const rows = parseAgenda(txt, today(), agDate()); if (!rows.length) { toast('没听出时间和事情，换个说法试试'); break; }
      openAgendaCard(rows); modal.src = txt; drawModal(); break; }
    case 'agAdd': openAgendaCard([{ title: '', date: agDate(), time: '', end: '', repeat: 'once', days: [], remind: 10, note: '' }]); break;
    case 'agRowAdd': modal.rows.push({ title: '', date: modal.rows[modal.rows.length - 1].date, time: '', end: '', repeat: 'once', days: [], remind: 10, note: '' }); drawModal(); break;
    case 'agRowDel': modal.rows.splice(+el.dataset.r, 1); drawModal(); break;
    case 'agDayT': { const r = modal.rows[+el.dataset.r]; const d = +el.dataset.d; r.days = r.days || []; r.days = r.days.includes(d) ? r.days.filter(x => x !== d) : r.days.concat(d); drawModal(); break; }
    case 'agEdit': { const ev = S.agenda.find(x => x.id === el.dataset.id); if (ev) openAgendaCard([Object.assign({}, ev, { days: (ev.days || []).slice() })], 'edit', ev.id); break; }
    case 'agSave': {
      const rows = modal.rows.filter(r => r.title || r.time); if (!rows.length) { toast('至少写个事项'); break; }
      if (rows.some(r => r.repeat === 'weekly' && !(r.days || []).length)) { toast('每周重复要选星期几'); break; }
      if (modal.mode === 'edit') { const ev = S.agenda.find(x => x.id === modal.id); Object.assign(ev, rows[0], { remind: +rows[0].remind }); }
      else rows.forEach(r => S.agenda.push({ id: uid(), title: r.title, date: r.date || today(), time: r.time || '', end: r.end || '', repeat: r.repeat, days: r.days || [], remind: +r.remind, note: r.note || '' }));
      const n = rows.length; const d0 = rows[0].date; modal = null; drawModal(); save(); scheduleAgenda();
      const ai = $('#agIn'); if (ai) ai.value = '';
      if (V.tab === 'agenda' && d0) V.agDate = d0 === today() ? null : d0; render(); toast(n > 1 ? `加了 ${n} 项` : '已保存'); break; }
    case 'agDel': S.agenda = S.agenda.filter(x => x.id !== modal.id); modal = null; drawModal(); save(); scheduleAgenda(); render(); toast('已删除'); break;
    case 'agSkip': { const ev = S.agenda.find(x => x.id === modal.id); (ev.skip = ev.skip || []).push(agDate()); modal = null; drawModal(); save(); render(); toast('这一次不做了'); break; }
    case 'baseEdit': openBaseEdit(el.dataset.id); break;
    case 'bScope': modal.row.scope = el.dataset.v; drawModal(); break;
    case 'bSave': case 'bHide': {
      const M = modal; const r = M.row; const ch = {};
      if (a === 'bHide') ch.hidden = true;
      else { if (r.tt !== M.orig.tt) ch.tt = r.tt; if (r.td !== M.orig.td) ch.td = r.td; if (r.t !== fmt(M.orig.t)) ch.t = r.t; if (+r.remind >= 0) ch.remind = +r.remind; }
      if (M.id === 'train' && ch.t && r.scope === 'always') { S.settings.train = ch.t; delete ch.t; N.scheduleDaily(S.settings); }
      if (r.scope === 'always') S.baseEdit[M.id] = Object.assign({}, S.baseEdit[M.id] || {}, ch);
      else { const l = logOf(agDate(), true); l.baseEdit = l.baseEdit || {}; l.baseEdit[M.id] = Object.assign({}, l.baseEdit[M.id] || {}, ch); }
      if (a === 'bSave' && +r.remind < 0) { if (S.baseEdit[M.id]) delete S.baseEdit[M.id].remind; }
      modal = null; drawModal(); save(); scheduleAgenda(); render(); toast(a === 'bHide' ? '藏起来了，日程页最下面可以恢复' : '已保存'); break; }
    case 'bReset': { delete S.baseEdit[modal.id]; const l = S.logs[agDate()]; if (l && l.baseEdit) delete l.baseEdit[modal.id]; modal = null; drawModal(); save(); scheduleAgenda(); render(); break; }
    case 'baseShow': { const e2 = S.baseEdit[el.dataset.id]; if (e2) { delete e2.hidden; if (!Object.keys(e2).length) delete S.baseEdit[el.dataset.id]; } save(); render(); break; }
    case 'editDay': V.tab = 'agenda'; V.agDate = viewDate() === today() ? null : viewDate(); render(); window.scrollTo(0, 0); break;
    // 饮食
    case 'foodRef': V.tab = 'plan'; V.planSub = 'food'; render(); window.scrollTo(0, 0); break;
    case 'foodParse': { const inp = $('#foodIn'); const txt = (inp && inp.value || '').trim(); if (!txt) { toast('先说或写吃了什么'); break; } openFoodCard(txt); break; }
    case 'foodQuick': { const [n, q] = QUICK_FOOD[+el.dataset.j]; const it = estimateOne(q);
      const l = logOf(viewDate(), true); (l.food = l.food || []).push({ id: uid(), meal: mealOf(''), name: it.name, g: it.g, kcal: it.kcal, p: it.p }); save(); render(); toast(`${n}：${it.kcal} 千卡，蛋白质 ${it.p} g（点它可以改）`); break; }
    case 'foodEdit': { const l = S.logs[viewDate()]; const f = l && (l.food || []).find(x => x.id === el.dataset.id); if (!f) break;
      modal = { kind: 'food', edit: f.id, meal: f.meal, rows: [{ name: f.name, g: f.g, kcal: f.kcal, p: f.p, kpg: f.g ? f.kcal / f.g : null, ppg: f.g ? f.p / f.g : null }] }; drawModal(); break; }
    case 'fMeal': modal.meal = el.dataset.m; drawModal(); break;
    case 'fRowDel': if (modal.edit) { const l = S.logs[viewDate()]; l.food = l.food.filter(x => x.id !== modal.edit); modal = null; drawModal(); save(); render(); } else { modal.rows.splice(+el.dataset.r, 1); drawModal(); } break;
    case 'fSave': {
      const M = modal; const l = logOf(viewDate(), true); l.food = l.food || [];
      const clean = r => ({ meal: M.meal, name: r.name || '未命名', g: r.g === '' || r.g == null ? null : Math.round(+r.g), kcal: Math.round(+r.kcal || 0), p: Math.round((+r.p || 0) * 10) / 10 });
      if (M.edit) Object.assign(l.food.find(x => x.id === M.edit), clean(M.rows[0])); else M.rows.forEach(r => l.food.push(Object.assign({ id: uid() }, clean(r))));
      modal = null; drawModal(); save(); const fi = $('#foodIn'); if (fi) fi.value = ''; render(); toast(`今天 ${kcalOf(l)} 千卡，蛋白质 ${protOf(l)} g`); break; }
    // 喝水
    case 'waterMenu': modal = { kind: 'water' }; drawModal(); break;
    case 'waterPick': addWater(+el.dataset.ml); modal = null; drawModal(); render(); break;
    case 'waterCustom': case 'waterCustomSub': { const v = +($('#waterCustom').value || 0); if (v > 0) { addWater(a === 'waterCustom' ? v : -v); modal = null; drawModal(); render(); } break; }
    case 'waterUndoLast': { const l = logOf(today(), true); const x = (l.waterLog || []).pop(); if (x) { l.water = Math.max(0, (l.water || 0) - x); save(); toast(`撤销了 ${x > 0 ? '+' : ''}${x} ml`); } modal = null; drawModal(); render(); break; }
    // 语音
    case 'vDown': voiceDownload(el.dataset.src); break;
    case 'vImport': voiceImport(); break;
    case 'vLoad': voiceInit(true); break;
    case 'vDel': voiceDelete(); break;
  }
});
document.addEventListener('input', e => {
  const el = e.target; if (!modal) return;
  if (el.dataset.r != null && modal.kind === 'agenda') { const r = modal.rows[+el.dataset.r]; r[el.dataset.f] = el.value; if (el.dataset.f === 'title') el.classList.toggle('need', !el.value); }
  else if (el.dataset.bf && modal.kind === 'base') modal.row[el.dataset.bf] = el.value;
  else if (el.dataset.fr != null && modal.kind === 'food') {
    const r = modal.rows[+el.dataset.fr]; const f = el.dataset.f; r[f] = el.value;
    if (f === 'g' && r.kpg != null && +el.value > 0) { r.kcal = Math.round(r.kpg * el.value); r.p = Math.round(r.ppg * el.value * 10) / 10;
      const box = el.closest('.ag-row'); box.querySelector('[data-f=kcal]').value = r.kcal; box.querySelector('[data-f=p]').value = r.p; }
    const tot = modal.rows.reduce((a, x) => [a[0] + (+x.kcal || 0), a[1] + (+x.p || 0)], [0, 0]); const ft = $('#fTot');
    if (ft) ft.firstChild.textContent = `合计 ${Math.round(tot[0])} 千卡，蛋白质 ${Math.round(tot[1] * 10) / 10} g。`;
  }
});
document.addEventListener('change', e => {
  const el = e.target; if (!modal) return;
  if (modal.kind === 'agenda' && el.dataset.f === 'repeat') { modal.rows[+el.dataset.r].repeat = el.value; drawModal(); }
  if (modal.kind === 'agenda' && el.tagName === 'SELECT' && el.dataset.f === 'remind') modal.rows[+el.dataset.r].remind = +el.value;
  if (modal.kind === 'base' && el.dataset.bf === 'remind') modal.row.remind = +el.value;
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return; const id = e.target.id;
  if (id === 'agIn') document.querySelector('[data-act=agParse]')?.click(); else if (id === 'foodIn') document.querySelector('[data-act=foodParse]')?.click();
});

/* ---------- 左右滑切换子页 ---------- */
let swipe = null;
document.addEventListener('touchstart', e => {
  if (modal || V.mode || !['plan', 'rec', 'agenda'].includes(V.tab) || e.touches.length !== 1) { swipe = null; return; }
  const t = e.touches[0]; const w = window.innerWidth;
  if (t.clientX < 28 || t.clientX > w - 28 || e.target.closest('input,textarea,select,.tabs-sub,.chart,.tbl')) { swipe = null; return; }
  swipe = { x: t.clientX, y: t.clientY, t: Date.now() };
}, { passive: true });
document.addEventListener('touchend', e => {
  if (!swipe) return; const t = e.changedTouches[0]; const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y; const dt = Date.now() - swipe.t; swipe = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6 || dt > 700) return;
  const dir = dx < 0 ? 1 : -1;
  if (V.tab === 'agenda') { const cur = agDate(); const n = addDays(cur, dir); if (n < today()) return; V.agDate = n === today() ? null : n; render(); return; }
  const list = V.tab === 'plan' ? PLAN_SUBS : REC_SUBS; const key = V.tab === 'plan' ? 'planSub' : 'recSub';
  const i = list.findIndex(x => x[0] === V[key]); const j = i + dir; if (j < 0 || j >= list.length) return;
  V[key] = list[j][0]; render(); window.scrollTo(0, 0);
  const m = $('#main'); m.classList.remove('slide-l', 'slide-r'); void m.offsetWidth; m.classList.add(dir > 0 ? 'slide-l' : 'slide-r');
}, { passive: true });
