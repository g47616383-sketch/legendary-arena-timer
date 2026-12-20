import { COOKIES, MAX_STREAK, STAGES, bestRow, buildRows, nextWinLimit } from './logic.js';

const KEY = 'legendary-arena-timer';
const NAMES = { bronze: '銅', silver: '銀', gold: '金', weighted: '重み付き' };
const $ = (id) => document.getElementById(id);

// ---- 保存 ----

const newTimer = () => ({ running: false, base: 0, startedAt: 0, laps: [] });
const nonNegative = (v) => Number.isFinite(v) && v >= 0;

function load() {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* 壊れていれば初期状態 */ }
  const t = raw.timer;
  const timerOk = t && nonNegative(t.base) && nonNegative(t.startedAt) && Array.isArray(t.laps)
    && t.laps.every((l) => l && nonNegative(l.ms) && nonNegative(l.at));
  const weights = { bronze: 1, silver: 1, gold: 1 };
  for (const c of COOKIES) if (nonNegative(raw.weights?.[c])) weights[c] = raw.weights[c];
  return {
    records: (Array.isArray(raw.records) ? raw.records : [])
      .filter((r) => r && Number.isInteger(r.n) && r.n >= 1 && r.n <= MAX_STREAK && Number.isFinite(r.sec) && r.sec > 0)
      .map((r) => ({ id: String(r.id), n: r.n, sec: r.sec })),
    timer: timerOk ? { running: !!t.running, base: t.base, startedAt: t.startedAt, laps: t.laps } : newTimer(),
    metric: Object.hasOwn(NAMES, raw.metric) ? raw.metric : 'gold',
    weights,
    resetSec: nonNegative(raw.resetSec) ? raw.resetSec : 0,
    autoPause: raw.autoPause !== false,
  };
}

let state = load();
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 保存できない環境でも計算は使える */ }
};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---- 表示の形 ----

function clock(ms, tenths) {
  const t = tenths ? Math.floor(ms / 100) : Math.round(ms / 1000) * 10;
  const s = Math.floor(t / 10);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const two = (v) => String(v).padStart(2, '0');
  return `${h ? `${h}:${two(m)}` : m}:${two(s % 60)}${tenths ? `.${t % 10}` : ''}`;
}
function words(sec) {
  const s = Math.floor(sec);
  return s >= 60 ? `${Math.floor(s / 60)}分${s % 60}秒` : `${s}秒`;
}
const num = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const unitOf = (metric) => (metric === 'weighted' ? '点' : '個');
const weightsOf = (metric) => (metric === 'weighted'
  ? state.weights
  : Object.fromEntries(COOKIES.map((c) => [c, c === metric ? 1 : 0])));

// ---- タイマー（開始時刻を保存するので、画面を閉じても進む） ----

const elapsed = () => {
  const t = state.timer;
  return t.base + (t.running ? Math.max(0, Date.now() - t.startedAt) : 0);
};
const lastLapMs = () => state.timer.laps[state.timer.laps.length - 1]?.ms ?? 0;

function tick() {
  const ms = elapsed();
  $('clock').textContent = clock(ms, true);
  $('lap-clock').textContent = clock(ms - lastLapMs(), true);
}

function renderTimer() {
  const t = state.timer;
  const next = t.laps.length + 1;
  const ms = elapsed();
  const atLap = !t.running && ms === lastLapMs();
  // 大きいボタンは、いつも「次にすること」。記録を忘れて止めたときのために、小さいボタンで反対側もできる
  const recordText = `${next}連勝を記録`;
  $('main').textContent = t.running ? recordText : ms === 0 ? 'スタート' : atLap ? `${next}連勝目をスタート` : '再開';
  $('main').disabled = next > MAX_STREAK && (t.running || atLap);
  $('sub').textContent = t.running || atLap ? '一時停止' : recordText;
  $('sub').disabled = !t.running && (atLap || next > MAX_STREAK);
  $('undo').disabled = t.laps.length === 0;
  $('reset').disabled = !t.running && ms === 0;
  $('lap-name').textContent = `${next}連勝目`;
  $(state.autoPause ? 'mode-timer' : 'mode-lap').checked = true;
  $('laps-wrap').hidden = t.laps.length === 0;
  $('laps').innerHTML = t.laps.map((l, i) =>
    `<tr><td>${i + 1}連勝</td><td>${clock(l.ms - (t.laps[i - 1]?.ms ?? 0), true)}</td><td>${clock(l.ms, true)}</td></tr>`).reverse().join('');
  tick();
}

function toggleTimer() {
  const t = state.timer;
  if (t.running) { t.base = elapsed(); t.running = false; } else { t.startedAt = Date.now(); t.running = true; }
  save(); renderTimer();
}
function recordLap() {
  const t = state.timer;
  const ms = elapsed();
  if (ms <= lastLapMs()) return;
  const id = newId();
  const n = t.laps.length + 1;
  const stopped = t.running && state.autoPause;
  t.laps.push({ id, ms, at: Date.now(), stopped });
  if (stopped) { t.base = ms; t.running = false; }
  state.records.push({ id, n, sec: ms / 1000 });
  save(); renderTimer(); renderData();
}
// 押すと役割が変わるボタンなので、2度押しで次の操作まで進まないようにする
let pressedAt = 0;
const once = (fn) => () => {
  const now = Date.now();
  if (Math.abs(now - pressedAt) < 500) return;
  pressedAt = now;
  fn();
};
$('main').onclick = once(() => (state.timer.running ? recordLap() : toggleTimer()));
$('sub').onclick = once(() => (state.timer.running ? toggleTimer() : recordLap()));
$('undo').onclick = () => {
  const t = state.timer;
  const lap = t.laps.pop();
  if (!lap) return;
  // 記録で止まったままなら、押さなかったことにして計測を続ける
  if (lap.stopped && !t.running && t.base === lap.ms) { t.startedAt = lap.at; t.running = true; }
  state.records = state.records.filter((r) => r.id !== lap.id);
  save(); renderTimer(); renderData();
};
$('reset').onclick = () => { state.timer = newTimer(); save(); renderTimer(); };
$('mode-timer').onchange = () => { state.autoPause = true; save(); };
$('mode-lap').onchange = () => { state.autoPause = false; save(); };
setInterval(() => { if (state.timer.running) tick(); }, 100);

// ---- 手入力 ----

$('m-select').innerHTML = '<option value="free">自由入力</option>'
  + Array.from({ length: MAX_STREAK }, (_, i) => `<option value="${i + 1}">${i + 1}連勝</option>`).join('');
$('m-select').value = '1';
const syncFree = () => { $('m-free-wrap').hidden = $('m-select').value !== 'free'; };
$('m-select').onchange = () => { syncFree(); if ($('m-select').value === 'free') $('m-free').focus(); };
/** 入力欄から { n, sec } を読む。直せない値なら { error } */
function readInputs(nInput, minInput, secInput) {
  const n = Number(nInput.value);
  const min = Number(minInput.value);
  const s = Number(secInput.value);
  const sec = min * 60 + s;
  if (!Number.isInteger(n) || n < 1 || n > MAX_STREAK) return { error: `連勝数は1〜${MAX_STREAK}の整数で入力してください。` };
  if (minInput.validity.badInput || secInput.validity.badInput || min < 0 || s < 0 || !(sec > 0)) return { error: '時間を入力してください。' };
  return { n, sec };
}
$('manual').onsubmit = (e) => {
  e.preventDefault();
  const free = $('m-select').value === 'free';
  const { n, sec, error } = readInputs($(free ? 'm-free' : 'm-select'), $('m-min'), $('m-sec'));
  $('m-error').textContent = error || '';
  if (error) return;
  state.records.push({ id: newId(), n, sec });
  $(free ? 'm-free' : 'm-select').value = String(Math.min(MAX_STREAK, n + 1));
  $('m-min').value = '';
  $('m-sec').value = '';
  $('m-min').focus();
  save(); renderData();
};

// ---- 記録 ----

let editing = null; // { id, n, min, sec }。入力途中で描き直しても消えないように持っておく

function editRow(r) {
  const tr = document.createElement('tr');
  tr.className = 'edit';
  tr.innerHTML = `<td colspan="3"><form novalidate><div class="fields">
    <label class="field"><input type="number" data-e="n" inputmode="numeric" min="1" max="${MAX_STREAK}" step="1">連勝</label>
    <label class="field"><input type="number" data-e="min" inputmode="decimal" min="0" step="any">分</label>
    <label class="field"><input type="number" data-e="sec" inputmode="decimal" min="0" step="any">秒</label>
    <button type="submit" class="primary small">保存</button><button type="button" class="small">やめる</button>
    </div><p class="error" role="alert"></p></form></td>`;
  const inputs = [...tr.querySelectorAll('input')];
  for (const input of inputs) {
    input.value = editing[input.dataset.e];
    input.oninput = () => { editing[input.dataset.e] = input.value; };
  }
  const close = () => { editing = null; renderData(); };
  tr.querySelector('button[type=button]').onclick = close;
  tr.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  tr.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const { n, sec, error } = readInputs(...inputs);
    tr.querySelector('.error').textContent = error || '';
    if (error) return;
    r.n = n;
    r.sec = sec;
    save(); close();
  };
  return tr;
}

function recordRow(r) {
  const time = clock(r.sec * 1000);
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${r.n}連勝</td><td>${time}</td><td class="actions"><button type="button" class="small" aria-label="${r.n}連勝 ${time} を編集">編集</button><button type="button" class="danger" aria-label="${r.n}連勝 ${time} を消す">消す</button></td>`;
  const [edit, remove] = tr.querySelectorAll('button');
  edit.onclick = () => {
    const tenths = Math.round(r.sec * 10);
    editing = { id: r.id, n: r.n, min: Math.floor(tenths / 600), sec: (tenths % 600) / 10 };
    renderRecords();
    $('records').querySelector('[data-e=min]').focus();
  };
  remove.onclick = () => {
    state.records = state.records.filter((x) => x !== r);
    save(); renderData();
  };
  return tr;
}

function renderRecords() {
  const list = [...state.records].sort((a, b) => a.n - b.n);
  $('records-empty').hidden = list.length > 0;
  $('records-wrap').hidden = list.length === 0;
  $('clear').hidden = list.length === 0;
  $('records-note').hidden = new Set(list.map((r) => r.n)).size === list.length;
  $('records').replaceChildren(...list.map((r) => (editing?.id === r.id ? editRow(r) : recordRow(r))));
}
$('clear').onclick = () => {
  if (!confirm('記録を全部消しますか？')) return;
  state.records = [];
  save(); renderData();
};

// ---- 結果 ----

let rows = [];
let hover = null;
const bestMeasured = (list) => bestRow(list.filter((r) => r.measured));

function renderMetrics() {
  const focused = document.activeElement?.dataset?.metric;
  $('metrics').innerHTML = Object.keys(NAMES).map((m) => {
    const best = bestMeasured(buildRows(state.records, weightsOf(m), state.resetSec));
    const ok = best && best.scorePerHour > 0;
    return `<button type="button" data-metric="${m}" aria-pressed="${m === state.metric}">
      <span class="name">${m === 'weighted' ? '' : `<i class="dot ${m}"></i>`}${NAMES[m]}</span>
      <span class="n">${ok ? `${best.n}連勝` : '—'}</span>
      <span class="rate">${ok ? `${num(best.scorePerHour)}${unitOf(m)}/時` : '&nbsp;'}</span></button>`;
  }).join('');
  for (const b of $('metrics').children) {
    b.onclick = () => { state.metric = b.dataset.metric; save(); renderData(); };
    if (b.dataset.metric === focused) b.focus();
  }
}

function findingsFor(best, weights, unit) {
  const out = [];
  const second = bestMeasured(rows.filter((r) => r !== best));
  if (second) {
    const gap = (1 - second.scorePerHour / best.scorePerHour) * 100;
    out.push(gap < 1
      ? `${second.n}連勝もほぼ同じ効率。`
      : `次点は${second.n}連勝の ${num(second.scorePerHour)}${unit}/時で、${gap.toFixed(0)}%低い。`);
  }
  const guess = bestRow(rows);
  if (guess.scorePerHour > best.scorePerHour * (1 + 1e-9)) {
    out.push(`推定では${guess.n}連勝が ${num(guess.scorePerHour)}${unit}/時で上回る。${guess.n}連勝の時間を計ると確かめられる。`);
  }
  const limit = nextWinLimit(rows, weights, state.resetSec);
  if (limit && limit.n <= MAX_STREAK) {
    out.push(limit.sec >= 1
      ? `${limit.n}連勝目を${words(limit.sec)}以内に終えられるなら、${limit.n}連勝のほうが効率がいい。`
      : `${limit.n}連勝まで続けても、${best.n}連勝は上回れない。`);
  }
  return out;
}

function renderResult() {
  const m = state.metric;
  const w = weightsOf(m);
  const unit = unitOf(m);
  const weighted = m === 'weighted';
  rows = buildRows(state.records, w, state.resetSec);
  hover = null;
  const best = bestMeasured(rows);
  const ok = !!best && best.scorePerHour > 0;

  $('metrics').hidden = rows.length === 0;
  $('reset-sec-wrap').hidden = rows.length === 0;
  $('weights').hidden = !weighted || rows.length === 0;
  $('hero').innerHTML = ok
    ? `<b>${best.n}連勝</b>でリセット<span>1時間あたり${weighted ? '' : NAMES[m]} ${num(best.scorePerHour)}${unit}</span>`
    : `<span>${rows.length ? '点数を入力すると結果が出ます。' : '周回の時間を記録すると結果が出ます。'}</span>`;
  $('findings').innerHTML = ok ? findingsFor(best, w, unit).map((f) => `<li>${f}</li>`).join('') : '';

  $('chart-card').hidden = !ok;
  $('table-card').hidden = rows.length === 0;
  $('h-chart').textContent = weighted ? '1時間あたりの点数' : `1時間あたりの${NAMES[m]}クッキーの個数`;
  const hasEst = rows.some((r) => !r.measured);
  $('legend-est').hidden = !hasEst;
  $('table-note').hidden = !hasEst;
  $('rows').innerHTML = rows.map((r) => {
    const top = ok && r === best;
    const tag = top ? '<span class="tag top">最高</span>' : r.measured ? '' : '<span class="tag">推定</span>';
    const cells = [r.perHour, r.expected].map((o) => COOKIES.map((c) => `<td>${num(o[c])}</td>`).join('')).join('');
    return `<tr class="${top ? 'best' : r.measured ? '' : 'est'}"><td>${r.n}${tag}</td><td>${clock(r.sec * 1000)}</td>${cells}</tr>`;
  }).join('');
  if (ok) drawChart();
}

// ---- グラフ ----

function niceStep(max) {
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5].find((s) => s * pow >= raw) ?? 10) * pow;
}

function drawChart() {
  const box = $('chart');
  const W = box.clientWidth;
  if (!W || !rows.length) return;
  const H = 280;
  const unit = unitOf(state.metric);
  const best = bestMeasured(rows);
  const top = Math.max(...rows.map((r) => Math.max(r.scorePerHour, r.lapPerHour ?? 0)));
  const step = niceStep(top);
  const count = Math.ceil((top * 1.08) / step);
  const yMax = count * step;
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const labels = Array.from({ length: count + 1 }, (_, i) => (i * step).toFixed(digits));
  const L = Math.max(...labels.map((t) => t.length)) * 7 + 12;
  const R = 8; const T = 12; const B = 40;
  const band = (W - L - R) / rows.length;
  const x = (i) => L + band * (i + 0.5);
  const y = (v) => T + (H - T - B) * (1 - v / yMax);
  const barW = Math.max(1, Math.min(24, band - 2));
  const every = Math.ceil(24 / band);
  const bottom = y(0);
  let s = `<svg height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">`;
  labels.forEach((label, i) => {
    const yy = y(i * step);
    s += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="var(${i ? '--line' : '--axis'})"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end">${label}</text>`;
  });
  if (hover !== null) s += `<line x1="${x(hover)}" x2="${x(hover)}" y1="${T}" y2="${bottom}" stroke="var(--axis)"/>`;
  rows.forEach((r, i) => {
    if (r.lapPerHour) {
      const y1 = y(r.lapPerHour);
      const q = Math.min(4, barW / 2, bottom - y1);
      s += `<path d="M${x(i) - barW / 2} ${bottom}V${y1 + q}q0 ${-q} ${q} ${-q}h${barW - 2 * q}q${q} 0 ${q} ${q}V${bottom}z" fill="var(--bar)"/>`;
    }
    if (i % every === 0) s += `<text x="${x(i)}" y="${bottom + 17}" text-anchor="middle">${r.n}</text>`;
  });
  s += `<text x="${(L + W - R) / 2}" y="${H - 5}" text-anchor="middle">連勝数</text>`;
  s += `<polyline points="${rows.map((r, i) => `${x(i)},${y(r.scorePerHour)}`).join(' ')}" fill="none" stroke="var(--series)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const dot = band < 14 ? 3 : 4.5;
  rows.forEach((r, i) => {
    s += r.measured
      ? `<circle cx="${x(i)}" cy="${y(r.scorePerHour)}" r="${dot + (r === best ? 2 : 0)}" fill="var(--series)" stroke="var(--surface)" stroke-width="2"/>`
      : `<circle cx="${x(i)}" cy="${y(r.scorePerHour)}" r="${dot - 1}" fill="var(--surface)" stroke="var(--series)" stroke-width="2"/>`;
  });
  // 最高点の名札。棒と重なっても読めるよう、下地の色で縁取る
  const bestY = y(best.scorePerHour);
  const labelX = Math.min(W - R - 40, Math.max(L + 40, x(rows.indexOf(best))));
  const labelY = bestY > T + 22 ? bestY - 13 : bestY + 24;
  s += `<text class="mark" x="${labelX}" y="${labelY}" text-anchor="middle" stroke="var(--surface)" stroke-width="4" paint-order="stroke" stroke-linejoin="round">${best.n}連勝 ${num(best.scorePerHour)}</text></svg>`;

  if (hover !== null) {
    const r = rows[hover];
    s += `<div class="tip">${r.n}連勝 ${clock(r.sec * 1000)}${r.measured ? '' : '<span class="tag">推定</span>'}<br><i class="key-line"></i><b>${num(r.scorePerHour)}</b> ${unit}/時<br><i class="key-bar"></i>${r.lapPerHour === null ? '—' : `<b>${num(r.lapPerHour)}</b> ${unit}/時`}</div>`;
  }
  box.innerHTML = s;
  box.setAttribute('aria-label', `${best.n}連勝でリセットしたときが最高で、1時間あたり${num(best.scorePerHour)}${unit}。`);
  box.dataset.left = L;
  box.dataset.band = band;
  if (hover !== null) {
    const tip = box.querySelector('.tip');
    const right = x(hover) + 12;
    tip.style.left = `${right + tip.offsetWidth <= W ? right : Math.max(0, x(hover) - 12 - tip.offsetWidth)}px`;
  }
}

function setHover(i) {
  const v = i === null ? null : Math.max(0, Math.min(rows.length - 1, i));
  if (v !== hover) { hover = v; drawChart(); }
}
{
  const box = $('chart');
  const follow = (e) => setHover(Math.floor((e.clientX - box.getBoundingClientRect().left - box.dataset.left) / box.dataset.band));
  box.addEventListener('pointermove', follow);
  box.addEventListener('pointerdown', follow);
  box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') setHover(null); });
  box.addEventListener('blur', () => setHover(null));
  box.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!d) return;
    e.preventDefault();
    setHover(hover === null ? rows.indexOf(bestMeasured(rows)) : hover + d);
  });
  let width = 0;
  new ResizeObserver(() => {
    if (box.clientWidth === width) return;
    width = box.clientWidth;
    if (!$('chart-card').hidden) drawChart();
  }).observe(box);
}

function renderData() { renderRecords(); renderMetrics(); renderResult(); }

// ---- 設定 ----

const weightInputs = [...document.querySelectorAll('[data-w]')];
for (const input of weightInputs) {
  input.oninput = () => { state.weights[input.dataset.w] = Math.max(0, Number(input.value) || 0); save(); renderData(); };
}
$('reset-sec').oninput = (e) => { state.resetSec = Math.max(0, Number(e.target.value) || 0); save(); renderData(); };

$('rates').innerHTML = STAGES.map((stage, i) => {
  const to = i + 1 < STAGES.length ? STAGES[i + 1].from - 1 : null;
  const label = to === null ? `${stage.from}〜` : to === stage.from ? to : `${stage.from}〜${to}`;
  return `<tr><td>${label}</td>${COOKIES.map((c) => `<td>${+(stage[c] * 100).toFixed(2)}%</td>`).join('')}</tr>`;
}).join('');

function renderAll() {
  for (const input of weightInputs) input.value = state.weights[input.dataset.w];
  $('reset-sec').value = state.resetSec;
  renderTimer();
  renderData();
}
// 別のタブで変えた分を取り込む（古い状態で上書きしないため）
window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { state = load(); renderAll(); } });
renderAll();
