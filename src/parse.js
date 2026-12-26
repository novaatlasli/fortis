// 离线识别：一句话 → 日程。联网后由 Eva 理解，这里是断网时的底线，也用来给 Eva 的结果算日期。
const CN_D = '零〇一二两三四五六七八九十';
const NUM = `(?:\\d{1,2}|[${CN_D}]{1,3})`;
const WD_MAP = { 日: 0, 天: 0, 七: 0, 7: 0, 一: 1, 1: 1, 二: 2, 2: 2, 三: 3, 3: 3, 四: 4, 4: 4, 五: 5, 5: 5, 六: 6, 6: 6 };
const FEST = { 元旦: [1, 1], 情人节: [2, 14], 劳动节: [5, 1], 五一: [5, 1], 国庆节: [10, 1], 国庆: [10, 1], 圣诞节: [12, 25], 圣诞: [12, 25] };
function cn2n(x) {
  if (x == null) return null; x = String(x).replace(/^[零〇]/, ''); if (x === '') return 0;
  if (/^\d+$/.test(x)) return +x; return cnNum(x);
}
/* 语音模型写数字不统一（每周一三5），先统一写法 */
function normSay(t) {
  return String(t || '').normalize('NFKC').replace(/,/g, '，').replace(/\s+/g, ' ')
    .replace(/(每个?(?:周|星期|礼拜)[一二三四五六日天1-7])((?:[，、][一二三四五六日天1-7](?![\d点:月号日个]))+)/g, (m, a, b) => a + b.replace(/[，、]/g, ''))
    .replace(/(每个?(?:周|星期|礼拜)[一二三四五六日天]+)((?:[、和及]?(?:周|星期|礼拜)[一二三四五六日天])+)/g, (m, a, b) => a + b.replace(/[、和及周星期礼拜]/g, ''))
    .replace(/((?:周|星期|礼拜))([一二三四五六日天1-7、和及与]{2,})/g, (m, a, b) => a + [...b].map(c => '一二三四五六日'[c - 1] || c).join(''))
    .replace(/(周|星期|礼拜)([1-7])(?!\d|月|号|日|点|:)/g, (m, a, b) => a + '一二三四五六日'[b - 1]);
}
/* 时长：19分钟、半小时、一个半小时、两小时、一刻钟、一天 → 分钟数 */
const DUR = `(?:半天|半个?(?:小时|钟头)|${NUM}个半(?:小时|钟头)|${NUM}个?(?:小时|钟头)半|一刻钟|${NUM}个?(?:分钟|分|小时|钟头|天|周|星期|礼拜))`;
function durMin(x) {
  if (/^半天/.test(x)) return 720; if (/^半/.test(x)) return 30; if (/一刻钟/.test(x)) return 15;
  const n = cn2n(x.match(new RegExp(NUM))[0]); const u = /小时|钟头/.test(x) ? 60 : /天/.test(x) ? 1440 : /周|星期|礼拜/.test(x) ? 10080 : 1;
  return n * u + (u === 60 && /半/.test(x) ? 30 : 0);
}
const PER_AM = /凌晨|早上|早晨|清早|上午/, PER_PM = /下午|傍晚|晚上|晚间|今晚|夜晚/, PER_NIGHT = /半夜|夜里|深夜/;

/* ref：“今天、明天”从哪天算；def：没说日期时放在哪天（日程页正在看的那天）；now：现在几点，测试时用 */
function parseAgenda(text, ref, def, now) {
  ref = ref || today(); const ctx = { date: null, def: def || ref, ref, now: now == null ? nowMins() : now };
  const parts = normSay(text).replace(/[，。；！？、]?\s*(那个|嗯+|呃+|就是说)[，、]?/g, '，').split(/[，。；;！!？?\n]|然后|接着|之后再/).map(x => x.trim()).filter(Boolean);
  const out = []; let lead = null, lv = null, fix = false;
  for (const c of parts) {
    if (/^(不对|不是|错了|说错了|更正|改一下)$/.test(c)) { fix = true; continue; }
    const fixed = fix || /^(不对|不是|说错了)/.test(c); fix = false;
    const r = parseClause(c.replace(/^(不对|不是|说错了)/, '').replace(fixed ? /^是/ : /^$/, ''), ctx); if (!r) continue;
    const last = out[out.length - 1];
    if ('onlyRemind' in r) { // 只说了怎么提醒，归到前一件事；还没说事情就留给第一件
      if (last) { if (r.onlyRemind != null) { last.remind = r.onlyRemind; last.rset = true; } if (r.level != null) last.level = r.level; } else { if (r.onlyRemind != null) lead = r.onlyRemind; if (r.level != null) lv = r.level; }
      continue;
    }
    if (fixed && last) { if (r.time) last.time = r.time; if (r.said) last.date = r.date; if (r.title) last.title = r.title; continue; }
    if (last && !r.time && !r.said && r.repeat === 'once') {
      const bare = out.filter(x => !x.title); // 前面只说了时间、还没说事情的
      const at = r.title.match(/^(?:地点)?[在到](.+)$/);
      if (at && !/^(到|在)(家|公司)?(吃|上|开|做)/.test(r.title) && (bare.length || last.time)) { last.note = [last.note, at[1]].filter(Boolean).join('，'); if (r.rset) { last.remind = r.remind; last.rset = true; } continue; }
      if (bare.length) { bare.forEach(x => { x.title = r.title.replace(/^(各|分别|都)/, '').replace(/^开一个会$|^开个会$/, '开会'); if (r.rset) { x.remind = r.remind; x.rset = true; } }); continue; }
      if (/^(讨论|关于|主要|内容|地点|带上|记得带|别忘了?带|和|跟)/.test(c) && last.title) { last.note = [last.note, r.title].filter(Boolean).join('，'); if (r.rset) last.remind = r.remind; continue; }
    }
    out.push(r);
  }
  if (lead != null && out[0]) out[0].remind = lead;
  if (lv != null && out[0]) out[0].level = lv;
  for (const r of out.slice()) if (r.also) { out.splice(out.indexOf(r) + 1, 0, ...r.also.map(d => Object.assign({}, r, { date: d }))); }
  out.forEach(r => { delete r.said; delete r.rset; delete r.also; });
  return out;
}
function parseClause(c, ctx) {
  const ref = ctx.ref; ctx.text = c; let rest = c; const cut = re => { const m = rest.match(re); if (m) rest = rest.replace(m[0], ' '); return m; };
  const r = { title: '', date: null, time: '', end: '', repeat: 'once', days: [], remind: 10, note: '', approx: false, said: false, rset: false };
  const base = parse(ref); let m; const on = d => { r.date = d; r.said = true; };
  const setR = n => { r.remind = n; r.rset = true; };
  const NO_HAO = '(?!线|楼|电池|教学|门|馆|厅|院|店|口|机|窗|宿舍|桌|车)';
  const TM = `${NUM}(?:[:：]\\d{2}|点(?:钟|整)?(?:半|一刻|三刻|(?:${NUM})分?)?)`; let remindAt = null; // “两点半开会，两点提醒我”
  if ((m = rest.match(new RegExp(`${TM}.*?[^提前\\d${CN_D}](${TM})(?:再)?提醒(?:我|一下)*$`)))) { remindAt = m[1]; rest = rest.slice(0, m.index + m[0].lastIndexOf(m[1])); }
  // “强提醒”“静默提醒”是提醒方式，先取走
  if ((m = cut(/(?:请|要|用|给|设个|设一个|设成|设为|改成|开个?)?(强|普通|静默|静音)提醒(我)?/))) { r.level = { 强: 2, 普通: 1 }[m[1]] || 0; if (m[2]) setR(0); }
  // 提醒放在最前面，免得“提前两天”被当成日期
  if ((m = cut(/(不用|不要|别)提醒(我)?/))) setR(-1);
  else if ((m = cut(new RegExp(`(?:到时候)?提前(${DUR})(?:再)?(?:提醒|通知|叫)?(?:我|一下)*`)))) setR(durMin(m[1]));
  else if ((m = cut(/(到时候|到点)?(记得)?提醒(我|一下)*/))) setR(0);
  // “每周一到周三”
  rest = rest.replace(/(每个?(?:周|星期|礼拜))([一二三四五六日天])(?:到|至)(?:周|星期|礼拜)?([一二三四五六日天])(?!点)/, (m0, a, x, y) => { const W = '一二三四五六日', i = W.indexOf(x === '天' ? '日' : x), j = W.indexOf(y === '天' ? '日' : y); return i < j ? a + W.slice(i, j + 1) : m0; });
  // 重复
  if ((m = cut(/每个?工作日(?:每天)?|工作日(?:每天)?|周一到周五每天|每周一到周?五/))) r.repeat = 'weekdays';
  else if ((m = cut(/(?:每(?:两|2|隔一)(?:个)?(?:周|星期|礼拜)|隔周|每隔一周)的?(?:周|星期|礼拜)?([一二三四五六日天])/))) { r.repeat = 'biweekly'; r.days = [WD_MAP[m[1]]]; }
  else if ((m = cut(new RegExp(`每个?月(?:的)?(${NUM})(?:号|日)((?:[、和及]${NUM}(?:号|日))*)`)))) { r.repeat = 'monthly'; on(nextMonthDay(ref, cn2n(m[1]))); if (m[2]) r.also = m[2].match(new RegExp(NUM, 'g')).map(x => nextMonthDay(ref, cn2n(x))); }
  else if ((m = cut(new RegExp(`每年(?:的)?(${NUM})月(${NUM})(?:号|日)?`)))) { r.repeat = 'yearly'; on(nextYearDay(ref, cn2n(m[1]), cn2n(m[2]))); }
  else if ((m = cut(/每(天|日)|天天/))) r.repeat = 'daily';
  else if ((m = cut(/每个?(周末)/))) { r.repeat = 'weekly'; r.days = [6, 0]; }
  else if ((m = cut(/每个?(周|星期|礼拜)([一二三四五六日天、和及与]+)/))) { r.repeat = 'weekly'; r.days = [...new Set([...m[2]].map(ch => WD_MAP[ch]).filter(x => x != null))]; }
  // 截止：周五之前、月底前
  const dl = !!(m = cut(/(之前|以前|前(?=[交发把完提写做搞弄]|$)|截止)/));
  // 相对时间：半小时后、20 分钟后、三天后
  if ((m = cut(new RegExp(`(?:再过|过)?(${DUR})(?:以后|之后|后)`)))) {
    const n = durMin(m[1]);
    if (n >= 1440 && n % 1440 === 0) on(addDays(ref, n / 1440));
    else { const d = new Date(Date.now() + n * 60000); on(ymd(d)); r.time = fmt(d.getHours() * 60 + d.getMinutes()); if (!r.rset) r.remind = 0; }
  }
  // 日期
  if (!r.said) {
    const D = `(${NUM})月(${NUM})(?:日|号)?`;
    const Y = '(?:(\\d{4}|明|今|后)年)?', yr = (d, y) => { if (!y) return d; const b = base.getFullYear(); return (/\d/.test(y) ? y : b + { 今: 0, 明: 1, 后: 2 }[y]) + d.slice(4); };
    if ((m = cut(/大后天/))) on(addDays(ref, 3));
    else if ((m = cut(/后天/))) on(addDays(ref, 2));
    else if ((m = cut(/前天|昨天/))) on(addDays(ref, m[0] === '昨天' ? -1 : -2));
    else if ((m = cut(/(下个?|这个?|本)?周末/))) { const sat = addDays(mondayOf(ref), 5); on(/^下/.test(m[0]) ? addDays(sat, 7) : sat < ref ? ref : sat); }
    else if ((m = cut(/(?:周|星期|礼拜)([一二三四五六日天])((?:[、和及]?(?:周|星期|礼拜)[一二三四五六日天])+)/))) { const f = ch => { const d = addDays(mondayOf(ref), (WD_MAP[ch] + 6) % 7); return d < ref ? addDays(d, 7) : d; }; on(f(m[1])); r.also = m[2].match(/[一二三四五六日天]/g).map(f); }
    else if ((m = cut(new RegExp(`(下|这|本)个?月(?:的)?(${NUM})(?:号|日)`)))) { const x = new Date(base.getFullYear(), base.getMonth() + (m[1] === '下' ? 1 : 0), cn2n(m[2])); on(ymd(x)); }
    else if ((m = cut(/明天|明早|明晚|明儿/))) { on(addDays(ref, 1)); ctx.half = /晚/.test(m[0]) ? '晚上' : /早/.test(m[0]) ? '早上' : null; }
    else if ((m = cut(/今天|今早|今晚|今儿/))) { on(ref); ctx.half = /晚/.test(m[0]) ? '晚上' : /早/.test(m[0]) ? '早上' : null; }
    else if ((m = cut(/(下下|下个?|这个?|本)?(周|星期|礼拜)([一二三四五六日天])/))) {
      const off = (WD_MAP[m[3]] + 6) % 7; let d = addDays(mondayOf(ref), off);
      if (m[1] && m[1].startsWith('下下')) d = addDays(d, 14); else if (m[1] && m[1].startsWith('下')) d = addDays(d, 7); else if (!m[1] && d < ref) d = addDays(d, 7);
      on(d);
    } else if ((m = cut(new RegExp(`${D}(?:到|至|-|~|—)(?:(${NUM})月)?(${NUM})(?:日|号)`)))) {
      on(nextYearDay(ref, cn2n(m[1]), cn2n(m[2]))); const y = parse(r.date).getFullYear(); let e = ymd(new Date(y, (m[3] ? cn2n(m[3]) : cn2n(m[1])) - 1, cn2n(m[4]))); if (e < r.date) e = ymd(new Date(y + 1, (m[3] ? cn2n(m[3]) : cn2n(m[1])) - 1, cn2n(m[4]))); r.dateEnd = e;
    } else if ((m = cut(new RegExp(`(${NUM})(?:号|日)(?:到|至|-|~|—)(${NUM})(?:日|号)`)))) { on(nextMonthDay(ref, cn2n(m[1]))); r.dateEnd = nextMonthDay(r.date, cn2n(m[2])); }
    else if ((m = cut(new RegExp(Y + D)))) on(yr(nextYearDay(ref, cn2n(m[2]), cn2n(m[3])), m[1]));
    else if ((m = cut(new RegExp(`(${NUM})(?:号|日)${NO_HAO}`)))) on(nextMonthDay(ref, cn2n(m[1])));
    else if ((m = cut(/(下个?)?月底/))) on(ymd(new Date(base.getFullYear(), base.getMonth() + (m[1] ? 2 : 1), 0)));
    else if ((m = cut(new RegExp(`(${Object.keys(FEST).join('|')})(当天|那天)?`)))) on(nextYearDay(ref, ...FEST[m[1]]));
  }
  // 时段和时刻
  let period = null;
  if ((m = cut(/凌晨|半夜|夜里|深夜|早上|早晨|清早|上午|中午|下午|傍晚|晚上|晚间|夜晚/))) period = m[0];
  if (!period && ctx.half) period = ctx.half; ctx.half = null;
  const TIME = `(${NUM})\\s*(?:[:：](\\d{2})|点(?:钟|整)?\\s*(半|一刻|三刻|多|(?:${NUM})分?)?)`;
  let shift = 0; const hm = (hs, mm, tail, per, after) => { const h = clock(hs, mm, tail, per, ctx, r, after); if (h.next) shift = 1; return h.t; };
  if (!r.time && (m = cut(new RegExp(`${TIME}\\s*(?:到|至|-|~|—|－)\\s*(?:(凌晨|早上|上午|中午|下午|傍晚|晚上))?\\s*${TIME}`)))) {
    r.time = hm(m[1], m[2], m[3], period); const s = shift; r.end = hm(m[5], m[6], m[7], m[4] || period, mins(r.time)); shift = s;
  } else if (!r.time && (m = cut(new RegExp(TIME)))) r.time = hm(m[1], m[2], m[3], period);
  if (!r.time && period && !/凌晨|半夜|夜里|深夜/.test(period)) r.note = period; // 只说了“下午”：不猜具体时间
  if (remindAt && r.time) { const k = remindAt.match(new RegExp('^' + TIME + '$')); if (k) { let a = mins(clock(k[1], k[2], k[3], period, { text: '', last: null, ref }, {}).t); const s = mins(r.time); if (a > s && a - 720 <= s && a >= 720) a -= 720; if (a <= s) setR(s - a); } }
  // 事项
  let t = rest.replace(/\s+/g, '').replace(/^[的在是,，、]+(?=.)/, x => (x === '在' ? x : ''));
  for (let k = 0; k < 4; k++) t = t.replace(/^(我们|我|要|得|需要|有个|有一个|有场|有|再|就|还(?![信款钱书贷花车房债])|准备|打算|开始|记得|帮我|给我|加个|加一个|安排|把)(?=.)/, '');
  t = t.replace(/(改到|挪到|推迟到|提前到|改成)$/, '').replace(/(了|吧|啊|呢|哦|一下)+$/, '').replace(/^(的|个)/, '');
  const FIX = { 会: '开会', 课: '上课', 饭: '吃饭', 球: '打球', 干什么: '', 做什么: '', 干嘛: '', 什么: '' };
  if (FIX[t] != null) t = FIX[t];
  r.title = t;
  if (!r.title && !r.time && !r.said && r.repeat === 'once') return r.rset || r.level != null ? { onlyRemind: r.rset ? r.remind : null, level: r.level } : null;
  if (!r.time && !r.said && !ctx.date && r.repeat === 'once' && r.rset && r.remind === 0) { r.time = fmt(Math.min(1410, Math.ceil((ctx.now + 30) / 30) * 30)); r.note = '未说时间，暂定'; } // “提醒我买药”：给一个能响的时间，确认时可改
  if (r.said) ctx.date = r.date; else r.date = ctx.date || ctx.def;
  if (shift) r.date = addDays(r.date, 1); // “今晚12点”“今晚1点”是第二天凌晨
  else if (!r.said && !ctx.date && r.repeat === 'once' && r.time && r.date === ref && mins(r.time) < ctx.now) r.date = addDays(ref, 1); // 没说哪天，而这个时间今天已经过了
  if (['weekly', 'biweekly'].includes(r.repeat)) { let d = r.date; for (let k = 0; k < 7 && !r.days.includes(parse(d).getDay()); k++) d = addDays(d, 1); r.date = d; }
  if (dl && r.said) { r.kind = 'deadline'; r.note = [r.note, '截止'].filter(Boolean).join('，'); if (!r.rset && !r.time) r.remind = 1440; }
  if (r.approx) r.note = (r.note ? r.note + '，' : '') + '说的是“' + c.match(new RegExp(`${NUM}点多`))?.[0] + '”，先按一刻记';
  return r;
}
function nextYearDay(ref, mo, dd) { const y = parse(ref).getFullYear(); const d = ymd(new Date(y, mo - 1, dd)); return diffDays(d, ref) > 1 ? ymd(new Date(y + 1, mo - 1, dd)) : d; }
function nextMonthDay(ref, dd) { const b = parse(ref); for (let k = 0; k < 3; k++) { const x = new Date(b.getFullYear(), b.getMonth() + k, dd); if (x.getDate() === dd && ymd(x) >= ref) return ymd(x); } return ref; }
/* 返回时刻；next 表示说的是第二天凌晨 */
function clock(hs, mm, tail, period, ctx, r, after) {
  let h = cn2n(hs), mi = 0, next = false;
  if (mm) mi = +mm; else if (tail === '半') mi = 30; else if (tail === '一刻') mi = 15; else if (tail === '三刻') mi = 45; else if (tail === '多') { mi = 15; r.approx = true; }
  else if (tail) mi = cn2n(tail.replace('分', '')) || 0;
  const P = period || '';
  if (/下午|傍晚/.test(P)) { if (h < 12) h += 12; }
  else if (PER_PM.test(P)) { if (h === 12 || h === 0 || h <= 4) { h %= 12; next = true; } else if (h < 12) h += 12; }
  else if (PER_NIGHT.test(P)) { if (h >= 8 && h < 12) h += 12; else { h %= 12; next = !(r.said && r.date > ctx.ref); } }
  else if (/中午/.test(P)) { if (h <= 3) h += 12; }
  else if (PER_AM.test(P)) { if (h === 12) h = 0; }
  else {
    const prev = after != null ? after : ctx.last;
    if (h < 12 && prev != null && h * 60 + mi < prev && (h + 12) * 60 + mi > prev) h += 12; // 承接前一个时间，比如“下午3点开会，5点吃饭”
    else if (h >= 1 && h <= 6 && !/起床|早饭|早餐|跑步|晨/.test(ctx.text || '')) h += 12; // 没说上午下午时，1–6 点多半是下午
  }
  if (h >= 24) { h -= 24; next = true; }
  const t = h * 60 + mi; ctx.last = next ? null : t; return { t: fmt(t), next };
}
