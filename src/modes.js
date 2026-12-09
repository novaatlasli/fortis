// 首页分区、学习模式、训练引导、跟练、秒表、喝水、睡眠、不适、每周回顾
const FOLLOW = {
  morning: { name: '早晨激活', key: 'morning', steps: [
    { n: '缩下巴', d: '下巴水平往后收，像做双下巴，停 1 秒放开', sec: 30 },
    { n: '颈部活动', d: '低头抬头、左右侧屈、左右转头，到不疼的最大范围', sec: 60 },
    { n: '颈部等长对抗', d: '前、后、左、右各 2 × 10 秒，30%–50% 的力', sec: 80, neck1: true },
    { n: '猫牛式', d: '四点跪，吸气塌腰抬头，呼气拱背低头，跟着呼吸慢慢做', sec: 40 },
    { n: '髋屈肌拉伸（左）', d: '左膝跪地成弓步，收紧臀部，骨盆往后卷', sec: 30 },
    { n: '髋屈肌拉伸（右）', d: '换右膝跪地', sec: 30 },
    { n: '弹力带拉开', d: '手臂伸直在胸前，向两侧拉开到带子碰胸；没有带子就做靠墙天使', sec: 40 },
    { n: '臀桥', d: '仰卧屈膝，臀部发力顶起，顶点停 2 秒，做 15 次', sec: 45 },
    { n: '侧卧开书（左侧躺）', d: '双手前伸合拢，上面的手像翻书一样打开到身后', sec: 35 },
    { n: '侧卧开书（右侧躺）', d: '换另一侧', sec: 35 },
  ] },
  evening: { name: '睡前拉伸', key: 'evening', steps: [
    { n: '桥式静止', d: '用桥主线当前一式的顶端姿势停住', sec: 30 },
    { n: '休息', d: '放松，准备第二组', sec: 15, rest: true },
    { n: '桥式静止', d: '第二组', sec: 30 },
    { n: 'L 形静止', d: '坐地，双手撑在髋两侧把屁股撑离地面，先屈膝版', sec: 20 },
    { n: '休息', d: '放松', sec: 15, rest: true },
    { n: 'L 形静止', d: '第二组', sec: 20 },
    { n: '扭转静止（左）', d: '坐姿，右腿屈膝跨到左腿外侧，身体转向右，左肘抵住右膝外侧', sec: 30 },
    { n: '扭转静止（右）', d: '换边', sec: 30 },
    { n: '髋屈肌拉伸（左）', d: '弓步，后膝着地，骨盆往后卷', sec: 30 },
    { n: '髋屈肌拉伸（右）', d: '换边', sec: 30 },
    { n: '门框胸肌拉伸（左）', d: '左小臂贴门框，身体向前迈半步', sec: 30 },
    { n: '门框胸肌拉伸（右）', d: '换右边', sec: 30 },
    { n: '大腿后侧拉伸', d: '坐姿，腿伸直，上身慢慢前倾', sec: 30, ball: 60 },
    { n: '小腿拉伸', d: '双手扶墙，后腿伸直脚跟踩地往前压，两侧各一半时间', sec: 30, ball: 60 },
    { n: '腹式呼吸', d: '躺下，吸气 4 秒、呼气 6 秒', sec: 60 },
  ] },
};
const DISCOMFORT_PARTS = ['颈', '肩', '肘', '腕', '腰', '膝', '踝', '其他'];
const DISCOMFORT_ADVICE = {
  '颈': '停颈部训练和倒立系列，按颈部分级的规则退回上一级。手臂发麻、刺痛或放射痛立刻去医院。',
  '肩': '停倒立系列和双杠臂屈伸，娱乐局只打双打。两周没好转去看医生。',
  '肘': '引体每组少做 1 个，停离心引体，握力悬垂缩短时间。',
  '腕': '俯卧撑改成握拳做，或用俯卧撑架。',
  '腰': '停桥主线和单腿罗马尼亚硬拉，举腿退回平卧版。',
  '膝': '深蹲和分腿蹲减小深度，停爆发跳。',
  '踝': '停爆发跳和跳绳，娱乐局先不打。',
  '其他': '相关的动作退回上一式；关节尖锐疼痛的话当天停掉。',
};

/* ---------- 首页分区 ---------- */
function tiles() {
  const s = today(); const lg = S.logs[s] || {}; const type = typeOf(s); const st = S.study;
  const water = lg.water || 0; const wGoal = waterGoal(s);
  const h = new Date().getHours();
  const sleepBtn = S.sleepStart ? `<button class="btn ghost block" data-act="wakeUp">起床了（${esc(sleptText())}）</button>`
    : (h >= 20 || h < 3) ? `<button class="btn ghost block" data-act="goSleep">去睡了</button>` : '';
  const T = (act, title, sub, extra) => `<button class="tile" data-act="${act}"${extra || ''}><span class="tile-t">${title}</span><span class="tile-s">${sub}</span></button>`;
  return `<section class="tiles">
    ${T('studyOpen', '学习', st && st.running ? `专注中 ${studyElapsedText()}` : `每 ${S.settings.studyMin} 分钟提醒站起来`)}
    ${T('trainOpen', '锻炼', isTrainType(type) ? (lg.done ? `${typeName(type)} 已完成` : `今天：${typeName(type)}`) : typeName(type) || '还没开始')}
    ${T('followPick', '跟练', `${lg.morning ? '激活 ✓' : '早晨激活'}　${lg.evening ? '拉伸 ✓' : '睡前拉伸'}`)}
    ${T('waterAdd', '喝水 +250', `${(water / 1000).toFixed(water % 1000 ? 2 : 1)} / ${(wGoal / 1000).toFixed(1)} L`, ' data-ml="250"')}
  </section>${sleepBtn ? `<div style="margin:-4px 0 14px">${sleepBtn}</div>` : ''}`;
}
function waterGoal(s) { return (S.logs[s] && S.logs[s].type === 'ball') ? 3750 : 2750; }
function sleptText() { const m = Math.round((Date.now() - S.sleepStart) / 60000); return `睡了 ${Math.floor(m / 60)} 小时 ${m % 60} 分`; }

/* ---------- 全屏模式 ---------- */
function renderMode(b) {
  if (V.mode === 'study') return modeStudy();
  if (V.mode === 'guide') return modeGuide();
  if (V.mode === 'follow') return modeFollow();
  if (V.mode === 'followPick') return modeFollowPick();
  return '';
}
const modeTop = title => `<div class="mode-top"><button class="icon-btn" data-act="modeClose" aria-label="返回">${I.back}</button><span>${title}</span><span style="width:38px"></span></div>`;

/* 学习模式 */
function studyElapsedText() {
  const st = S.study; if (!st || !st.running) return '';
  const m = Math.floor((Date.now() - st.start) / 60000); return m >= 60 ? `${Math.floor(m / 60)} 小时 ${m % 60} 分` : `${m} 分钟`;
}
function modeStudy() {
  const st = S.study || {}; const set = S.settings; const lg = S.logs[today()] || {}; const done = lg.study || { min: 0, breaks: 0 };
  if (!st.running) {
    return `${modeTop('学习模式')}<section class="sheet center">
      <div class="big-clock" style="font-size:54px">${set.studyMin} 分钟</div><p>坐下学习时点开始，每 ${set.studyMin} 分钟提醒你站起来活动 ${set.breakMin} 分钟。</p>
      <div class="field"><label>提醒间隔</label><div class="row"><button class="step" data-act="studySet" data-k="studyMin" data-d="-5">−</button><b class="num">${set.studyMin} 分钟</b><button class="step" data-act="studySet" data-k="studyMin" data-d="5">＋</button></div></div>
      <div class="field"><label>每次休息</label><div class="row"><button class="step" data-act="studySet" data-k="breakMin" data-d="-1">−</button><b class="num">${set.breakMin} 分钟</b><button class="step" data-act="studySet" data-k="breakMin" data-d="1">＋</button></div></div>
      <button class="btn go block" style="margin-top:14px" data-act="studyStart">开始学习</button>
      <p class="muted" style="margin-top:12px">今天已经学了 ${Math.round(done.min)} 分钟，站起来 ${done.breaks} 次。</p></section>`;
  }
  const now = Date.now();
  if (st.onBreak) {
    const left = Math.max(0, Math.ceil((st.breakEnd - now) / 1000));
    return `${modeTop('起来动一动')}<section class="sheet center"><div class="big-clock" id="studyClock">${Math.floor(left / 60)}:${pad2(left % 60)}</div>
      <ul class="plain" style="text-align:left">${SITBREAK.map(x => `<li>${x}</li>`).join('')}</ul>
      <p class="muted">顺便喝几口水。</p>
      <button class="btn go block" data-act="studyResume">做完了，继续学</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="studyStop">今天学完了</button></section>`;
  }
  const nextAt = st.lastBreak + S.settings.studyMin * 60000; const left = Math.max(0, Math.ceil((nextAt - now) / 1000));
  const pct = 1 - left / (S.settings.studyMin * 60);
  return `${modeTop('学习模式')}<section class="sheet center">
    <p class="muted">已专注</p><div class="big-clock" id="studyElapsed">${elapsedClock(now - st.start)}</div>
    ${ring(pct, `还有 <b id="studyLeft">${Math.floor(left / 60)}:${pad2(left % 60)}</b> 站起来`)}
    <div class="row" style="margin-top:14px"><button class="btn ghost" style="flex:1" data-act="studyBreak">现在就休息</button><button class="btn ghost" style="flex:1" data-act="studyStop">结束</button></div>
    <p class="muted" style="margin-top:12px">${N.isNative ? '锁屏也会提醒你。' : '保持这个页面打开，到点会响铃提醒。装成安卓应用后锁屏也能提醒。'}</p></section>`;
}
function elapsedClock(ms) { const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600); return `${h ? h + ':' : ''}${pad2(Math.floor(s % 3600 / 60))}:${pad2(s % 60)}`; }
function ring(p, label) {
  const r = 70, c = 2 * Math.PI * r; p = Math.min(1, Math.max(0, p));
  return `<div class="ring"><svg viewBox="0 0 180 180" width="180" height="180" aria-hidden="true"><circle cx="90" cy="90" r="${r}" fill="none" stroke="var(--line)" stroke-width="10"/>
    <circle id="ringArc" cx="90" cy="90" r="${r}" fill="none" stroke="var(--accent)" stroke-width="10" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p)}" transform="rotate(-90 90 90)"/></svg>
    <div class="ring-l">${label}</div></div>`;
}
function studyLog(addMin, addBreak) {
  const l = logOf(today(), true); l.study = l.study || { min: 0, breaks: 0 }; l.study.min += addMin; l.study.breaks += addBreak ? 1 : 0;
}
function studyTick() {
  const st = S.study; if (!st || !st.running) return;
  const now = Date.now();
  if (st.onBreak) {
    const left = Math.max(0, Math.ceil((st.breakEnd - now) / 1000)); const c = $('#studyClock'); if (c) c.textContent = `${Math.floor(left / 60)}:${pad2(left % 60)}`;
    if (left === 0 && !st.breakRang) { st.breakRang = true; save(); beep(); toast('休息结束，回去学吧'); }
    return;
  }
  const nextAt = st.lastBreak + S.settings.studyMin * 60000;
  const e = $('#studyElapsed'); if (e) e.textContent = elapsedClock(now - st.start);
  const left = Math.max(0, Math.ceil((nextAt - now) / 1000)); const l = $('#studyLeft'); if (l) l.textContent = `${Math.floor(left / 60)}:${pad2(left % 60)}`;
  const arc = $('#ringArc'); if (arc) { const c = 2 * Math.PI * 70; arc.setAttribute('stroke-dashoffset', c * (left / (S.settings.studyMin * 60))); }
  if (now >= nextAt) { studyBreak(); }
}
function studyBreak() {
  const st = S.study; const now = Date.now();
  studyLog((now - st.lastBreak) / 60000, true);
  st.onBreak = true; st.breakEnd = now + S.settings.breakMin * 60000; st.breakRang = false; save();
  beep(); N.buzz(600); N.cancel(301); N.notifyAt(302, st.breakEnd, '休息好了', '回去接着学吧。');
  if (V.mode !== 'study') toast('学了 ' + S.settings.studyMin + ' 分钟，站起来活动一下');
  V.mode = 'study'; render();
}
function studyResume() {
  const st = S.study; st.onBreak = false; st.lastBreak = Date.now(); save(); N.cancel(302);
  N.notifyAt(301, st.lastBreak + S.settings.studyMin * 60000, '学了 ' + S.settings.studyMin + ' 分钟，站起来', '做 1–2 分钟久坐打断：伸展、髋屈肌拉伸、缩下巴、夹肩胛。');
  render();
}
function studyStart() {
  const now = Date.now(); S.study = { running: true, start: now, lastBreak: now, onBreak: false }; save();
  N.notifyAt(301, now + S.settings.studyMin * 60000, '学了 ' + S.settings.studyMin + ' 分钟，站起来', '做 1–2 分钟久坐打断：伸展、髋屈肌拉伸、缩下巴、夹肩胛。');
  render();
}
function studyStop() {
  const st = S.study; if (st && st.running && !st.onBreak) studyLog((Date.now() - st.lastBreak) / 60000, false);
  S.study = null; save(); N.cancel(301); N.cancel(302); toast('今天的学习时长已记下'); V.mode = null; render();
}

/* 训练引导 */
let G = null;
function guideStart() {
  const s = today(); const type = typeOf(s); if (!isTrainType(type)) { toast('今天是休息日'); return; }
  const items = sessionItems(type, s); const lg = logOf(s, true); if (!lg.type) lg.type = type;
  let idx = 0, set = 0;
  // 从还没做完的地方接着来
  for (idx = 0; idx < items.length; idx++) { const rec = (lg.sets || {})[items[idx].key]; const n = rec ? (rec.reps || []).length : 0; if (n < items[idx].sets) { set = n; break; } }
  G = { s, type, items, idx: Math.min(idx, items.length), set, phase: idx >= items.length ? 'end' : 'work', val: null, sw: null };
  V.mode = 'guide'; N.keepAwake(true); render();
}
const isTimed = it => { const E = EX[it.ex]; const st = E.ladder ? E.ladder[lvlOf(it.ex)] : null; return ((st && st.unit) || E.unit) === '秒'; };
function guideDefault(it) {
  const rec = ((S.logs[G.s] || {}).sets || {})[it.key]; const prev = rec && rec.reps && rec.reps[rec.reps.length - 1];
  if (prev != null) return prev; const m = String(it.reps).match(/\d+/); return m ? +m[0] : 8;
}
function modeGuide() {
  if (!G) return '';
  if (G.phase === 'end') {
    const lg = S.logs[G.s] || {};
    return `${modeTop('训练引导')}<section class="sheet center"><div class="big-clock" style="font-size:46px">练完了</div>
      <p>${SESSIONS[G.type].name}的所有动作都做完了。</p>
      ${lg.done ? '<p class="muted">已经记为完成。</p>' : '<button class="btn go block" data-act="guideFinish">完成训练</button>'}
      <button class="btn ghost block" style="margin-top:8px" data-act="modeClose">回到训练页</button>
      <p class="muted" style="margin-top:10px">练完 1 小时内吃饭，晚上记得睡前拉伸。</p></section>`;
  }
  const it = G.items[G.idx]; const E = EX[it.ex]; const step = E.ladder ? E.ladder[lvlOf(it.ex)] : null;
  const title = it.backoff ? '俯卧撑补量组' : E.name; const timed = isTimed(it);
  const head = `<div class="g-prog">动作 ${G.idx + 1} / ${G.items.length}　第 ${G.set + 1} / ${it.sets} 组</div>
    <div class="g-name">${esc(title)}</div>${step ? `<div class="g-lvl">${esc(step.n)}</div>` : ''}
    <div class="g-target">目标：${it.sets} 组 × ${esc(it.reps)}</div>`;
  if (G.phase === 'rest') {
    const left = Math.max(0, Math.ceil((G.restEnd - Date.now()) / 1000)); const nx = G.items[G.idx];
    return `${modeTop('组间休息')}<section class="sheet center"><div class="big-clock" id="guideRest">${Math.floor(left / 60)}:${pad2(left % 60)}</div>
      <p class="muted">下一组：${esc(nx.backoff ? '俯卧撑补量组' : EX[nx.ex].name)}，第 ${G.set + 1} / ${nx.sets} 组</p>
      <div class="row"><button class="btn ghost" style="flex:1" data-act="guideRestAdd" data-d="15">+15 秒</button><button class="btn go" style="flex:2" data-act="guideNext">跳过，开始下一组</button></div></section>`;
  }
  if (it.ex === 'neck') {
    return `${modeTop('训练引导')}<section class="sheet">${head}${detailHtml(it, true)}
      <button class="btn go block" style="margin-top:12px" data-act="guideNeckDone">做完了</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="guideSkip">今天跳过这个动作</button></section>`;
  }
  let input;
  if (timed) {
    const sw = G.sw; const run = sw && sw.running; const ms = sw ? (run ? Date.now() - sw.t0 : sw.ms) : 0;
    input = `<div class="big-clock" id="guideSw">${Math.floor(ms / 1000)}<small style="font-size:22px"> 秒</small></div>
      ${run ? '<button class="btn go block" data-act="guideSwStop">停</button>' : `<button class="btn go block" data-act="guideSwStart">${sw ? '重新计时' : '开始计时'}</button>`}
      ${sw && !run ? `<button class="btn block" style="margin-top:8px" data-act="guideRecord" data-v="${Math.floor(sw.ms / 1000)}">记下 ${Math.floor(sw.ms / 1000)} 秒</button>` : ''}`;
  } else {
    if (G.val == null) G.val = guideDefault(it);
    input = `<div class="big-clock">${G.val}<small style="font-size:22px"> 个</small></div>
      <div class="pad">${[-5, -1, 1, 5].map(d => `<button data-act="guideD" data-d="${d}">${d > 0 ? '+' + d : d}</button>`).join('')}</div>
      <button class="btn go block" data-act="guideRecord" data-v="${G.val}">这组做了 ${G.val} 个</button>`;
  }
  return `${modeTop('训练引导')}<section class="sheet">${head}${input}
    <div class="row" style="margin-top:10px"><button class="btn ghost small" data-act="guideSkip">跳过这个动作</button><button class="btn ghost small" data-act="discomfortOpen">身体不适</button></div>
    ${detailHtml(it, false)}</section>`;
}
function guideRecord(v) {
  const it = G.items[G.idx]; const l = logOf(G.s, true); const E = EX[it.ex];
  const rec = l.sets[it.key] || (l.sets[it.key] = { lvl: E.ladder ? lvlOf(it.ex) : null, reps: [] });
  if (E.ladder) rec.lvl = lvlOf(it.ex); rec.reps[G.set] = v; rec.reps = rec.reps.filter(x => x != null); save();
  G.val = null; G.sw = null; G.set++;
  if (G.set >= it.sets) { G.idx++; G.set = 0; }
  if (G.idx >= G.items.length) { G.phase = 'end'; render(); return; }
  const rest = it.rest || 0;
  if (rest > 0) { G.phase = 'rest'; G.restEnd = Date.now() + rest * 1000; G.rang = false; N.notifyAt(303, G.restEnd, '休息结束', '开始下一组。'); }
  else G.phase = 'work';
  render();
}
function guideTick() {
  if (!G) return;
  if (G.phase === 'rest') {
    const left = Math.max(0, Math.ceil((G.restEnd - Date.now()) / 1000)); const c = $('#guideRest'); if (c) c.textContent = `${Math.floor(left / 60)}:${pad2(left % 60)}`;
    if (left === 0 && !G.rang) { G.rang = true; beep(); }
  } else if (G.sw && G.sw.running) {
    const c = $('#guideSw'); const sec = Math.floor((Date.now() - G.sw.t0) / 1000); if (c) c.firstChild.textContent = sec;
    const it = G.items[G.idx]; const tgt = targetSeconds(it);
    if (tgt && sec === tgt && !G.sw.hit) { G.sw.hit = true; beep(); N.buzz(300); }
  }
}
function targetSeconds(it) { const E = EX[it.ex]; const st = E.ladder ? E.ladder[lvlOf(it.ex)] : null; if (st && st.up && st.unit === '秒') return st.up[1]; const m = String(it.reps).match(/(\d+)\s*秒/); return m ? +m[1] : 0; }

/* 跟练 */
let F = null;
function modeFollowPick() {
  const lg = S.logs[today()] || {};
  return `${modeTop('跟练')}<section class="sheet"><p>按顺序自动走，每个动作到时间会响一声切到下一个，你只管照着做。</p>
    <button class="tile wide" data-act="followStart" data-k="morning"><span class="tile-t">早晨激活${lg.morning ? ' ✓' : ''}</span><span class="tile-s">约 7 分钟，颈部、髋、肩、胸椎</span></button>
    <button class="tile wide" data-act="followStart" data-k="evening"><span class="tile-t">睡前拉伸${lg.evening ? ' ✓' : ''}</span><span class="tile-s">约 7 分钟，三项静止和全身拉伸</span></button></section>`;
}
function followStart(k) {
  const ball = (S.logs[today()] || {}).type === 'ball';
  const steps = FOLLOW[k].steps.filter(x => !x.neck1 || lvlOf('neck') === 0).map(x => Object.assign({}, x, { sec: ball && x.ball ? x.ball : x.sec }));
  F = { k, steps, i: 0, end: Date.now() + 5000, prep: true, paused: null };
  V.mode = 'follow'; N.keepAwake(true); render();
}
function modeFollow() {
  if (!F) return '';
  if (F.i >= F.steps.length) {
    return `${modeTop(FOLLOW[F.k].name)}<section class="sheet center"><div class="big-clock" style="font-size:46px">做完了</div>
      <p>${FOLLOW[F.k].name}已记入今天的打卡。</p><button class="btn go block" data-act="modeClose">好</button></section>`;
  }
  const st = F.steps[F.i]; const left = F.paused != null ? F.paused : Math.max(0, Math.ceil((F.end - Date.now()) / 1000));
  const nx = F.steps[F.i + 1];
  return `${modeTop(FOLLOW[F.k].name)}<section class="sheet center">
    <div class="g-prog">${F.i + 1} / ${F.steps.length}${F.prep ? '　准备' : ''}</div>
    <div class="g-name">${esc(st.n)}</div><p>${esc(st.d)}</p>
    <div class="big-clock" id="followClock">${left}</div>
    ${nx ? `<p class="muted">下一个：${esc(nx.n)}</p>` : '<p class="muted">最后一个</p>'}
    <div class="row"><button class="btn ghost" style="flex:1" data-act="followPrev">上一个</button>
      <button class="btn" style="flex:1" data-act="followPause">${F.paused != null ? '继续' : '暂停'}</button>
      <button class="btn ghost" style="flex:1" data-act="followNext">下一个</button></div></section>`;
}
function followTick() {
  if (!F || F.i >= F.steps.length || F.paused != null) return;
  const left = Math.max(0, Math.ceil((F.end - Date.now()) / 1000)); const c = $('#followClock'); if (c) c.textContent = left;
  if (left <= 3 && left > 0 && F.last !== left) { F.last = left; tick(); }
  if (Date.now() >= F.end) {
    if (F.prep) { F.prep = false; F.end = Date.now() + F.steps[F.i].sec * 1000; beep(); }
    else followAdvance(1);
    render();
  }
}
function followAdvance(d) {
  F.i = Math.max(0, F.i + d); F.paused = null;
  if (F.i >= F.steps.length) { const l = logOf(today(), true); l[F.k] = true; save(); beep(); N.keepAwake(false); return; }
  F.prep = false; F.end = Date.now() + F.steps[F.i].sec * 1000; N.buzz(250);
}
function tick() { try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(); const g = a.createGain(); o.connect(g); g.connect(a.destination); o.frequency.value = 660; g.gain.value = .08; o.start(); setTimeout(() => { o.stop(); a.close(); }, 120); } catch (e) {} }

/* 秒表（训练页里的计时型动作） */
function openStopwatch(key, ex, k) { modal = { kind: 'sw', key, ex, k, t0: null, ms: 0, running: false }; drawModal(); }
function swHtml() {
  const ms = modal.running ? Date.now() - modal.t0 : modal.ms; const sec = Math.floor(ms / 1000);
  return `<div class="overlay" data-act="closeModal"><div class="panel" data-stop>
    <div class="spread"><b>第 ${modal.k + 1} 组计时</b><button class="btn ghost small" data-act="closeModal">取消</button></div>
    <div class="big-clock" id="swClock">${sec}<small style="font-size:22px"> 秒</small></div>
    ${modal.running ? '<button class="btn go block" data-act="swStop">停</button>' : `<button class="btn go block" data-act="swStart">${modal.ms ? '重新计时' : '开始'}</button>`}
    ${!modal.running && modal.ms ? `<button class="btn block" style="margin-top:8px" data-act="swSave">记下 ${sec} 秒</button>` : ''}
    <p class="muted" style="text-align:center">也可以不计时，直接点下面手动填。</p><button class="btn ghost block" data-act="swManual">手动填秒数</button></div></div>`;
}

/* 动作详情 */
function detailHtml(it, open) {
  const D = DETAIL[it.ex]; const E = EX[it.ex]; const step = E.ladder ? E.ladder[lvlOf(it.ex)] : null;
  if (!D) return '';
  const li = a => a && a.length ? `<ul class="plain">${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const upStd = step && step.up ? `${step.up[0]} 组 × ${step.up[1]}${step.unit || ''}${step.side ? '（每侧）' : ''}，连续两次做到就升级` : '';
  return `<details class="how detail"${open ? ' open' : ''}><summary>动作详情</summary>
    <p class="d-key">${esc(D.key)}</p>
    ${step && step.how ? `<h4>这一式</h4><p>${esc(step.how)}</p>` : ''}${it.alt ? `<p>${esc(it.alt)}</p>` : ''}
    <h4>怎么做</h4><ol class="plain">${D.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
    <h4>应该在哪里发力</h4><p>${esc(D.feel)}</p>
    ${D.mistakes.length ? `<h4>常见错误</h4>${li(D.mistakes)}` : ''}
    ${D.caution.length || E.cue ? `<h4>注意</h4>${li(D.caution.concat(E.cue ? [E.cue] : []))}` : ''}
    <h4>退阶和进阶</h4><p>退阶：${esc(D.easier)}<br>进阶：${esc(D.harder)}</p>
    ${upStd ? `<p class="muted">升级标准：${upStd}</p>` : ''}</details>`;
}

/* 不适记录 */
function discomfortHtml() {
  return `<div class="overlay" data-act="closeModal"><div class="panel" data-stop>
    <div class="spread"><b>哪里不舒服</b><button class="btn ghost small" data-act="closeModal">取消</button></div>
    <div class="row wrap" style="margin:10px 0">${DISCOMFORT_PARTS.map(p => `<button class="chip ${modal.part === p ? 'on' : ''}" data-act="dPart" data-p="${p}">${p}</button>`).join('')}</div>
    <div class="row wrap" style="margin-bottom:10px">${['轻微', '明显', '刺痛'].map((x, i) => `<button class="chip ${modal.level === i + 1 ? 'on' : ''}" data-act="dLevel" data-l="${i + 1}">${x}</button>`).join('')}</div>
    <textarea id="dNote" rows="2" placeholder="什么动作、什么感觉（可不填）" style="width:100%;border:1px solid var(--line);background:var(--sheet2);border-radius:12px;padding:10px">${esc(modal.note || '')}</textarea>
    ${modal.part ? `<p class="advice">${esc(DISCOMFORT_ADVICE[modal.part])}${modal.level === 3 ? ' 刺痛持续一周没好转就去医院。' : ''}</p>` : ''}
    <button class="btn go block" data-act="dSave" ${modal.part ? '' : 'disabled'}>记下</button></div></div>`;
}
function activeDiscomfort() {
  const out = []; for (let k = 0; k < 3; k++) { const l = S.logs[addDays(today(), -k)]; if (l && l.discomfort) l.discomfort.forEach(d => out.push(d)); }
  const seen = {}; return out.filter(d => !seen[d.part] && (seen[d.part] = 1));
}

/* 每周回顾 */
function weeklyReview(mon) {
  const st = weekStats(mon); const i = dayIdx(mon); const ph = phaseOf(Math.max(0, i)); const cut = ph && ph.id === 'cut';
  const out = [];
  out.push(`主训练 ${st.train} 次${st.train >= 5 ? '，练满了' : st.train >= 4 ? '，差一点练满' : '，比计划少，下周顺延就好'}。`);
  const ups = (S.levelHistory || []).filter(h => h.date >= mon && h.date <= addDays(mon, 6) && h.up);
  if (ups.length) out.push('这周升级了：' + ups.map(h => `${EX[h.ex].name}到“${EX[h.ex].ladder[h.lvl].n}”`).join('，') + '。');
  if (st.sleep != null) out.push(st.sleep < 7 ? `平均睡眠 ${st.sleep.toFixed(1)} 小时，偏少，先把睡觉时间往前挪。` : `平均睡眠 ${st.sleep.toFixed(1)} 小时。`);
  if (st.prot != null) out.push(st.prot < 120 ? `平均蛋白质 ${Math.round(st.prot)} g，没到 120 g，可以每天加一勺蛋白粉或多一盒牛奶。` : `平均蛋白质 ${Math.round(st.prot)} g，够了。`);
  const ws = Object.keys(S.weekly).filter(w => w <= mon && S.weekly[w].weight != null && S.weekly[w].weight !== '').sort().slice(-3).map(w => ({ w, v: +S.weekly[w].weight, waist: +S.weekly[w].waist || null }));
  if (ws.length >= 3) {
    const d1 = ws[1].v - ws[0].v, d2 = ws[2].v - ws[1].v;
    if (!cut && d1 < 0 && d2 < 0) out.push('体重连续两周下降：每天多吃约 200 千卡（加半份主食或一个面包）。');
    else if (!cut && d2 > 0.3 && ws[2].waist && ws[1].waist && ws[2].waist > ws[1].waist) out.push('体重涨得快、腰围也在涨：每天少吃约 200 千卡（晚餐主食少半拳）。');
    else if (cut && d1 > -0.2 && d2 > -0.2) out.push('显线期连续两周降不到 0.2 kg：再少吃约 150 千卡，或每天多走 3000 步。');
    else if (cut && d2 < -0.5) out.push('这周降得超过 0.5 kg：每天多吃约 150 千卡，别掉力量。');
    else out.push('体重变化在正常范围，饮食保持不变。');
  } else out.push('体重记满三周后，这里会按调整规则给饮食建议。');
  let dc = 0; for (let k = 0; k < 7; k++) { const l = S.logs[addDays(mon, k)]; if (l && l.discomfort) dc += l.discomfort.length; }
  if (dc) out.push(`记了 ${dc} 次不适，下周注意相关动作的调整。`);
  return out;
}
function reviewCard(mon, title) {
  return `<section class="sheet"><h2>${title}</h2><ul class="plain">${weeklyReview(mon).map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>`;
}

/* 小组件内容 */
function widgetInfo() {
  const s = today(); const i = dayIdx(s); const type = typeOf(s); const lg = S.logs[s] || {}; const ph = phaseOf(i);
  const tl = timeline(s); const pos = nowOnTimeline(tl); const nx = pos.night ? tl.items[0] : tl.items[pos.cur + 1];
  return { day: i >= 0 ? `第 ${i + 1} 天 · ${ph ? ph.name : ''}` : 'Fortis',
    title: isTrainType(type) ? (lg.done ? `${typeName(type)} 已完成` : `今天练${typeName(type)}`) : typeName(type) || '休息',
    sub: `蛋白质 ${lg.protein || 0} g　喝水 ${((lg.water || 0) / 1000).toFixed(1)} L`,
    next: nx ? `${fmt(nx.t)} ${nx.tt}` : '' };
}

/* ---------- 新功能的事件 ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  if (el.classList.contains('overlay') && e.target !== el) return;
  const a = el.dataset.act;
  switch (a) {
    case 'studyOpen': V.mode = 'study'; render(); break;
    case 'trainOpen': V.tab = 'train'; V.mode = null; render(); window.scrollTo(0, 0); break;
    case 'followPick': V.mode = 'followPick'; render(); break;
    case 'waterAdd': { const l = logOf(today(), true); l.water = (l.water || 0) + (+el.dataset.ml || 250); save(); render(); toast(`喝水 +${el.dataset.ml || 250} ml`); break; }
    case 'waterUndo': { const l = logOf(today(), true); l.water = Math.max(0, (l.water || 0) - 250); save(); render(); break; }
    case 'goSleep': S.sleepStart = Date.now(); save(); render(); toast('晚安，起床后点“起床了”'); break;
    case 'wakeUp': { const h = Math.round((Date.now() - S.sleepStart) / 360000) / 10; if (h > 0.5 && h < 16) { const l = logOf(today(), true); l.sleep = h; } S.sleepStart = null; save(); render(); toast(`睡了 ${h} 小时`); break; }
    case 'modeClose': if (V.mode === 'guide' || V.mode === 'follow') N.keepAwake(false); V.mode = V.mode === 'follow' ? 'followPick' : null; if (V.mode === 'followPick' && F && F.i >= F.steps.length) V.mode = null; F = null; if (!V.mode) G = null; render(); break;
    case 'studySet': { const k = el.dataset.k; const v = S.settings[k] + +el.dataset.d; const lim = k === 'studyMin' ? [15, 120] : [1, 10]; S.settings[k] = Math.min(lim[1], Math.max(lim[0], v)); save(); render(); break; }
    case 'studyStart': studyStart(); break;
    case 'studyStop': studyStop(); break;
    case 'studyBreak': studyBreak(); break;
    case 'studyResume': studyResume(); break;
    case 'guideStart': guideStart(); break;
    case 'guideD': G.val = Math.max(0, G.val + +el.dataset.d); render(); break;
    case 'guideRecord': guideRecord(+el.dataset.v); break;
    case 'guideSwStart': G.sw = { running: true, t0: Date.now(), ms: 0 }; render(); break;
    case 'guideSwStop': G.sw.ms = Date.now() - G.sw.t0; G.sw.running = false; beep(); render(); break;
    case 'guideNext': G.phase = 'work'; N.cancel(303); render(); break;
    case 'guideRestAdd': G.restEnd += 15000; G.rang = false; break;
    case 'guideSkip': G.idx++; G.set = 0; G.val = null; G.sw = null; G.phase = G.idx >= G.items.length ? 'end' : 'work'; render(); break;
    case 'guideNeckDone': { const it = G.items[G.idx]; const l = logOf(G.s, true); l.sets[it.key] = { lvl: lvlOf('neck'), reps: [1] }; save(); G.idx++; G.set = 0; G.phase = G.idx >= G.items.length ? 'end' : 'work'; render(); break; }
    case 'guideFinish': { const l = logOf(G.s, true); l.type = G.type; l.done = true; save(); N.keepAwake(false); toast('练完了，记得吃饭、补蛋白质'); render(); break; }
    case 'followStart': followStart(el.dataset.k); break;
    case 'followNext': followAdvance(1); render(); break;
    case 'followPrev': followAdvance(-1); render(); break;
    case 'followPause': if (F.paused != null) { F.end = Date.now() + F.paused * 1000; F.paused = null; } else F.paused = Math.max(0, Math.ceil((F.end - Date.now()) / 1000)); render(); break;
    case 'sw': openStopwatch(el.dataset.key, el.dataset.ex, +el.dataset.k); break;
    case 'swStart': modal.running = true; modal.t0 = Date.now(); modal.ms = 0; modal.hit = false; drawModal(); break;
    case 'swStop': modal.ms = Date.now() - modal.t0; modal.running = false; beep(); drawModal(); break;
    case 'swSave': { const sec = Math.floor(modal.ms / 1000); recordSet(viewDate(), modal.key, modal.ex, modal.k, sec); modal = null; drawModal(); render(); toast(`记下 ${sec} 秒`); break; }
    case 'swManual': { const m = modal; openPad(m.key, m.ex, m.k); break; }
    case 'discomfortOpen': modal = { kind: 'discomfort', part: null, level: 1 }; drawModal(); break;
    case 'dPart': modal.part = el.dataset.p; modal.note = ($('#dNote') || {}).value; drawModal(); break;
    case 'dLevel': modal.level = +el.dataset.l; modal.note = ($('#dNote') || {}).value; drawModal(); break;
    case 'dSave': { const l = logOf(today(), true); (l.discomfort = l.discomfort || []).push({ part: modal.part, level: modal.level, note: ($('#dNote') || {}).value || '', t: Date.now() }); save(); modal = null; drawModal(); render(); toast('记下了，按建议调整今天的动作'); break; }
    case 'alarmSet': N.setAlarm(S.settings.wake).then(() => toast(`已在手机闹钟里设好 ${S.settings.wake} 的闹钟`), err => toast(err.message || '设置失败')); break;
    case 'syncNow': N.syncNow(S).then(r => { if (r.ok) { S.lastSync = Date.now(); save(); } toast(r.msg); render(); }); break;
    case 'updateCheck': toast('正在检查更新…'); N.checkUpdate(APP_VERSION, (v, needShell) => toast(needShell ? `有新版本 ${v}，需要先装新的安装包` : `新版本 ${v} 已下载，重新打开应用生效`)).then(() => {}); break;
    case 'resetBundle': N.resetBundle().then(() => toast('已退回安装包自带的版本，重新打开应用生效')); break;
    case 'remind': { const r = S.settings.reminders; r[el.dataset.k] = !r[el.dataset.k]; save(); N.scheduleDaily(S.settings); render(); break; }
  }
});
