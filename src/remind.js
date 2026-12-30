// 提醒：把往后一段时间的每一次提醒都算成具体时刻，再交给系统。
// 重复事项不用系统的“每周几点”循环，因为那样跳过一次、下个月才开始、跨午夜提前提醒都会响错。
const REMIND_DAYS = 30, REMIND_MAX = 400;
const BASE_REMIND = { morning: ['morning', '早晨激活 10 分钟', '颈部活动度、猫牛式、髋屈肌拉伸、臀桥。'], train: ['train', '到训练时间了', '打开 Fortis 查看今天的训练。'],
  evening: ['stretch', '睡前拉伸', '10 分钟跟练，并补全今天的打卡。'], bed: ['bed', '该上床了', '目标 8 小时睡眠。'] };
/* 每类提醒的强度：0 静默，1 普通，2 强提醒。单个日程可以另设 */
const REMIND_TYPES = [['event', '日程'], ['deadline', '截止日期'], ['morning', '早晨激活', 1], ['train', '训练', 1], ['stretch', '睡前拉伸', 1], ['bed', '睡觉', 1], ['study', '学习与休息'], ['plan', '其他计划项']];
const levelOf = type => { const l = (S.settings.levels || {})[type]; return l != null ? l : type === 'deadline' ? 2 : 1; };
const leadText = n => n % 10080 === 0 && n ? `${n / 10080} 周` : n % 1440 === 0 && n ? `${n / 1440} 天` : n % 60 === 0 && n ? `${n / 60} 小时` : n > 60 ? `${Math.floor(n / 60)} 小时 ${n % 60} 分钟` : `${n} 分钟`;
const remindName = n => n < 0 ? '不提醒' : n === 0 ? '准时' : '提前 ' + leadText(n);

/* 纯计算：返回 [{ at: 时间戳, title, body, type }]，按时间排好 */
function buildReminders(nowMs, days, sent) {
  agendaInit(); days = days || REMIND_DAYS; const list = [], d0 = ymd(new Date(nowMs));
  const stamp = (d, m) => { const x = parse(d); x.setHours(0, m, 0, 0); return x.getTime(); }; // 按本地时钟算，夏令时切换也对
  const push = (d, m, lead, title, body, type, level, key, hm) => {
    const start = stamp(d, m); let at = stamp(d, m - lead); if (start <= nowMs) return; key = key + '|' + d;
    if (at <= nowMs) { if (sent && sent.has(key + '|' + at)) return; at = start; lead = 0; } // 已经过了提前量：改为准时提醒，不能不响
    list.push({ at, title: title || '日程', body: body(lead), type, level: level != null ? level : levelOf(type), key, line: `${shortDate(d)}${hm ? ' ' + hm : ''}  ${title || '日程'}${type === 'deadline' ? ' 截止' : ''}` });
  };
  const longest = Math.min(400, Math.ceil(Math.max(0, ...S.agenda.map(e => +e.remind || 0)) / 1440));
  for (let k = -1; k <= days + longest; k++) { // 从昨天算起：过了零点的“上床”属于昨天那条时间线
    const d = addDays(d0, k);
    S.agenda.forEach(ev => {
      if (ev.remind == null || ev.remind < 0 || !occurs(ev, d) || (ev.dateEnd && d !== ev.date)) return;
      const body = lead => ev.time ? [ev.time, ev.note, lead ? leadText(lead) + '后开始' : ''].filter(Boolean).join('，')
        : [(lead >= 1440 ? shortDate(d) : '今天') + (ev.kind === 'deadline' ? '截止' : ''), (ev.note || '').replace(/，?截止$/, '')].filter(Boolean).join('，');
      push(d, ev.time ? mins(ev.time) : 480, +ev.remind, ev.title, body, ev.kind || 'event', ev.level, ev.id, ev.time);
    });
    if (k > days) continue;
    dayTimeline(d).items.filter(x => x.base).forEach(x => {
      const def = BASE_REMIND[x.id], on = def && S.settings.reminders[def[0]] !== false; const lead = x.remind >= 0 ? x.remind : on && !x.muted ? 0 : -1; if (lead < 0) return;
      if (x.id === 'train' && d === d0 && !isTrainType(typeOf(d))) return; // 今天是休息日
      push(d, x.t, lead, x.edited || !def ? x.tt : def[1], () => (x.edited || !def ? x.td || '' : def[2]), def ? def[0] : 'plan', x.level, 'b:' + x.id);
    });
  }
  list.sort((a, b) => a.at - b.at); const seen = new Set(), until = stamp(addDays(d0, days + 1), 0);
  return list.filter(x => { if (x.at >= until) return false; const key = x.at + '|' + x.title; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, REMIND_MAX);
}
let remindJob = Promise.resolve();
/* 排队执行：连着改几次时不会互相踩 */
let remindWait = null;
function scheduleAgenda() { return remindWait || (remindWait = new Promise(r => setTimeout(() => { remindWait = null; r(runSchedule()); }, 250))); }
function runSchedule() { remindJob = remindJob.then(doSchedule).catch(e => { try { Errs.add('提醒没有排上：' + (e && e.message)); } catch (x) {} }); return remindJob; }
const localIso = ts => { const d = new Date(ts); return `${ymd(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
async function doSchedule() {
  const nat = N.P('Reminders'); if (!nat) return;
  const lg = await nat.log().catch(() => ({ list: [] })), sent = new Set(lg.list.filter(x => x.real && x.key).map(x => x.key + '|' + x.at)); // 已经响过的提前提醒，不再补一条准时的
  const now = Date.now(), list = buildReminders(now, REMIND_DAYS, sent); S.remindTz = new Date().getTimezoneOffset(); S.agendaDay = today();
  const first = !S.askedNotify; if (list.length && first) { S.askedNotify = 1; Store.put(S); await N.permission(); } // 只在第一次申请；之后由“权限”里进系统设置
  delete S.agendaNids; delete S.remindNative; // 0.4.0 的旧提醒组件已从安装包里移除，它排的提醒不会再响
  if (list.length) list.push({ at: now + (REMIND_DAYS + 1) * 864e5, title: '提醒即将中断', body: '已超过 30 天未打开 Fortis，打开一次即可恢复提醒。', type: 'app', level: 1, key: 'app' });
  const used = new Set(), idOf = k => { let h = 2166136261; for (const c of k) h = Math.imul(h ^ c.codePointAt(0), 16777619); h = 2000 + ((h >>> 0) % 1000000000); while (used.has(h)) h++; used.add(h); return h; }; // 同一件事编号不变，新的不会盖掉没看的旧通知
  // 交给外壳的是当地时间，换时区后外壳自己重算；开机、更新应用后也由外壳重排
  await nat.setAll({ list: list.map(n => ({ id: idOf(n.key + '|' + n.at), key: n.key, local: localIso(n.at), title: n.title, body: n.body, level: n.level, type: n.type, line: n.line })) });
  Store.put(S);
  if (list.some(n => n.level === 2)) setTimeout(() => { if (!document.hidden) fullScreenAsk(); }, 800); // 截止日期默认就是强提醒，不只看手动选的
}
/* 换了时区或换了一天，重新排 */
function remindStale() { return S.agendaDay !== today() || S.remindTz !== new Date().getTimezoneOffset(); }

/* ---------- 提醒设置 ---------- */
function remindSettings() {
  const st = S.settings;
  return `<section class="sheet"><h2>提醒</h2><p class="muted">静默只在通知栏显示；普通响铃一次；强提醒全屏显示并持续响铃，使用闹钟音量，手机静音或免打扰时也会响。单个日程可以另设。</p>
    ${REMIND_TYPES.map(([k, n, base]) => { const off = base && st.reminders[k] === false, l = levelOf(k); return `<div class="lvr"><span>${n}</span><div class="lv3 s">${base ? `<button type="button" class="${off ? 'on' : ''}" data-act="rLevel" data-k="${k}" data-v="-1">关</button>` : ''}${['静默', '普通', '强'].map((t, i) => `<button type="button" class="${!off && l === i ? 'on' : ''}" data-act="rLevel" data-k="${k}" data-v="${i}">${t}</button>`).join('')}</div></div>`; }).join('')}
    ${N.isNative ? `<button class="navrow" data-act="tone" data-k="normal"><span>普通提醒铃声</span>${I.next}</button><button class="navrow" data-act="tone" data-k="strong"><span>强提醒铃声</span>${I.next}</button>` : ''}
    <div class="row wrap" style="margin-top:12px"><button class="btn ghost small ib" data-act="rLog">${I.later}提醒记录</button></div></section>`;
}
const fmtMs = ts => { const d = new Date(ts); return `${shortDate(ymd(d))} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
async function remindLog(n) { const nat = N.P('Reminders'); if (!nat) return []; try { return (await nat.log()).list.slice(0, n || 60); } catch (e) { return []; } }
const lateText = x => { if (!x.real) return '未送达'; const s = Math.round((x.real - x.at) / 1000); return Math.abs(s) < 60 ? '准时' : `晚 ${s < 3600 ? Math.round(s / 60) + ' 分钟' : Math.round(s / 360) / 10 + ' 小时'}`; };
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  if (el.dataset.act === 'rLevel') { const k = el.dataset.k, v = +el.dataset.v; if (k in S.settings.reminders) S.settings.reminders[k] = v >= 0; if (v >= 0) (S.settings.levels = S.settings.levels || {})[k] = v; save(); scheduleAgenda(); render(); if (v === 2) fullScreenAsk(); }
  else if (el.dataset.act === 'rLog') { modal = { kind: 'rlog', list: await remindLog() }; drawModal(); }
  else if (el.dataset.act === 'tone') toneOpen(el.dataset.k);
  else if (el.dataset.act === 'toneSet') toneSet(el.dataset.id);
  else if (el.dataset.act === 'toneFile') toneFile();
  else if (el.dataset.act === 'ovOpen') { modal = null; drawModal(); N.openSettings('overlay'); Base.diag = null; }
  else if (el.dataset.act === 'fsOpen') { modal = null; drawModal(); const nat = N.P('Reminders'); if (nat) nat.openFullScreen(); }
});
/* 用到强提醒时才申请：先悬浮窗（免打扰时也能显示），再是安卓 14 起的全屏通知。拒绝过就不再追问，权限页里随时能开 */
/* 只属于这台手机的标记：不进备份和同步，换手机后重新问 */
const Dev = { get(k) { try { return localStorage.getItem('fortis.dev.' + k) === '1'; } catch (e) { return false; } }, set(k) { try { localStorage.setItem('fortis.dev.' + k, '1'); } catch (e) {} } };
async function fullScreenAsk() {
  const nat = N.P('Reminders'); if (!nat) return; const d = await N.diag(); if (!d) return;
  if (modal || V.mode) return;
  if (!d.overlay && !Dev.get('overlay')) { Dev.set('overlay'); modal = { kind: 'ov', sdk: d.sdk }; drawModal(); return; }
  if (!d.overlay && !d.fullScreen && !Dev.get('full')) { Dev.set('full'); modal = { kind: 'fs' }; drawModal(); }
}

/* ---------- 铃声 ---------- */
const TONE_FROM = { app: 'Fortis', file: '我的文件', system: '手机自带' };
async function toneOpen(kind) { const nat = N.P('Reminders'); if (!nat) return; modal = { kind: 'tone', k: kind, list: null }; drawModal(); try { const r = await nat.tones({ kind }); if (modal && modal.kind === 'tone' && modal.k === kind) { modal.list = r.list; modal.now = r.now; modal.vol = r.vol; drawModal(); } } catch (e) { toast(e.message); } }
document.addEventListener('input', e => { if (e.target.id === 'toneVol') { modal.vol = +e.target.value; $('#volN').textContent = modal.vol + '%'; e.target.style.setProperty('--v', modal.vol + '%'); } });
document.addEventListener('change', async e => { if (e.target.id !== 'toneVol') return; const nat = N.P('Reminders'), M = modal; try { await nat.setVolume({ v: M.vol }); await nat.playTone({ kind: 'strong', id: M.now }); } catch (err) { toast(err.message); } });
/* 关掉弹窗时才定下来：换铃声要重建系统里的通知类别，不能每试听一个就建一个 */
function toneClose() { const M = toneOn, nat = N.P('Reminders'); toneOn = null; if (!nat) return; nat.stopTone().catch(() => {}); if (M.save) nat.setTone({ kind: M.k, id: M.save }).catch(e => toast(e.message)); }
async function toneSet(id) { const M = modal, nat = N.P('Reminders'), was = M.now; M.now = id; document.querySelectorAll('[data-act=toneSet]').forEach(b => { const on = b.dataset.id === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); try { await nat.playTone({ kind: M.k, id }); M.save = id; } catch (e) { toast(e.message); if (M.now === id && modal === M) { M.now = was; drawModal(); } } }
async function toneFile() { const nat = N.P('Reminders'), k = modal.k; try { const r = await nat.pickTone(); if (!r.id) return; await nat.setTone({ kind: k, id: r.id }); await toneOpen(k); nat.playTone({ kind: k, id: r.id }).catch(() => {}); } catch (e) { toast(e.message); } }
const remindModals = {
  rlog: () => `<div class="overlay" data-act="closeModal"><div class="panel tall" data-stop><div class="spread"><b>提醒记录</b><button class="btn ghost small" data-act="closeModal">关闭</button></div>${modal.list.length ? modal.list.map(x => `<div class="kvr"><span>${fmtMs(x.at)}　${esc(x.title)}</span><b class="${lateText(x) === '准时' ? '' : 'warn-t'}">${lateText(x)}</b></div>`).join('') : '<p class="muted">暂无记录</p>'}</div></div>`,
  tone: () => `<div class="overlay" data-act="closeModal"><div class="panel tall" data-stop><div class="spread"><b>${modal.k === 'strong' ? '强提醒铃声' : '普通提醒铃声'}</b><button class="btn ghost small" data-act="closeModal">完成</button></div>
    ${modal.k === 'strong' && modal.vol != null ? `<div class="vol"><div class="spread"><span>响铃音量</span><b id="volN">${modal.vol}%</b></div><input type="range" id="toneVol" min="5" max="100" step="5" value="${modal.vol}" style="--v:${modal.vol}%" aria-label="响铃音量"><p class="muted">仅用于 Fortis 的强提醒，响完恢复手机原来的闹钟音量。</p></div>` : ''}
    ${!modal.list ? '<p class="muted">正在读取</p>' : ['file', 'app', 'system'].map(f => { const L = modal.list.filter(x => x.from === f); return L.length || (f === 'file' && modal.k === 'strong') ? `<h3 class="grp">${TONE_FROM[f]}</h3><div class="group">${L.map(x => `<button class="navrow pick ${x.id === modal.now ? 'on' : ''}" data-act="toneSet" data-id="${esc(x.id)}" aria-pressed="${x.id === modal.now}"><span>${esc(x.name)}</span>${I.ok}</button>`).join('')}${f === 'file' ? `<button class="navrow" data-act="toneFile"><span>选择手机里的歌曲</span>${I.next}</button>` : ''}</div>` : ''; }).join('')}</div></div>`,
  ov: () => `<div class="overlay" data-act="closeModal"><div class="panel" data-stop><b>允许悬浮窗</b><p>用于显示强提醒：锁屏时全屏显示，使用手机时在屏幕上方显示。免打扰开启时同样有效。未允许时，强提醒仍会响铃。</p>${modal.sdk >= 35 ? '<p class="muted">开关为灰色时，先到系统的应用信息页，在右上角菜单中选择“允许受限制的设置”。</p>' : ''}<button class="btn go block" data-act="ovOpen">前往设置</button><button class="btn ghost block" style="margin-top:8px" data-act="closeModal">暂不</button></div></div>`,
  fs: () => `<div class="overlay" data-act="closeModal"><div class="panel" data-stop><b>允许全屏通知</b><p>强提醒需要在锁屏上全屏显示。未允许时，强提醒仍会持续响铃，只是不会全屏。</p><button class="btn go block" data-act="fsOpen">前往设置</button><button class="btn ghost block" style="margin-top:8px" data-act="closeModal">暂不</button></div></div>`,
};
