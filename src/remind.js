// 提醒：把往后一段时间的每一次提醒都算成具体时刻，再交给系统。
// 重复事项不用系统的“每周几点”循环，因为那样跳过一次、下个月才开始、跨午夜提前提醒都会响错。
const REMIND_DAYS = 30, REMIND_MAX = 400;
const BASE_REMIND = { morning: ['morning', '早晨激活 10 分钟', '颈部活动度、猫牛式、髋屈肌拉伸、臀桥。'], train: ['train', '到训练时间了', '打开 Fortis 查看今天的训练。'],
  evening: ['stretch', '睡前拉伸', '10 分钟跟练，并补全今天的打卡。'], bed: ['bed', '该上床了', '目标 8 小时睡眠。'] };
const leadText = n => n % 10080 === 0 && n ? `${n / 10080} 周` : n % 1440 === 0 && n ? `${n / 1440} 天` : n % 60 === 0 && n ? `${n / 60} 小时` : n > 60 ? `${Math.floor(n / 60)} 小时 ${n % 60} 分钟` : `${n} 分钟`;
const remindName = n => n < 0 ? '不提醒' : n === 0 ? '准时' : '提前 ' + leadText(n);

/* 纯计算：返回 [{ at: 时间戳, title, body, type }]，按时间排好 */
function buildReminders(nowMs, days) {
  agendaInit(); days = days || REMIND_DAYS; const list = [], d0 = ymd(new Date(nowMs));
  const stamp = (d, m) => { const x = parse(d); x.setHours(0, m, 0, 0); return x.getTime(); }; // 按本地时钟算，夏令时切换也对
  const push = (d, m, lead, title, body, type) => {
    const start = stamp(d, m); let at = stamp(d, m - lead); if (start <= nowMs) return;
    if (at <= nowMs) { at = start; lead = 0; } // 已经过了提前量：改为准时提醒，不能不响
    list.push({ at, title: title || '日程', body: body(lead), type });
  };
  const longest = Math.min(60, Math.ceil(Math.max(0, ...S.agenda.map(e => +e.remind || 0)) / 1440));
  for (let k = 0; k <= days + longest; k++) {
    const d = addDays(d0, k);
    S.agenda.forEach(ev => {
      if (ev.remind == null || ev.remind < 0 || !occurs(ev, d) || (ev.dateEnd && d !== ev.date)) return;
      const body = lead => ev.time ? [ev.time, ev.note, lead ? leadText(lead) + '后开始' : ''].filter(Boolean).join('，')
        : [(lead >= 1440 ? shortDate(d) : '今天') + (ev.kind === 'deadline' ? '截止' : ''), (ev.note || '').replace(/，?截止$/, '')].filter(Boolean).join('，');
      push(d, ev.time ? mins(ev.time) : 480, +ev.remind, ev.title, body, ev.kind || 'event');
    });
    if (k > days) continue;
    dayTimeline(d).items.filter(x => x.base).forEach(x => {
      const def = BASE_REMIND[x.id], on = def && S.settings.reminders[def[0]] !== false; const lead = x.remind >= 0 ? x.remind : on && !x.muted ? 0 : -1; if (lead < 0) return;
      if (x.id === 'train' && d === d0 && !isTrainType(typeOf(d))) return; // 今天是休息日
      push(d, x.t, lead, x.edited || !def ? x.tt : def[1], () => (x.edited || !def ? x.td || '' : def[2]), def ? def[0] : 'plan');
    });
  }
  list.sort((a, b) => a.at - b.at); const seen = new Set(), until = stamp(addDays(d0, days + 1), 0);
  return list.filter(x => { if (x.at >= until) return false; const key = x.at + '|' + x.title; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, REMIND_MAX);
}
let remindJob = Promise.resolve();
/* 排队执行：连着改几次时不会互相踩 */
function scheduleAgenda() { remindJob = remindJob.then(doSchedule).catch(e => { try { Errs.add('提醒没有排上：' + (e && e.message)); } catch (x) {} }); return remindJob; }
async function doSchedule() {
  const ln = N.P('LocalNotifications'); if (!ln) return;
  const now = Date.now(), list = buildReminders(now); const old = new Set([1, 2, 3, 4, ...(S.agendaNids || [])]);
  try { ((await ln.getPending()).notifications || []).forEach(n => { if (n.id <= 4 || (n.id >= 2000 && n.id < 3000)) old.add(n.id); }); } catch (e) {}
  if (list.length && !(await N.permission())) return;
  await ln.cancel({ notifications: [...old].map(id => ({ id })) }).catch(() => {});
  if (list.length) list.push({ at: now + (REMIND_DAYS + 1) * 864e5, title: '提醒即将中断', body: '已超过 30 天未打开 Fortis，打开一次即可恢复提醒。', type: 'app' });
  const ns = list.map((n, i) => ({ id: 2000 + i, title: n.title, body: n.body, smallIcon: 'ic_stat_fortis', schedule: { at: new Date(n.at), allowWhileIdle: true } }));
  for (let i = 0; i < ns.length; i += 100) await ln.schedule({ notifications: ns.slice(i, i + 100) });
  S.agendaNids = ns.map(n => n.id); S.remindTz = new Date().getTimezoneOffset(); S.agendaDay = today(); Store.put(S);
}
/* 换了时区或换了一天，重新排 */
function remindStale() { return S.agendaDay !== today() || S.remindTz !== new Date().getTimezoneOffset(); }
