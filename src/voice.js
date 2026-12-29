// 语音：点一下开始、再点完成；按住说、松手完成。按住时滑到左上取消，滑到右上只转文字。
const Rec = { on: false, mode: '', at: '', t0: 0, tick: null, done: null, web: null, text: '', path: '' };
const MIC_REASON = () => ({ downloading: '语音模型正在下载', loading: '语音模型正在加载', importing: '语音模型正在导入' }[Voice.state] || '请先在 计划 → 设置 → 离线语音 下载模型');
async function recStart(mode, done) {
  if (Rec.on) return; Object.assign(Rec, { on: true, mode, at: '', t0: Date.now(), done, text: '', web: null }); document.body.classList.add('rec'); N.buzz(20);
  if (Voice.state === 'ready') {
    const r = await N.P('Speech').start().catch(e => ({ err: (e && e.message) || '无法录音' }));
    if (r && (r.err || r.granted)) { recClose(); toast(r.err || '麦克风已允许，请重新开始'); return; }
    if (!Rec.on) { N.P('Speech').cancel().catch(() => {}); return; } // 还没录上就已经松手
  } else if (Voice.state === 'web') {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition, w = Rec.web = new R(); w.lang = 'zh-CN'; w.continuous = true; w.interimResults = true;
    w.onresult = e => { Rec.text = [...e.results].map(x => x[0].transcript).join(''); }; try { w.start(); } catch (e) {}
  } else { recClose(); toast(MIC_REASON()); return; }
  recDraw(); Rec.tick = setInterval(() => { const s = Math.floor((Date.now() - Rec.t0) / 1000), el = $('#recT'); if (el) el.textContent = `0:${pad2(Math.min(59, s))}`; if (s >= 59) recEnd('go'); }, 250);
}
function recClose() { clearInterval(Rec.tick); Rec.on = false; document.body.classList.remove('rec'); const el = $('#rec'); if (el) el.remove(); }
/* how：go 识别并归类，text 只转文字，cancel 取消 */
async function recEnd(how) {
  if (!Rec.on) return; const short = Date.now() - Rec.t0 < 500, done = Rec.done, web = Rec.web; recClose();
  if (how === 'cancel' || short) { if (web) web.abort(); else if (Voice.state === 'ready') await N.P('Speech').cancel().catch(() => {}); if (how !== 'cancel') toast('说话时间太短'); return; }
  let text = ''; const b = document.createElement('div'); b.className = 'toast'; b.id = 'recBusy'; b.textContent = '正在识别'; document.body.appendChild(b);
  try { if (web) { await new Promise(r => { web.onend = r; web.stop(); setTimeout(r, 1500); }); text = Rec.text; } else { const r = await N.P('Speech').stop(); text = (r && r.text) || ''; Rec.path = (r && r.path) || ''; } } catch (e) { toast((e && e.message) || '识别失败'); b.remove(); return; }
  b.remove(); text = text.replace(/[。.]$/, ''); if (!text) { toast('没有听清，请再说一次'); return; } done(text, how);
}
const BARS = [10, 18, 30, 22, 40, 28, 48, 34, 20, 42, 26, 38, 16, 46, 24, 36, 14, 30, 20, 12].map((h, i) => `<i style="height:${h}px;animation-delay:${i * 60 % 500}ms"></i>`).join('');
function recDraw() {
  let el = $('#rec'); if (!el) { el = document.createElement('div'); el.id = 'rec'; document.body.appendChild(el); } el.className = Rec.mode;
  el.innerHTML = Rec.mode === 'tap'
    ? `<div class="rec-bg"></div><div class="rec-card" role="dialog" aria-label="正在录音"><div class="spread"><b>正在聆听</b><span id="recT">0:00</span></div><div class="bars">${BARS}</div><div class="rec-btns"><button type="button" data-rec="cancel">${I.x}取消</button><button type="button" class="pri" data-rec="go">${I.ok}完成</button></div></div>`
    : `<div class="rec-bg"></div><div class="rec-bub"><div class="bars">${BARS}</div></div><span id="recT">0:00</span><div class="rec-t l"><span>取消</span><b>${I.x}</b></div><div class="rec-t r"><span>转文字</span><b>文</b></div><div class="rec-pad"><b id="recL">松开识别</b></div>`;
}
function recAt(x, y) {
  const at = y > window.innerHeight - 170 ? '' : x < window.innerWidth / 2 ? 'cancel' : 'text'; if (at === Rec.at) return; Rec.at = at; N.buzz(12);
  const el = $('#rec'); if (el) { el.dataset.at = at; $('#recL').textContent = { cancel: '松开取消', text: '松开转文字' }[at] || '松开识别'; }
}
document.addEventListener('click', e => { const b = e.target.closest('[data-rec]'); if (b) recEnd(b.dataset.rec); });

/* 输入框里的麦克风和悬浮按钮共用一套手势 */
let mp = null;
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('[data-mic],#fab'); if (!el || Rec.on) return; e.preventDefault(); const fab = el.id === 'fab';
  mp = { el, fab, id: e.pointerId, x: e.clientX, y: e.clientY, hold: false, drag: false, t: setTimeout(() => { if (mp && !mp.drag) { mp.hold = true; recStart('hold', micDone(el)); } }, 260) }; try { el.setPointerCapture(e.pointerId); } catch (x) {}
});
document.addEventListener('pointermove', e => {
  if (!mp || e.pointerId !== mp.id) return; if (mp.hold) { recAt(e.clientX, e.clientY); return; }
  if (mp.fab && (mp.drag || Math.hypot(e.clientX - mp.x, e.clientY - mp.y) > 10)) { mp.drag = true; clearTimeout(mp.t); mp.el.style.transform = `translate(${e.clientX - mp.x}px, ${e.clientY - mp.y}px)`; }
});
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, e => {
  if (!mp || e.pointerId !== mp.id) return; const m = mp; mp = null; clearTimeout(m.t);
  if (m.drag) {
    m.el.style.transform = ''; const dx = e.clientX - m.x, side = e.clientX < window.innerWidth / 2 ? 'l' : 'r', out = side === 'l' ? -dx : dx; // 往屏幕边缘推一下就收起，只露一小条
    S.settings.fabDock = e.clientX < 22 || e.clientX > window.innerWidth - 22 || (side === (S.settings.fabSide || 'r') && out > 20 && out > Math.abs(e.clientY - m.y)); if (S.settings.fabDock) N.buzz(12);
    S.settings.fabSide = side; S.settings.fabY = Math.round(Math.max(84, Math.min(window.innerHeight - 160, window.innerHeight - e.clientY - 30))); save(); fabDraw(); }
  else if (m.hold) recEnd(t === 'pointercancel' ? 'cancel' : Rec.at || 'go'); else if (t === 'pointerup') { if (m.fab && S.settings.fabDock) { S.settings.fabDock = false; save(); fabDraw(); } else recStart('tap', micDone(m.el)); }
}));
const micDone = el => (text, how) => {
  if (el.id === 'fab') { openVoice(text, how === 'text'); return; }
  const inp = document.getElementById(el.dataset.mic) || el.parentElement.querySelector('input:not([type=hidden]),textarea'); if (!inp) return;
  inp.value = inp.tagName === 'TEXTAREA' && inp.value.trim() ? inp.value.replace(/\s*$/, '\n') + text : text; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
  if (how === 'go' && el.dataset.then) document.querySelector(`[data-act="${el.dataset.then}"]`)?.click();
};
const micBtn = (target, then) => `<button type="button" class="mic" data-mic="${target || ''}" data-then="${then || ''}" aria-label="语音输入">${I.mic}</button>`;
function fabDraw() {
  let b = $('#fab'); if (!b) { b = document.createElement('button'); b.id = 'fab'; b.type = 'button'; b.setAttribute('aria-label', '语音'); b.innerHTML = I.mic; document.body.appendChild(b); }
  b.hidden = S.settings.fab === false || !!modal || !!V.mode || Voice.state === 'none'; b.className = (S.settings.fabSide === 'l' ? 'l' : '') + (S.settings.fabDock ? ' dock' : ''); b.setAttribute('aria-label', S.settings.fabDock ? '展开语音按钮' : '语音'); b.style.bottom = `calc(${S.settings.fabY || 96}px + var(--safe-b))`;
}

/* ---------- 离线归类：一段话里的每件事分到日程、饮食、饮水、身体、备忘 ---------- */
const BODY_RE = /(脖子|颈|肩膀|肩|手肘|肘|手腕|腕|腰|膝盖|膝|脚踝|踝)/, BODY_MAP = { 脖子: '颈', 肩膀: '肩', 手肘: '肘', 手腕: '腕', 膝盖: '膝', 脚踝: '踝' };
const WHEN_RE = /今天|今晚|今早|明天|明早|明晚|后天|周[一二三四五六日天末]|星期|礼拜|每天|每周|每月|\d+[月号]|[一二三四五六七八九十]+[月号]|点|月底|以后|之后|小时后|分钟后|提醒|截止|元旦|国庆/;
function classifyLocal(text) {
  const out = [], ag = [], eat = [], flush = () => { if (!ag.length) return; const rows = parseAgenda(ag.join('，')); const raw = ag.join('，'); rows.forEach(r => { if (r.title || r.time) out.push({ kind: 'event', r, src: rows.length > 1 ? r.title : raw }); }); ag.length = 0; };
  const eatFlush = () => { if (!eat.length) return; const m = estimateMeal(eat.join('，')); const raw = eat.join('，'); m.items.forEach(it => out.push({ kind: 'food', meal: m.meal, r: foodRow(it), src: m.items.length > 1 ? it.name : raw })); if (m.water) out.push({ kind: 'water', ml: m.water, src: raw }); eat.length = 0; };
  normSay(text).split(/[，。；;！!？?\n]|然后|另外|还有就是/).map(x => x.trim()).filter(Boolean).forEach(c => {
    if (/^(帮我)?(记住|记一下|记下来|备忘)[:：]?/.test(c)) { flush(); const t = c.replace(/^(帮我)?(记住|记一下|记下来|备忘)[:：]?/, ''); if (t) out.push({ kind: 'mem', tier: 'core', text: t }); return; }
    if (/疼|痛|酸|不舒服|扭到|扭了|拉伤|发麻/.test(c) && BODY_RE.test(c) && !(WHEN_RE.test(c) && /去|看|约|诊|医院|复查|按摩|提醒/.test(c))) { flush(); const p = c.match(BODY_RE)[1]; out.push({ kind: 'body', part: BODY_MAP[p] || p, note: c }); return; }
    if ((/吃了|喝了|喝掉|吃完/.test(c) || (/吃的|喝的|早餐|午餐|晚餐|早饭|午饭|晚饭|加餐/.test(c) && !/点|提醒|约|和.+一起/.test(c)) || (eat.length && !WHEN_RE.test(c) && !estimateOne(c).unknown)) && !/明|后天|要吃|去吃/.test(c)) { flush(); eat.push(c); return; }
    eatFlush();
    if (WHEN_RE.test(c) || ag.length) { ag.push(c); return; }
    const w = waterMl(c); if (w) { out.push({ kind: 'water', ml: w, src: c }); return; }
    out.push({ kind: 'mem', tier: /喜欢|讨厌|不吃|过敏|生日|住在|属于/.test(c) ? 'core' : 'daily', text: c });
  });
  flush(); eatFlush(); return out;
}
const KIND = { event: ['日程', 'cal'], food: ['饮食', 'bowl'], water: ['饮水', 'drop'], mem: ['备忘', 'mem'], body: ['身体', 'pulse'] };
const rowTitle = x => x.kind === 'event' ? x.r.title || '日程' : x.kind === 'food' ? x.r.name : x.kind === 'water' ? `${x.ml} ml` : x.kind === 'body' ? (x.part === '其他' ? '身体不适' : `${x.part}部不适`) : x.text || '备忘';
/* 分错了可以自己改类别：用这一项的原话按新类别重新填一遍 */
function toKind(x, kind) {
  const src = ((x.kind === 'mem' ? x.text : x.kind === 'body' ? x.note : x.src || (x.kind === 'water' ? `喝水 ${x.ml} ml` : rowTitle(x))) || '').trim(); // 备忘和身体的文字可能刚改过，以现在的为准
  if (kind === 'event') { const r = (src && parseAgenda(src)[0]) || { date: today(), time: '', end: '', repeat: 'once', days: [], remind: 10, note: '' }; r.title = r.title || src; return { kind, r, src }; }
  if (kind === 'food') { 
    const bare = src.replace(/(大?[前昨今明后]天|今晚|昨晚|今早|明早|明晚|凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)/g, ' ').replace(/(\d{1,2}|[一二三四五六七八九十两]{1,3})\s*点(钟|半|\s*(\d{1,2}|[一二三四五六七八九十]{1,3})\s*分?)?|\d{1,2}[:：]\d{2}/g, ' ').trim(); // “中午十二点”不是食物
    const m = bare ? estimateMeal(bare) : { items: [] }, meal = mealOf(src), got = m.items.filter(it => !it.unknown);
    const rows = got.map(it => ({ kind, meal, r: foodRow(it), src: got.length > 1 ? it.name : src })); if (m.water) rows.push({ kind: 'water', ml: m.water, src });
    return rows.length ? rows : { kind, meal, r: { name: bare || src, g: null, kcal: '', p: '', unknown: true }, src };
  }
  if (kind === 'water') return { kind, ml: waterMl(src) || 250, src };
  if (kind === 'body') { const p = (src.match(BODY_RE) || [])[1]; return { kind, part: BODY_MAP[p] || p || '其他', note: src, src }; }
  return { kind: 'mem', tier: 'daily', text: src, src };
}
const rowSub = x => x.kind === 'event' ? [x.r.repeat === 'once' ? cnDate(x.r.date) : repeatText(x.r), x.r.time ? x.r.time + (x.r.end ? '–' + x.r.end : '') : '全天', remindName(+x.r.remind)].join(' · ') : x.kind === 'food' ? (x.r.unknown ? '食物库中没有，请填写热量' : `${MEAL_NAME[x.meal]} · 约 ${x.r.kcal} 千卡`) : x.kind === 'water' ? '计入今日饮水' : x.kind === 'mem' ? `${TIERS[x.tier]}记忆` : x.note;
function openVoice(text, plain) { modal = { kind: 'voice', text, plain, rows: plain ? [] : classifyLocal(text), open: -1 }; drawModal(); }
function voiceHtml() {
  const M = modal; const ed = (x, k) => x.kind === 'event' ? eventFields(x.r, k)
    : x.kind === 'food' ? `<div class="tin"><input type="text" data-vr="${k}" data-f="name" value="${esc(x.r.name)}" placeholder="食物名称" aria-label="食物名称"></div><div class="seg2">${['b', 'l', 'd', 's'].map(m => `<button class="chip ${x.meal === m ? 'on' : ''}" data-act="vMeal" data-r="${k}" data-k="${m}">${MEAL_NAME[m]}</button>`).join('')}</div><div class="ag-grid three"><label>克数<input type="number" inputmode="numeric" data-vr="${k}" data-f="g" value="${x.r.g ?? ''}"></label><label>千卡<input type="number" inputmode="numeric" data-vr="${k}" data-f="kcal" value="${x.r.kcal}"></label><label>蛋白 g<input type="number" inputmode="decimal" data-vr="${k}" data-f="p" value="${x.r.p}"></label></div>`
    : x.kind === 'water' ? `<div class="ag-grid"><label>毫升<input type="number" inputmode="numeric" data-vr="${k}" data-f="ml" value="${x.ml}"></label></div>`
    : x.kind === 'mem' ? `<div class="seg2">${Object.keys(TIERS).filter(t => t !== 'stage').map(t => `<button class="chip ${x.tier === t ? 'on' : ''}" data-act="vTier" data-r="${k}" data-k="${t}">${TIERS[t]}</button>`).join('')}</div><textarea class="ta" rows="2" data-vr="${k}" data-f="text">${esc(x.text)}</textarea>`
    : `<div class="seg2">${DISCOMFORT_PARTS.map(p => `<button class="chip ${x.part === p ? 'on' : ''}" data-act="vPart" data-r="${k}" data-k="${p}">${p}</button>`).join('')}</div><textarea class="ta" rows="2" data-vr="${k}" data-f="note">${esc(x.note)}</textarea>`;
  return `<div class="overlay" data-act="closeModal"><div class="panel tall" data-stop><div class="spread"><b>${M.plain ? '转文字' : '识别结果'}</b><button class="btn ghost small" data-act="closeModal">取消</button></div>
    <div class="vsrc"><small>原话</small><textarea id="vText" rows="${M.plain ? 5 : 2}">${esc(M.text)}</textarea><div class="row wrap">${Rec.path ? `<button class="btn ghost small ib" data-act="vPlay">${I.play}播放录音</button>` : ''}<button class="btn ghost small ib" data-act="vAgain">${I.mic}重录</button>${M.plain ? `<button class="btn ghost small ib" data-act="vCopy">${I.copy}复制</button>` : ''}<button class="btn ${M.plain ? 'go' : 'ghost'} small ib" data-act="vParse">${I.rep}${M.plain ? '识别并归类' : '重新识别'}</button></div></div>
    ${M.rows.map((x, k) => `<div class="vrow ${M.open === k ? 'open' : ''}"><div class="vh"><button class="vmain" data-act="vOpen" data-r="${k}"><i>${I[KIND[x.kind][1]]}</i><span><small>${KIND[x.kind][0]}</small><b>${esc(rowTitle(x))}</b><em>${esc(rowSub(x))}</em></span></button><button class="vx" data-act="vRm" data-r="${k}" aria-label="移除">${I.x}</button></div>${M.open === k ? `<div class="ved"><div class="kinds" role="radiogroup" aria-label="类别">${Object.keys(KIND).map(n => `<button class="${x.kind === n ? 'on' : ''}" role="radio" aria-checked="${x.kind === n}" data-act="vKind" data-r="${k}" data-k="${n}">${I[KIND[n][1]]}<span>${KIND[n][0]}</span></button>`).join('')}</div>${ed(x, k)}</div>` : ''}</div>`).join('')}
    ${!M.rows.length && !M.plain ? '<p class="muted">没有识别到内容。可以修改原话后重新识别，或手动添加。</p>' : ''}
    ${M.plain ? '' : `<button class="btn ghost small" style="margin-top:10px" data-act="vAdd">${M.rows.length ? '添加一项' : '手动添加'}</button>`}
    ${M.rows.length ? `<button class="btn go block" style="margin-top:12px" data-act="vSave">${M.rows.length > 1 ? `全部保存（${M.rows.length}）` : '保存'}</button>` : ''}</div></div>`;
}
async function voiceSave() {
  const M = modal, rows = M.rows; if (M.busy) return; const bad = rows.find(x => x.kind === 'event' && !x.r.title && !x.r.time); if (bad) { toast('请填写事项'); return; }
  if (rows.some(x => x.kind === 'food' && !String(x.r.name || '').trim())) { toast('请填写食物名称'); return; }
  if (rows.some(x => x.kind === 'water' && !(+x.ml > 0))) { toast('请填写饮水量'); return; }
  const blank = rows.filter(x => (x.kind === 'mem' && !x.text.trim()) || (x.kind === 'body' && !x.note.trim() && x.part === '其他')); if (blank.length) M.rows = rows.filter(x => !blank.includes(x)); if (blank.length && !M.rows.length) { drawModal(); toast('没有可保存的内容'); return; } if (blank.length) return voiceSave();
  const mems = rows.filter(x => x.kind === 'mem'); if (mems.length && !DB.ok) { toast('数据库没有打开，备忘暂时无法保存'); return; }
  M.busy = true; // 备忘要写数据库，先写它；写不进去就整体不存，可以重试
  try { while (mems.length) { const x = mems[0]; if (x.text.trim()) await Mem.add({ tier: x.tier, text: x.text, source: '语音' }); mems.shift(); x.saved = true; } } catch (e) { M.rows = rows.filter(x => !x.saved); M.busy = false; drawModal(); throw e; }
  let day = null; const l = logOf(today(), true);
  rows.forEach(x => {
    if (x.kind === 'event') { S.agenda.push(evOf(x.r)); day = day || x.r.date; }
    else if (x.kind === 'food') (l.food = l.food || []).push({ id: uid(), meal: x.meal, name: x.r.name, g: x.r.g ? Math.round(+x.r.g) : null, kcal: Math.round(+x.r.kcal || 0), p: Math.round((+x.r.p || 0) * 10) / 10 });
    else if (x.kind === 'water') { l.water = (l.water || 0) + +x.ml; (l.waterLog = l.waterLog || []).push(+x.ml); }
    else if (x.kind === 'body') (l.discomfort = l.discomfort || []).push({ part: DISCOMFORT_PARTS.includes(x.part) ? x.part : '其他', level: 1, note: x.note, t: Date.now() });
  });
  if (DB.ok) Mem.say('user', M.text, 'voice', { offline: true, saved: rows.map(x => x.kind) }).catch(() => {}); // 原话留底，联网后供 Eva 复查
  modal = null; drawModal(); save(); if (day) { scheduleAgenda(); if (V.tab === 'agenda') V.agDate = day === today() ? null : day; } render(); toast(`已保存 ${rows.length} 项`);
}
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return; const M = modal, k = +el.dataset.r;
  switch (el.dataset.act) {
    case 'vOpen': M.text = $('#vText').value; M.open = M.open === k ? -1 : k; drawModal(); break;
    case 'vRm': M.text = $('#vText').value; M.rows.splice(k, 1); M.open = -1; drawModal(); break;
    case 'vKind': M.text = $('#vText').value; if (M.rows[k].kind !== el.dataset.k) M.rows.splice(k, 1, ...[].concat(toKind(M.rows[k], el.dataset.k))); drawModal(); break;
    case 'vMeal': M.rows[k].meal = el.dataset.k; drawModal(); break;
    case 'vPart': M.rows[k].part = el.dataset.k; drawModal(); break;
    case 'vAdd': M.text = $('#vText').value.trim(); M.rows.push(toKind({ src: M.rows.length ? ' ' : M.text }, 'mem')); M.open = M.rows.length - 1; drawModal(); break;
    case 'vTier': M.rows[k].tier = el.dataset.k; drawModal(); break;
    case 'vParse': { const t = $('#vText').value.trim(); if (t) openVoice(t); break; }
    case 'vAgain': modal = null; drawModal(); recStart('tap', t => openVoice(t, M.plain)); break;
    case 'vCopy': copyText($('#vText').value); break;
    case 'vPlay': try { new Audio(window.Capacitor.convertFileSrc(Rec.path) + '?t=' + Date.now()).play(); } catch (err) { toast('无法播放'); } break;
    case 'vSave': M.text = $('#vText').value.trim(); voiceSave().catch(err => toast(err.message)); break;
    case 'fabToggle': S.settings.fab = S.settings.fab === false; save(); render(); break;
  }
});
document.addEventListener('input', e => { const el = e.target; if (!modal || modal.kind !== 'voice' || el.dataset.vr == null) return; const x = modal.rows[+el.dataset.vr], f = el.dataset.f; if (x.kind !== 'food') { x[f] = el.value; return; } x.r[f] = el.value;
  if (f === 'g' && x.r.kpg != null && +el.value > 0) { x.r.kcal = Math.round(x.r.kpg * el.value); x.r.p = Math.round(x.r.ppg * el.value * 10) / 10; const b = el.closest('.ved'); b.querySelector('[data-f=kcal]').value = x.r.kcal; b.querySelector('[data-f=p]').value = x.r.p; } });
