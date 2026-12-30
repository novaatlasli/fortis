// 自己的控件：日期、时间、重复、提醒的选择，长按菜单，键盘和滑动
Object.assign(I, {
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  dup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h12v12H4zM8 20h12V8M10 7v6M7 10h6"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4.5-1L20 7.5 16.5 4 5 15.5zM14 6.5l3.5 3.5"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9h10v11H9zM5 15V4h10"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  later: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v4l2.5 1.5M20 12a8 8 0 1 1-2.5-5.8M20 3v4h-4"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9zM10 20a2.2 2.2 0 0 0 4 0"/></svg>',
  hide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-2.6 3.2M6.4 7.4C4.2 9 3 12 3 12s4 6 9 6a9 9 0 0 0 3.6-.8"/></svg>',
  rep: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7"/></svg>',
  drop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z"/></svg>',
  pulse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg>',
});
const LEVELS = ['静默', '普通', '强提醒'], LEVEL_TIP = ['仅在通知栏显示', '响铃一次并震动', '全屏显示并持续响铃'];

/* ---------- 选择控件：点一行展开，值放在隐藏的 input 里，沿用原来的 input / change 事件 ---------- */
const PK = {
  text(t, v, o) {
    if (t === 'date') return v ? (parse(v).getFullYear() !== new Date().getFullYear() ? parse(v).getFullYear() + '年' : '') + cnDate(v) : '选择';
    if (t === 'time') return v || o.none || '选择';
    if (t === 'repeat') { const [k, d] = v.split(':'); return d ? repeatText({ repeat: k, days: [...d].map(Number) }) : k === 'once' ? '不重复' : REPEAT_NAME[k]; }
    const [m, l] = v.split(':'); return remindName(+m) + (+m >= 0 && l !== '' && l != null ? ` · ${LEVELS[l]}` : '');
  },
  row(t, label, attrs, v, o) {
    o = o || {}; return `<div class="pkf" data-t="${t}" data-none="${o.none || ''}"><button type="button" class="pkb" data-pk aria-expanded="false"><span>${label}</span><b>${esc(PK.text(t, v, o))}</b></button><div class="pkx" hidden></div><input type="hidden" ${attrs} value="${esc(v)}"></div>`;
  },
};
function pkSet(f, v) {
  const inp = f.querySelector('input[type=hidden]'); if (inp.value === v) return; inp.value = v;
  f.querySelector('.pkb b').textContent = PK.text(f.dataset.t, v, { none: f.dataset.none });
  inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
}
function pkClose(f) { f.classList.remove('open'); f.querySelector('.pkx').hidden = true; f.querySelector('.pkx').innerHTML = ''; f.querySelector('.pkb').setAttribute('aria-expanded', 'false'); }
function pkOpen(f) {
  document.querySelectorAll('.pkf.open').forEach(x => x !== f && pkClose(x)); if (f.classList.contains('open')) { pkClose(f); return; }
  if (document.activeElement) document.activeElement.blur();
  f.classList.add('open'); f.querySelector('.pkb').setAttribute('aria-expanded', 'true'); const box = f.querySelector('.pkx'); box.hidden = false; pkDraw[f.dataset.t](f, box);
  setTimeout(() => box.scrollIntoView({ block: 'nearest' }), 30);
}
const chipRow = (list, cur) => `<div class="row wrap pkc">${list.map(([v, n]) => `<button type="button" class="chip ${String(v) === String(cur) ? 'on' : ''}" data-v="${v}">${n}</button>`).join('')}</div>`;
/* 滚轮：靠系统自带的惯性滚动和吸附，停在哪一格就是哪一格 */
function wheel(box, items, idx, label, cb) {
  const el = document.createElement('div'); el.className = 'wheel'; el.tabIndex = 0; el.setAttribute('role', 'listbox'); el.setAttribute('aria-label', label);
  el.innerHTML = `<i></i>${items.map((t, i) => `<div role="option" class="${i === idx ? 'on' : ''}">${t}</div>`).join('')}<i></i>`; box.appendChild(el); el.scrollTop = idx * 36;
  let cur = idx; const pick = i => { i = Math.max(0, Math.min(items.length - 1, i)); if (i === cur) return; const o = el.children; o[cur + 1].classList.remove('on'); o[i + 1].classList.add('on'); cur = i; cb(i); };
  el.addEventListener('scroll', () => pick(Math.round(el.scrollTop / 36)), { passive: true });
  el.addEventListener('click', e => { const i = [...el.children].indexOf(e.target) - 1; if (i >= 0 && i < items.length) el.scrollTo({ top: i * 36, behavior: 'smooth' }); });
  el.addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); el.scrollTo({ top: (cur + d) * 36 }); } });
}
const pkDraw = {
  date(f, box) {
    const val = () => f.querySelector('input[type=hidden]').value; const b = parse(val() || today()); let y = b.getFullYear(), m = b.getMonth();
    const draw = () => {
      const first = (new Date(y, m, 1).getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate(), cur = val(), td = today();
      box.innerHTML = `<div class="cal-h"><button type="button" data-m="-1" aria-label="上个月">${I.back}</button><b>${y}年${m + 1}月</b><button type="button" data-m="1" aria-label="下个月">${I.back}</button></div><div class="cal"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span>${'<i></i>'.repeat(first)}${[...Array(n)].map((_, i) => { const d = `${y}-${pad2(m + 1)}-${pad2(i + 1)}`; return `<button type="button" data-d="${d}" class="${d === cur ? 'on' : ''} ${d === td ? 'td' : ''}" aria-label="${m + 1}月${i + 1}日">${i + 1}</button>`; }).join('')}</div>`;
    };
    draw(); box.onclick = e => { const a = e.target.closest('[data-m]'), d = e.target.closest('[data-d]'); if (a) { const x = new Date(y, m + +a.dataset.m, 1); y = x.getFullYear(); m = x.getMonth(); draw(); } else if (d) { pkSet(f, d.dataset.d); draw(); } };
  },
  time(f, box) {
    const v = f.querySelector('input[type=hidden]').value, none = f.dataset.none; let [h, m] = (v || fmt(Math.ceil((nowMins() + 1) / 30) * 30)).split(':').map(Number);
    box.innerHTML = none ? chipRow([['', none]], v || '') : ''; const w = document.createElement('div'); w.className = 'wheels'; box.appendChild(w);
    const up = () => { pkSet(f, `${pad2(h)}:${pad2(m)}`); box.querySelector('.chip')?.classList.remove('on'); };
    wheel(w, [...Array(24)].map((_, i) => pad2(i)), h, '时', i => { h = i; up(); }); wheel(w, [...Array(60)].map((_, i) => pad2(i)), m, '分', i => { m = i; up(); });
    box.onclick = e => { const c = e.target.closest('.chip'); if (!c) return; const on = c.classList.toggle('on'); if (on) pkSet(f, ''); else up(); };
  },
  repeat(f, box) {
    const draw = () => {
      const [k, d] = f.querySelector('input[type=hidden]').value.split(':'); const days = [...(d || '')].map(Number);
      box.innerHTML = chipRow(Object.keys(REPEAT_NAME).map(x => [x, x === 'once' ? '不重复' : REPEAT_NAME[x]]), k) + (['weekly', 'biweekly'].includes(k) ? `<div class="wds">${[1, 2, 3, 4, 5, 6, 0].map(x => `<button type="button" class="chip ${days.includes(x) ? 'on' : ''}" data-w="${x}">${'日一二三四五六'[x]}</button>`).join('')}</div>` : '');
      box.onclick = e => { const c = e.target.closest('[data-v]'), w = e.target.closest('[data-w]'); if (!c && !w) return;
        if (c) { const nk = c.dataset.v; pkSet(f, ['weekly', 'biweekly'].includes(nk) ? nk + ':' + (days.length ? days.join('') : parse(f.dataset.ref || today()).getDay()) : nk); }
        else { const x = +w.dataset.w, nd = days.includes(x) ? days.filter(i => i !== x) : days.concat(x); if (nd.length) pkSet(f, k + ':' + nd.join('')); }
        draw(); };
    }; const di = f.parentElement.querySelector('[data-f=date]'); if (di) f.dataset.ref = di.value; draw();
  },
  remind(f, box) {
    const P = [-1, 0, 5, 10, 30, 60, 1440], U = [['分钟', 1], ['小时', 60], ['天', 1440], ['周', 10080]]; const get = () => f.querySelector('input[type=hidden]').value.split(':'); let custom = !P.includes(+get()[0]);
    const draw = () => {
      const [m0, l] = get(), m = +m0; let u = 0; for (let i = 3; i > 0; i--) if (m > 0 && m % U[i][1] === 0) { u = i; break; } let n = Math.max(1, m > 0 ? Math.min(99, Math.round(m / U[u][1])) : 15);
      box.innerHTML = chipRow(P.map(x => [x, x < 1 ? remindName(x) : leadText(x)]).concat([['c', '自定义']]), custom ? 'c' : m);
      if (custom) { const w = document.createElement('div'); w.className = 'wheels'; box.appendChild(w); const up = () => pkSet(f, n * U[u][1] + ':' + get()[1]); wheel(w, [...Array(99)].map((_, i) => String(i + 1)), n - 1, '数量', i => { n = i + 1; up(); }); wheel(w, U.map(x => x[0]), u, '单位', i => { u = i; up(); }); }
      if (m >= 0) { const cur = l === '' || l == null ? levelOf(f.dataset.kind || 'event') : +l; box.insertAdjacentHTML('beforeend', `<div class="lv3">${LEVELS.map((t, i) => `<button type="button" class="${i === cur ? 'on' : ''}" data-l="${i}">${t}</button>`).join('')}</div><p class="muted">${LEVEL_TIP[cur]}</p>`); }
    };
    draw(); box.onclick = e => { const c = e.target.closest('[data-v]'), l = e.target.closest('[data-l]'); if (c) { custom = c.dataset.v === 'c'; if (custom) { if (+get()[0] <= 0) pkSet(f, '15:' + get()[1]); } else pkSet(f, c.dataset.v + ':' + get()[1]); draw(); } else if (l) { pkSet(f, get()[0] + ':' + l.dataset.l); draw(); } };
  },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-pk]'); if (b) pkOpen(b.closest('.pkf')); });

/* ---------- 带撤销的提示 ---------- */
let undoT = null;
function toastUndo(msg, fn) {
  let el = $('#undo'); if (!el) { el = document.createElement('div'); el.id = 'undo'; el.className = 'toast undo'; document.body.appendChild(el); }
  el.innerHTML = `<span>${esc(msg)}</span><button type="button">撤销</button>`; el.hidden = false; el.querySelector('button').onclick = () => { el.hidden = true; fn(); };
  clearTimeout(undoT); undoT = setTimeout(() => { el.hidden = true; }, 5000);
}

/* ---------- 长按菜单 ---------- */
const copyText = t => N.copy(t).then(() => toast('已复制'), () => toast('复制失败'));
const PRESS = {
  ev(id) {
    const ev = S.agenda.find(x => x.id === id); if (!ev) return null; const d = agDate(), once = !ev.repeat || ev.repeat === 'once'; const openPk = t => { editEvent(id); const f = document.querySelector(`#modal .pkf[data-t=${t}]`); if (f) pkOpen(f); }; const old = JSON.stringify(ev), at = S.agenda.indexOf(ev);
    const undo = () => { const o = JSON.parse(old), i = S.agenda.findIndex(x => x.id === id); if (i >= 0) S.agenda[i] = o; else S.agenda.splice(at, 0, o); agChanged(); }; // 只还原这一条
    const go = msg => { agChanged(); toastUndo(msg, undo); };
    return [['编辑', 'edit', () => editEvent(id)],
      once && ev.time && ['推迟 1 小时', 'later', () => { const t = mins(ev.time) + 60; if (ev.end) ev.end = fmt(mins(ev.end) + 60); ev.time = fmt(t); if (t >= 1440) ev.date = addDays(ev.date, 1); go(`已推迟到 ${ev.time}`); }],
      ['重复', 'rep', () => openPk('repeat')],
      once && ['移到明天', 'arrow', () => { const n = addDays(ev.date < today() ? today() : ev.date, 1); if (ev.dateEnd) ev.dateEnd = addDays(ev.dateEnd, diffDays(ev.date, n)); ev.date = n; go(`已移到 ${shortDate(n)}`); }],
      once && ['选择日期', 'cal', () => openPk('date')],
      ['提醒方式', 'bell', () => openPk('remind')],
      !once && ['跳过这一次', 'arrow', () => { (ev.skip = ev.skip || []).push(d); go('已跳过这一次'); }],
      ['复制一项', 'dup', () => { const n = Object.assign(JSON.parse(old), { id: uid() }); if (!once) { n.repeat = 'once'; n.days = []; n.date = d; delete n.skip; } S.agenda.push(n); agChanged(); toastUndo(once ? '已复制一项' : `已复制到 ${shortDate(d)}，不重复`, () => { S.agenda = S.agenda.filter(x => x.id !== n.id); agChanged(); }); }],
      ['复制文字', 'copy', () => copyText([ev.title, cnDate(once ? ev.date : d), ev.time + (ev.end ? '–' + ev.end : ''), ev.note].filter(Boolean).join(' '))],
      [once ? '删除' : '删除全部', 'trash', () => { S.agenda = S.agenda.filter(x => x.id !== id); go('已删除'); }, 1]].filter(Boolean);
  },
  base(id) {
    const d = agDate(), it = dayTimeline(d).items.find(x => x.id === id); if (!it) return null; const l0 = JSON.stringify((S.logs[d] || {}).baseEdit || null);
    const day = ch => { const l = logOf(d, true); l.baseEdit = l.baseEdit || {}; l.baseEdit[id] = Object.assign({}, l.baseEdit[id], ch); agChanged(); };
    const undo = () => { const l = logOf(d, true), o = JSON.parse(l0); if (o) l.baseEdit = o; else delete l.baseEdit; agChanged(); };
    return [['编辑', 'edit', () => openBaseEdit(id)], ['推迟 1 小时', 'later', () => { day({ t: fmt(it.t + 60) }); toastUndo(`已推迟到 ${fmt(it.t + 60)}`, undo); }],
      ['提醒方式', 'bell', () => { openBaseEdit(id); const f = document.querySelector('#modal .pkf[data-t=remind]'); if (f) pkOpen(f); }],
      it.edited && ['恢复默认', 'undo', () => { const b0 = S.baseEdit[id]; delete S.baseEdit[id]; const l = S.logs[d]; if (l && l.baseEdit) delete l.baseEdit[id]; agChanged(); toastUndo('已恢复默认', () => { if (b0) S.baseEdit[id] = b0; undo(); }); }],
      ['跳过这一天', 'arrow', () => { day({ hidden: true }); toastUndo('已跳过这一天', undo); }],
      ['删除', 'trash', () => { const b0 = S.baseEdit[id] && Object.assign({}, S.baseEdit[id]); S.baseEdit[id] = Object.assign({}, b0, { hidden: true }); agChanged(); toastUndo('已删除，可在页面底部恢复', () => { if (b0) S.baseEdit[id] = b0; else delete S.baseEdit[id]; agChanged(); }); }, 1]].filter(Boolean);
  },
  food(id) {
    const l = S.logs[viewDate()], f = l && (l.food || []).find(x => x.id === id); if (!f) return null;
    return [['编辑', 'edit', () => document.querySelector(`[data-act=foodEdit][data-id="${id}"]`).click()], ['再记一份', 'copy', () => { l.food.push(Object.assign({}, f, { id: uid() })); save(); render(); toast('已添加'); }],
      ['删除', 'trash', () => { const k = l.food.indexOf(f); l.food.splice(k, 1); save(); render(); toastUndo('已删除', () => { l.food.splice(k, 0, f); save(); render(); }); }, 1]];
  },
  mem(id, el) { return [['编辑', 'edit', () => el.click()], ['复制', 'copy', () => copyText(el.querySelector('p').textContent)]]; },
};
function agChanged() { save(); scheduleAgenda(); render(); }
function openPress(el) {
  const items = PRESS[el.dataset.press] && PRESS[el.dataset.press](el.dataset.id, el); if (!items) return; if (sw && !sw.busy) swBack(); N.buzz(25);
  const r = el.getBoundingClientRect(), root = document.createElement('div'); root.id = 'press'; root.innerHTML = '<div class="press-bg"></div>';
  const card = el.cloneNode(true); card.removeAttribute('data-act'); card.removeAttribute('data-press'); card.classList.add('press-card'); const hBig = Math.min(r.height, 180);
  const menu = document.createElement('div'); menu.className = 'press-menu'; menu.setAttribute('role', 'menu');
  menu.innerHTML = items.map(([t, ic, , red], i) => `<button type="button" role="menuitem" data-i="${i}" class="${red ? 'red' : ''}">${t}${I[ic]}</button>`).join('');
  const mh = items.length * 49 + 12, vh = window.innerHeight; let top = Math.max(16, Math.min(r.top, vh - hBig - mh - 32));
  card.style.cssText = `top:${top}px;left:${r.left - 6}px;width:${r.width + 12}px;max-height:${hBig + 16}px`; menu.style.cssText = `top:${top + hBig + 26}px;left:${Math.max(12, r.left - 6)}px`;
  const room = vh - (top + hBig + 26) - 12; if (room < Math.min(mh, 200)) menu.style.top = Math.max(12, vh - mh - 12) + 'px'; menu.style.maxHeight = (room < Math.min(mh, 200) ? vh - 24 : room) + 'px'; // 横屏放不下时可以滚动
  root.append(card, menu); document.body.appendChild(root); const close = () => root.remove();
  root.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('[data-i]'); if (b) { close(); items[+b.dataset.i][2](); } else if (Date.now() - t0 > 350) close(); }); const t0 = Date.now();
}
const pressOpen = () => $('#press');
let prT = null, prXY = null, prSkip = false;
document.addEventListener('pointerdown', e => {
  prSkip = false; const el = e.target.closest('[data-press]'); if (!el || e.target.closest('button:not([data-press]),input')) return; prXY = [e.clientX, e.clientY]; clearTimeout(prT);
  prT = setTimeout(() => { prXY = null; prSkip = true; openPress(el); }, 450);
});
document.addEventListener('pointermove', e => { if (prXY && Math.hypot(e.clientX - prXY[0], e.clientY - prXY[1]) > 10) { clearTimeout(prT); prXY = null; } });
['pointerup', 'pointercancel', 'scroll'].forEach(t => document.addEventListener(t, () => { clearTimeout(prT); prXY = null; }, true));
document.addEventListener('click', e => { if (prSkip) { prSkip = false; e.stopPropagation(); e.preventDefault(); } }, true);
/* 系统的“复制、全选”只留给输入框和正文 */
document.addEventListener('contextmenu', e => { if (!e.target.closest('input,textarea,.sel')) e.preventDefault(); });

/* ---------- 键盘 ---------- */
let fullH = window.innerHeight;
const typing = () => { const a = document.activeElement; return !!a && a.matches('input:not([type=hidden]):not([type=file]),textarea') && !a.readOnly; };
function kbCheck() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight; if (!typing()) fullH = Math.max(h, window.innerHeight);
  document.body.classList.toggle('kb', typing() && N.isNative && fullH - h > 120);
}
['focusin', 'focusout'].forEach(t => document.addEventListener(t, () => setTimeout(kbCheck, 60)));
(window.visualViewport || window).addEventListener('resize', kbCheck);
document.addEventListener('click', e => { if (typing() && !e.target.closest('input,textarea,label,[data-mic]')) document.activeElement.blur(); });

/* ---------- 左右滑：日程页换日期，计划、记录页换栏目。只有内容区跟着手指走，旁边是提前画好的上一页、下一页 ---------- */
let sw = null;
const SW = {
  agenda: { to: dir => addDays(agDate(), dir), html: n => agendaDay(n), go: n => { V.agDate = n === today() ? null : n; } },
  plan: { to: dir => subTo(PLAN_SUBS, V.planSub, dir), html: k => planBody(k), go: k => { V.planSub = k; } },
  rec: { to: dir => subTo(REC_SUBS, V.recSub, dir), html: k => recBody(k), go: k => { V.recSub = k; } },
};
const subTo = (list, cur, dir) => { const n = list[list.findIndex(x => x[0] === cur) + dir]; return n ? n[0] : null; };
/* 栏目长短不一：已经往下滚了一段时，旁边那页从看得见的位置开始画，切过去后再把滚动位置收回来，画面不跳 */
const paneOf = (s, dir) => { const n = s.on.to(dir); if (!n) return null; const p = document.createElement('div'); p.className = 'daypane'; p.style.left = `${dir * 100}%`; p.style.top = s.skip + 'px'; p.setAttribute('aria-hidden', 'true'); p.innerHTML = s.on.html(n); return p; };
document.addEventListener('touchstart', e => {
  if (sw && sw.busy) return; if (sw && sw.live) { swBack(); return; } sw = null; if (modal || V.mode || pressOpen() || !SW[V.tab] || e.touches.length !== 1) return;
  const t = e.touches[0], w = window.innerWidth, el = e.target.closest('#day'); if (!el || t.clientX < 24 || t.clientX > w - 24 || e.target.closest('input[type=range],.scrollx')) return;
  sw = { el, on: SW[V.tab], tab: V.tab, x: t.clientX, y: t.clientY, t: Date.now(), live: false, dx: 0 };
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!sw || sw.busy) return; if (e.touches.length !== 1 || pressOpen()) { swBack(); return; } const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
  if (!sw.live) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; } if (Math.abs(dx) < 12) return;
    sw.live = true; sw.x = t.clientX; clearTimeout(prT); prXY = null; sw.skip = V.tab === 'agenda' ? 0 : Math.max(0, Math.round(12 - sw.el.getBoundingClientRect().top)); sw.panes = [-1, 1].map(d => paneOf(sw, d)); sw.panes.forEach(p => p && sw.el.appendChild(p)); return;
  }
  if (e.cancelable) e.preventDefault(); // 已经在横滑，不再带着页面上下动
  sw.dx = Math.max(sw.panes[1] ? -innerWidth : 0, Math.min(sw.panes[0] ? innerWidth : 0, dx)); // 没有可去的日期就不动
  sw.el.style.transform = `translate3d(${sw.dx}px,0,0)`;
}, { passive: false });
const swClean = s => { s.el.style.transform = ''; (s.panes || []).forEach(p => p && p.remove()); if (sw === s) sw = null; };
function swSlide(s, to, then) { // 松手后滑到位；系统关了动画也保留这一小段，它是手势的延续
  s.busy = true; const from = `translate3d(${s.dx}px,0,0)`, end = `translate3d(${to}px,0,0)`, d = Math.min(220, Math.max(90, Math.abs(to - s.dx) * .55)); let done = false; const fin = () => { if (done) return; done = true; swClean(s); if (then) then(); };
  s.el.style.transform = end; const an = s.el.animate([{ transform: from }, { transform: end }], { duration: d, easing: 'cubic-bezier(.2,.7,.3,1)' }); an.onfinish = fin; an.oncancel = fin; setTimeout(fin, d + 120);
}
function swBack() { const s = sw; if (!s || !s.live) { sw = null; return; } swSlide(s, 0); }
document.addEventListener('touchend', () => {
  const s = sw; if (!s || s.busy) return; if (!s.live) { sw = null; return; }
  const dir = s.dx < 0 ? 1 : -1, v = Math.abs(s.dx) / Math.max(1, Date.now() - s.t), n = s.dx && s.on.to(dir);
  if (!n || !(Math.abs(s.dx) > innerWidth * .28 || (v > .4 && Math.abs(s.dx) > 32))) { swBack(); return; }
  swSlide(s, -dir * s.el.offsetWidth, () => { if (V.tab !== s.tab) return; const y = scrollY - s.skip; s.on.go(n); render(); if (s.skip) scrollTo(0, y); });
});
document.addEventListener('touchcancel', () => { if (sw && !sw.busy) swBack(); });
