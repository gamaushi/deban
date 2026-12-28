/* 出番ですョ!  画面（Android版 ui/*.kt の移植） */
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = v => Math.round(v).toLocaleString('ja-JP');
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const jpDate = d => `${dYear(d)}年${dMonth(d)}月${dDay(d)}日`;
// アプリの版（設定画面の右上に出す）。更新するときは sw.js の VERSION と同じ番号にし、日付も直す
const APP_VERSION = 'v112（2026/12/28）';
const ymJp = ym => `${ymY(ym)}年${ymM(ym)}月`;

// ===== 保存（端末内 localStorage。Android版と同じJSON形式） =====
// 試験版（/deban/beta/）は本物と別の場所に保存する。初めて開いた時だけ本物のデータをコピーする
const BETA = /\/beta\//.test(location.pathname);
const LS_DATA = BETA ? 'deban_data_beta' : 'deban_data';
// 納金電卓（同じリポジトリの nokin/）。試験版から開いても本物の納金電卓へ行く
// 納金電卓ボタンの電卓マーク（絵文字に電卓がないので自前で描く。どの機種でも同じ見た目）
const CALC_SVG = '<svg viewBox="0 0 24 24" width="1.3em" height="1.3em" aria-hidden="true"><rect x="4.5" y="2" width="15" height="20" rx="3" fill="#0B4278"/><rect x="6.8" y="4.3" width="10.4" height="5" rx="1" fill="#E6F4FF"/><text x="16.3" y="8.4" font-size="4.6" font-weight="700" text-anchor="end" fill="#0B4278" font-family="sans-serif">¥</text><g fill="#9CCBF0"><rect x="7" y="11" width="2.6" height="2.4" rx=".6"/><rect x="10.7" y="11" width="2.6" height="2.4" rx=".6"/><rect x="14.4" y="11" width="2.6" height="2.4" rx=".6"/><rect x="7" y="14.6" width="2.6" height="2.4" rx=".6"/><rect x="10.7" y="14.6" width="2.6" height="2.4" rx=".6"/><rect x="14.4" y="14.6" width="2.6" height="2.4" rx=".6"/><rect x="7" y="18.2" width="2.6" height="2.4" rx=".6"/><rect x="10.7" y="18.2" width="2.6" height="2.4" rx=".6"/></g><rect x="14.4" y="18.2" width="2.6" height="2.4" rx=".6" fill="#F28C2E"/></svg>';
const NOKIN_URL = BETA ? '../nokin/' : './nokin/';
if (BETA && lsGet(LS_DATA) === null && lsGet('deban_data') !== null) lsSet(LS_DATA, lsGet('deban_data'));
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
function loadData() {
  const t = lsGet(LS_DATA);
  if (!t) return Store.fromJson({});
  try { return Store.fromJson(JSON.parse(t)); } catch (e) { return Store.fromJson({}); }
}
let data = loadData();
let simpleMode = false;          // 簡易表示は保存しない（起動し直したら詳細表示から）
let curYm = ymNow();
let ledgerCache = null;
let saveWarned = false;

const pattern = () => data.settings.pattern;
const storeFor = p => p === DAILY_NIGHT ? data.dailyNight : data.sales;
// 拘束時間も隔日用（kousoku）と日勤・夜勤用（kousokuDN）に分けて保存する。今選んでいる勤務の方を使う
const kKey = () => pattern() === DAILY_NIGHT ? 'kousokuDN' : 'kousoku';
const kStore = () => data[kKey()] || {};
/**
 * 乗務の記録がない日か（v81）：出番の日（隔日は自分の班の出番日、日勤・夜勤は平日）でもなく、営収・出・出変出もない日。
 * そういう日の拘束時間は入れ間違いか出変出の入れ忘れなので、合計・回数・チェックには数えず、リストで知らせる（勝手には消さない）
 */
function kousokuNoRecord(d) {
  const dn = pattern() === DAILY_NIGHT, v = ledger().displayValue(d), n = Values.norm(v);
  const sched = dn ? (dow(d) !== 0 && dow(d) !== 6 && !Holidays.isHoliday(d)) : isOwnShift(d);
  return !sched && !(Values.isRevenue(v) || n === '出' || n === '出変出');
}
/** 合計などに数える拘束時間（乗務の記録がない日を除く） */
const kStoreCounted = () => { const ks = kStore(), out = {}; for (const d of Object.keys(ks)) if (!kousokuNoRecord(d)) out[d] = ks[d]; return out; };
function ledger() {
  if (!ledgerCache) ledgerCache = new Ledger(storeFor(pattern()), pattern(), data.hireDate, pattern() === DAILY_NIGHT ? null : ownHist(), otherPaidUsage(pattern()));
  return ledgerCache;
}
/** ほかの勤務（隔日を見ている時は日勤・夜勤、日勤・夜勤を見ている時は隔日）で取った有給。有給残を通しで数えるため */
function otherLedger(p) {
  return p === DAILY_NIGHT ? new Ledger(data.sales, '1', data.hireDate, ownHist()) : new Ledger(data.dailyNight, DAILY_NIGHT, data.hireDate);
}
function otherPaidUsage(p) {
  const o = otherLedger(p);
  return o.paidUsage().map(date => ({ date, days: o.dps }));
}
// 自分の班（隔日）：異動の履歴から、その日の自分の班で出番日を決める。上の「▼」で選ぶ班は、予定を見るためだけ
const ownHist = () => ownHannHistory(data.settings);
const ownHann = d => Shift.hannAt(d, ownHist());
const isOwnShift = d => Shift.isShiftDay(d, ownHann(d));
/** 自分の隔日の班（今が日勤・夜勤なら、その前の最後の隔日の班）。隔日だったことがなければ null */
function ownKakujitsu() {
  const t = todayIso(), ks = ownHist().filter(e => e.hann !== DAILY_NIGHT);
  if (!ks.length) return null;
  const past = ks.filter(e => e.from <= t);
  return (past.length ? past[past.length - 1] : ks[0]).hann;
}
/**
 * 表示のしかた：own＝今の自分の勤務、record＝自分の前の勤務の記録（隔日↔日勤・夜勤）、
 * other＝ほかの班の予定を見ているだけ（自分の営収などは出さず、入力もしない）
 */
function viewMode() {
  const p = pattern(), now = ownHann(todayIso());
  if (p === DAILY_NIGHT) return now === DAILY_NIGHT ? 'own' : 'record';
  if (p !== ownKakujitsu()) return 'other';
  return now === DAILY_NIGHT ? 'record' : 'own';
}
const ownView = () => viewMode() === 'own';
const otherView = () => viewMode() === 'other';
const ownLabel = () => Shift.PATTERN_LABELS[ownHann(todayIso())];
function update(nd, opts) {
  // 乗務しない日（有給・欠勤・休）にした日の拘束時間は自動で消し、消したことを知らせる
  const off = dropOffKousoku(nd); nd = off.data;
  if (off.removed.length) {
    const r = off.removed, msg = `🗑 ${r.slice(0, 3).map(x => `${dMonth(x.d)}/${dDay(x.d)}の拘束時間（${x.t}）`).join('、')}${r.length > 3 ? `ほか${r.length - 3}日` : ''}を消しました`;
    setTimeout(() => toast(msg, true), 0);   // 保存のお知らせの後ろに付け足す
  }
  data = nd; ledgerCache = null;
  if (!lsSet(LS_DATA, JSON.stringify(Store.toJson(data))) && !saveWarned) {
    saveWarned = true;
    toast('⚠️ 保存できませんでした。プライベートブラウズでは保存されません。');
  }
  if (!(opts && opts.noRender)) refreshAll();
}
const updateSettings = f => update(Object.assign({}, data, { settings: f(Object.assign({}, data.settings)) }));

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ===== トースト =====
let toastTimer = null;
let toastAt = 0;
/** add が true で、直前（1秒以内）のお知らせが出ている時は、改行して付け足す */
function toast(msg, add) {
  const t = $('#toast');
  if (add && t.classList.contains('show') && Date.now() - toastAt < 1000) msg = t.textContent + '\n' + msg;
  toastAt = Date.now(); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), Math.max(3000, msg.length * 90));
}

// ===== ダイアログ =====
function openDialog({ title, body, buttons, onMount, dismissable = true }) {
  const ov = document.createElement('div'); ov.className = 'ov';
  ov.innerHTML = `<div class="dlg" role="dialog" aria-modal="true"><div class="dh"></div><div class="db"></div><div class="df"></div></div>`;
  ov.querySelector('.dh').innerHTML = title;
  ov.querySelector('.db').innerHTML = body;
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape' && dismissable) close(); };
  document.addEventListener('keydown', onKey);
  const df = ov.querySelector('.df');
  for (const b of buttons || []) {
    const el = document.createElement('button');
    el.className = 'btn ' + (b.cls === undefined ? 'ghost' : b.cls); el.textContent = b.label;
    if (b.id) el.id = b.id;
    el.addEventListener('click', () => { if (b.onClick) { if (b.onClick(close) !== false) close(); } else close(); });
    df.appendChild(el);
  }
  ov.addEventListener('click', e => { if (e.target === ov && dismissable) close(); });
  document.body.appendChild(ov);
  if (onMount) onMount(ov, close);
  return close;
}
// キーボードが出ても入力画面の「保存」が隠れないよう、画面の見えている範囲に合わせる
if (window.visualViewport) {
  const vv = window.visualViewport;
  const fitView = () => {
    const r = document.documentElement.style;
    r.setProperty('--vvh', vv.height + 'px'); r.setProperty('--vvt', vv.offsetTop + 'px');
    // 横も、いま見えている範囲に合わせる（画面が横にずれていても、ポップアップが真ん中に出るように）
    r.setProperty('--vvw', vv.width + 'px'); r.setProperty('--vvl', vv.offsetLeft + 'px');
  };
  vv.addEventListener('resize', fitView); vv.addEventListener('scroll', fitView); fitView();
}
function showAlert(msg, pensionFrom) {
  openDialog({
    title: '確認してください', body: `<pre>${esc(msg)}</pre>`,
    buttons: pensionFrom != null
      ? [{ label: 'あとで' }, { label: '今すぐ登録', cls: '', onClick: () => { setTimeout(() => pensionDialog(pensionFrom), 0); } }]
      : [{ label: 'OK', cls: '' }]
  });
}
function confirmDialog(title, msg, okLabel, onOk) {
  openDialog({ title: esc(title), body: `<div>${esc(msg)}</div>`, buttons: [{ label: 'やめる' }, { label: okLabel, cls: '', onClick: () => { onOk(); } }] });
}

// ===== 最新の版に強制的に入れ替える（ブラウザが古いファイルを使い続けるとき用） =====
// オフライン用の仕組み（Service Worker）と保存ファイルを消し、URLに印を付けて読み込み直す。データ（localStorage）は消さない
async function forceUpdate() {
  try {
    if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
  } catch (e) { /* 消せなくても読み込み直しは行う */ }
  location.replace(location.pathname + '?r=' + Date.now());
}

// ===== 天気（Open-Meteo。予報8時間キャッシュ＋過去の実況） =====
const Weather = {
  LAT: 35.670738, LON: 139.771963,       // 中央区役所付近
  MAX_AGE: 8 * 3600e3, HIST_INTERVAL: 12 * 3600e3, BACKFILL_DAYS: 365,
  data: {}, loading: false,
  icon(code) {
    if (code === 0) return '☀️';
    if (code === 1 || code === 2) return '🌤️';
    if (code === 3) return '☁️';
    if (code === 45 || code === 48) return '🌫️';
    if (code >= 51 && code <= 67) return '🌧️';
    if (code >= 71 && code <= 77) return '❄️';
    if (code >= 80 && code <= 82) return '🌦️';
    if (code >= 95 && code <= 99) return '⛈️';
    return '';
  },
  read(k) { try { return JSON.parse(lsGet(k) || 'null'); } catch (e) { return null; } },
  loadCached() {
    const c = Weather.read('wx_cache'), h = Weather.read('wx_hist');
    Weather.data = Object.assign({}, c && c.data, h);    // 過去日付は実況を優先
  },
  async getJson(url, ms) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
    try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? await r.json() : null; }
    catch (e) { return null; } finally { clearTimeout(t); }
  },
  arr: (daily, name, sfx) => daily[name + sfx] || daily[name] || null,
  num: (a, i) => (a && i < a.length && a[i] != null) ? a[i] : null,
  async fetchOne(model) {
    let url = `https://api.open-meteo.com/v1/forecast?latitude=${Weather.LAT}&longitude=${Weather.LON}` +
      '&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum' +
      '&timezone=Asia%2FTokyo&forecast_days=16&past_days=7';
    if (model) url += '&models=' + model;
    const j = await Weather.getJson(url, 8000);
    const daily = j && j.daily; if (!daily || !daily.time) return null;
    const sfx = model ? '_' + model : '', A = n => Weather.arr(daily, n, sfx), N = Weather.num;
    const codes = A('weathercode'), tmax = A('temperature_2m_max'), tmin = A('temperature_2m_min'), prob = A('precipitation_probability_max'), sum = A('precipitation_sum');
    const out = {};
    daily.time.forEach((t, i) => {
      const code = N(codes, i), d = parseDate(t); if (code == null || !d) return;
      out[d] = { code, max: N(tmax, i), min: N(tmin, i), precip_prob: N(prob, i), precip_sum: N(sum, i) };
    });
    return out;
  },
  async fetchForecast() {
    const [jma, best] = await Promise.all([Weather.fetchOne('jma_seamless'), Weather.fetchOne(null)]);
    if (!jma) return best; if (!best) return jma;
    const out = Object.assign({}, best);
    for (const [d, j] of Object.entries(jma)) {
      const b = out[d];
      out[d] = !b ? j : { code: j.code, max: j.max ?? b.max, min: j.min ?? b.min, precip_prob: j.precip_prob ?? b.precip_prob, precip_sum: j.precip_sum ?? b.precip_sum };
    }
    return out;
  },
  async fetchHistory(start, end) {
    if (start > end) return null;
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${Weather.LAT}&longitude=${Weather.LON}` +
      `&start_date=${start}&end_date=${end}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=Asia%2FTokyo`;
    const j = await Weather.getJson(url, 15000);
    const daily = j && j.daily; if (!daily || !daily.time) return null;
    const N = Weather.num, out = {};
    daily.time.forEach((t, i) => {
      const code = N(daily.weathercode, i), d = parseDate(t); if (code == null || !d) return;
      out[d] = { code, max: N(daily.temperature_2m_max, i), min: N(daily.temperature_2m_min, i), precip_prob: null, precip_sum: N(daily.precipitation_sum, i) };
    });
    return out;
  },
  async refresh(force) {
    if (Weather.loading) return;
    Weather.loading = true; renderSettingWeatherBtn();
    try {
      const now = Date.now();
      const c = Weather.read('wx_cache');
      if (force || !c || now - c.ts >= Weather.MAX_AGE) {
        const f = await Weather.fetchForecast();
        if (f) lsSet('wx_cache', JSON.stringify({ ts: now, data: f }));
      }
      const checked = Number(lsGet('wx_hist_checked') || 0);
      if (force || now - checked >= Weather.HIST_INTERVAL) {
        const hist = Weather.read('wx_hist') || {};
        const yesterday = addDays(todayIso(), -1);
        const keys = Object.keys(hist).sort(); const last = keys[keys.length - 1];
        const start = !last ? addDays(todayIso(), -Weather.BACKFILL_DAYS) : last < yesterday ? addDays(last, 1) : null;
        if (start) {
          const got = await Weather.fetchHistory(start, yesterday);
          if (got) {
            if (Object.keys(got).length) lsSet('wx_hist', JSON.stringify(Object.assign(hist, got)));
            lsSet('wx_hist_checked', String(Date.now()));
          }
        }
      }
      Weather.loadCached();
      if (force) toast(Object.keys(Weather.data).length ? '天気を更新しました' : '天気を取得できませんでした');
      refreshMonths();
    } finally { Weather.loading = false; renderSettingWeatherBtn(); }
  }
};

// ===== 入力（AppViewModel.submit） =====
/**
 * 今の画面（隔日／日勤・夜勤）と、その日の自分の勤務が違う時の説明。同じなら null。
 * 隔日の画面で日勤・夜勤になった後の日、日勤・夜勤の画面で隔日だった日には入力しない
 */
function wrongWorkDay(d) {
  const dnView = pattern() === DAILY_NIGHT, dnDay = ownHann(d) === DAILY_NIGHT;
  if (dnView === dnDay) return null;
  return dnDay ? 'この日は日勤・夜勤の日です。日勤・夜勤の画面で入力してください。'
    : `この日は隔日（${Shift.PATTERN_LABELS[ownHann(d)]}）の日です。隔日の画面で入力してください。`;
}
/** 日勤・夜勤で有給を取れない日（土日祝） */
function paidBlockedDay(date) { const w = dow(date); return w === 0 || w === 6 || Holidays.isHoliday(date); }
function saveValue(date, value) {
  const p = pattern();
  const store = Object.assign({}, storeFor(p)); store[date] = value;
  update(Object.assign({}, data, p === DAILY_NIGHT ? { dailyNight: store } : { sales: store }));
}
function submit(date, raw) {
  const value = Values.normalizeInput(raw);
  if (value === null) return { ok: false, msg: '営収は6桁（999,999円）までの数字で入力してください' };
  const p = pattern(), led = ledger();
  let info = null;
  const wrong = wrongWorkDay(date);
  if (wrong && value !== '') return { ok: false, msg: '⚠️ ' + wrong };
  if (Values.isAbsent(value) && p !== DAILY_NIGHT && !isOwnShift(date)) return { ok: false, msg: '⚠️ 欠勤は出番日にのみ入力できます。' };
  if (Values.isPaid(value) && p !== DAILY_NIGHT && !isOwnShift(date)) return { ok: false, msg: '⚠️ 有給は出番日にのみ入力できます。' };
  // 出番変更：出変出は出番でない日（乗務する先の日）だけ、隔日の休（出変休）は出番日（移す前の日）だけ
  if (value === '出変出' && p !== DAILY_NIGHT && isOwnShift(date)) return { ok: false, msg: '⚠️ 出番日には出変出を入力できません（出変出は、出番でない日に乗務する時に入れます）。' };
  if (Values.isWork(value) && p !== DAILY_NIGHT && !isOwnShift(date)) return { ok: false, msg: '⚠️ 出は出番日にのみ入力できます（出番でない日に乗務する時は「出変出」を入れます）。' };
  if (Values.isOff(value) && p !== DAILY_NIGHT && !isOwnShift(date)) return { ok: false, msg: '⚠️ 出変休は出番日にのみ入力できます（出番を別の日に移した時に、移す前の日に入れます）。' };
  if (value === '出変出' && p === DAILY_NIGHT && !paidBlockedDay(date)) return { ok: false, msg: '⚠️ 日勤・夜勤は平日に出変出を入力できません（もともと出番の日です）。' };
  if (Values.isPaid(value) && p === DAILY_NIGHT && paidBlockedDay(date)) return { ok: false, msg: '⚠️ 日勤・夜勤は土日祝に有給を取得できません。' };
  if (Values.isAbsent(value) && p === DAILY_NIGHT && paidBlockedDay(date)) return { ok: false, msg: '⚠️ 日勤・夜勤は土日祝に欠勤を入力できません（もともと休みの日です）。' };
  // 公出消の付け直しを知らせるため、入れる前の公出消の日を覚えておく（公出消は日付の早い有給から）
  const ym = Shift.periodMonthOf(date), before = led.consumedPaidIn(ym);
  const save = () => { saveValue(date, value); return paidNote(date, value, ym, before); };
  if (Values.isPaid(value)) {
    const warns = []; let pensionFrom = null;
    if (!data.hireDate) warns.push('入社年月日が未入力です。設定画面で入力してください。');
    const c = led.checkPaid(date);
    if (c.type === 'blocked') return { ok: false, msg: '⚠️ ' + c.reason };   // 何も保存しない
    const payYm = Shift.periodMonthOf(date);
    if (c.type !== 'consumed' && !Pension.entryFor(data.settings.pensionHistory, payYm)) {
      warns.push(`${ymJp(payYm)}分の標準報酬月額が未登録です。このままだと有給手当が0円で計算されます。給与明細の「厚生年金」の額を登録してください。`);
      pensionFrom = Pension.latestChangeMonth(payYm);
    }
    if (warns.length) {
      info = save();
      showAlert((info ? info + '\n\n' : '') + '⚠️ ' + warns.join('\n\n⚠️ '), pensionFrom);
      return { ok: true, msg: null };
    }
  }
  return { ok: true, msg: save() };
}
/**
 * 保存したあとのお知らせ：入れた有給が公出消になったか、ほかの日の公出消・有給が入れ替わったか。
 * 公出消は「その期間の日付の早い有給から公出の数だけ」なので、前の日に有給を入れると後ろの日が有給に変わることがある
 */
function paidNote(date, value, ym, before) {
  const led = ledger(), after = led.consumedPaidIn(ym), md = d => `${dMonth(d)}/${dDay(d)}`;
  const out = [];
  if (Values.isPaid(value) && after.has(date)) out.push('🔶 公出を1回取り消しました（有給残は減りません）。');
  if (Values.isAbsent(value) && after.has(date)) out.push('🔶 公出がある期間なので公出消になりました（欠勤にはなりません）。');
  const back = [], toConsumed = [];
  for (const d of Shift.datesOf(ym)) {
    const v = led.store[d] == null ? '' : led.store[d];
    if (d === date || !(Values.isPaid(v) || Values.isAbsent(v))) continue;
    const w = Values.isPaid(v) ? '有給' : '欠勤';
    if (before.has(d) && !after.has(d)) back.push(`${md(d)}が公出消から${w}に`);
    if (!before.has(d) && after.has(d)) toConsumed.push(`${md(d)}が${w}から公出消に`);
  }
  if (back.length) out.push(`🔁 ${back.join('、')}変わりました。`);
  if (toConsumed.length) out.push(`🔁 ${toConsumed.join('、')}変わりました。`);
  if ((back.length || toConsumed.length) && after.size) out.push(`（公出消は欠勤が先、次に日付の早い有給：${[...after].sort().map(md).join('・')}）`);
  return out.length ? out.join('\n') : null;
}

/** 日勤・夜勤：未入力の日に初期値（平日=出、土日祝=休）を入れる（表示中の前月〜翌月） */
function fillDailyNightDefaults() {
  if (pattern() !== DAILY_NIGHT) return false;
  const store = Object.assign({}, data.dailyNight); let changed = false;
  for (let d = atDay(curYm - 1, 1), end = atEnd(curYm + 1); d <= end; d = addDays(d, 1)) {
    if (!(d in store) && ownHann(d) === DAILY_NIGHT) { store[d] = Shift.dailyNightDefault(d); changed = true; }   // 自分が日勤・夜勤だった日だけ
  }
  if (changed) update(Object.assign({}, data, { dailyNight: store }));
  return changed;
}
function setPattern(p) {
  updateSettings(s => p === DAILY_NIGHT ? Object.assign(s, { pattern: p }) : Object.assign(s, { pattern: p, hann: p }));
  fillDailyNightDefaults();
}

// ===== カレンダー =====
function valueColor(v, dn) {
  const n = Values.norm(v);
  const c = dn ? '--dn-' : '--c-';   // 日勤・夜勤は水色系の別の色
  if (Values.isRevenue(v)) return `var(${c}revenue)`;
  if (dn && n === '出') return 'var(--dn-work)';
  if (n === '有給' || n === '有休' || n === '公出消') return `var(${c}paid)`;
  if (n === '欠勤') return `var(${c}absent)`;
  return null;
}
// 古い書き方（出変・休変）も今の言い方で出す（v92）
const shortValue = v => Values.isRevenue(v) ? yen(Values.revenue(v)) : (Values.norm(v) === '出変出' ? '出変出' : v);
/** 画面に出す文字：隔日の出番日の「休」は「出変休」（出番変更で休みになった日）と出す。保存する値は「休」のまま */
const dayLabel = (d, v, p) => p !== DAILY_NIGHT && Values.isOff(v) && isOwnShift(d) ? '出変休' : shortValue(v);
/** 自分の班の表示の時のマスの色：乗務する日（出番日で出変休でない日、出番でない日の出変出・出・営収）は、その日の自分の班の色 */
function ownBg(d, value) {
  const n = Values.norm(value || ''), col = Shift.PATTERN_COLORS[ownHann(d)];
  if (isOwnShift(d)) {
    // 背景は「乗務するか」だけで決める（v86）：乗務しない日（出変休・公出消・有給・欠勤）は白。休んだ理由はラベルの色で見せる
    if (Values.isOff(value || '') || n === '公出消' || Values.isPaid(value || '') || n === '欠勤') return '#fff';
    return col;   // 乗務する出番日
  }
  return n === '出変出' || n === '出' || Values.isRevenue(value || '') ? col : '#fff';
}
/**
 * 隔日（自分の班の表示）と日勤・夜勤のラベルの色（v86〜v88。日勤・夜勤は有給・欠勤・公出消だけ）。有給＝濃い緑、欠勤＝赤、公出消＝オレンジ、出変休＝灰色、出変出＝その日の自分の班の色。
 * 有給は4班などの薄い緑の班の色（出変出）と見分けるため濃い緑
 * ほかは null（今までの色）
 */
function labelColors(d, value, dn) {
  const n = Values.norm(value || '');
  if (n === '有給' || n === '有休') return ['#2E7D32', '#fff'];
  if (n === '欠勤') return ['#E53935', '#fff'];
  if (n === '公出消') return ['#FFD9A8', '#9A4A00'];
  if (dn) return null;   // 日勤・夜勤は有給・欠勤・公出消だけ（v88）
  if (n === '出変出') return [Shift.PATTERN_COLORS[ownHann(d)], '#222'];
  if (Values.isOff(value || '') && isOwnShift(d)) return ['#D9D9D9', '#333'];   // 出変休
  return null;
}
const union = (a, b) => new Set([...a, ...b]);
/** 設定の「表示」：マスに出すもの（wx＝天気予報、drv＝出番班、duty＝当直、rev＝営収の金額、hen＝「変」、mark＝㋱㊒）。初めは全部出す。外したものだけ settings.hide に入れる（v104） */
const DISP_ITEMS = [['wx', '天気予報'], ['drv', '出番班'], ['duty', '当直'], ['rev', '営収'], ['hen', '<span class="hvm">変</span>'],   // 変はカレンダーと同じ印で見せる（v109）
  ['mark', '㋱㊒'],   // rev・mark は v105、変を営収から分けたのは v108
  ['sp', '期間情報'], ['sc', '回数集計'], ['sk', '拘束集計'], ['ss', '営収集計']];   // カレンダーの下の集計。画面と同じ順（v106、拘束集計は v107）
const showOpt = k => !(data.settings.hide || {})[k];

function cellHtml(d, led, red, marks, today, simple, other) {
  const p = led.pattern, dn = p === DAILY_NIGHT;
  const value = other ? '' : led.displayValue(d);   // ほかの班の予定を見ている時は、自分の記録を出さない
  const w = dow(d), hol = Holidays.isHoliday(d), closing = dDay(d) === 18 && !simple;
  // 簡易表示（人に送る用）は「出番か休みか」だけ：出番＝同じ色、休み（休・有給・欠勤・公出消）＝白
  const n = Values.norm(value);
  const work = Values.isRevenue(value) || n === '出' || n === '出変出';
  const off = n === '休' || n === '休み' || n === '欠勤' || Values.isPaid(value) || n === '公出消' || Values.isOff(value || '');   // 出変休も休み
  // 出番を移して乗務した日（出番でない日に営収・出）：ラベルが金額に変わっても分かるよう、班（2段目）の横に「変」を付ける（v89。v90 で日付の横から移した：天気が隠れるため）
  const movedMark = !dn && !simple && !other && !otherView() && !isOwnShift(d) && (Values.isRevenue(value) || n === '出');
  const bg = simple
    ? (dn ? (work ? 'var(--dn-work)' : '#fff')
      : otherView() ? (Shift.isShiftDay(d, p) ? Shift.PATTERN_COLORS[p] : '#fff')   // ほかの班の予定：その班の出番日だけ色（v102）
      : ((isOwnShift(d) && !off) || work ? Shift.PATTERN_COLORS[ownHann(d)] : '#fff'))
    : dn ? (labelColors(d, value, true) ? '#fff' : (valueColor(value, true) || '#fff')) :   // 日勤・夜勤も乗務しない日（有給・欠勤・公出消）は白（v88）
      (!otherView() ? ownBg(d, value) : (Shift.isShiftDay(d, p) ? Shift.PATTERN_COLORS[p] : '#fff'));
  const dnCls = ['dn', hol ? 'hol' : '', d === today ? 'td' : '', w === 0 ? 'su' : '', w === 6 ? 'sa' : ''].join(' ');
  const wx = Weather.data[d]; const wxIcon = wx && showOpt('wx') ? Weather.icon(wx.code) : '';
  // 出変出の日も、ほかの乗務する日と同じ塗りつぶし（v86 で中抜きの枠をやめた。「出変出」のラベルで分かる）
  // 締め日（18日）はマスの上に「締め日」の帯を付ける（v91。前は日付を &lt;18&gt; にしていたが目立たなかった）
  let h = `<div class="cell day${red.has(d) && !simple ? ' red' : ''}${closing ? ' clday' : ''}" data-d="${d}" style="background:${bg}">` +
    (closing ? '<div class="clb">締め日</div>' : '') +
    `<div class="r1"><span class="${dnCls}">${dDay(d)}</span><span class="sp"></span>` +
    (wxIcon ? `<span class="wx">${wxIcon}</span>` : '') + '</div>';
  if (simple) return h + '</div>';   // 金額・有給・欠勤などの文字は出さない
  const hideRev = !showOpt('rev') && Values.isRevenue(value);   // 営収を出さない設定：金額の欄は空の白にする（v105）
  const hideBox = !showOpt('rev') && (hideRev || !dayLabel(d, value, p));   // 営収を出さない時は、文字のない入力欄も隠す（ラベルのある日は残す。v106）
  const vbg = dn ? 'rgba(255,255,255,.13)' : hideRev ? '#fff' : (valueColor(value, false) || '#fff');
  const lc = other ? null : labelColors(d, value, dn);
  const vst = lc ? `background:${lc[0]};color:${lc[1]};font-weight:700` : `background:${vbg}`;
  const memo = other ? '' : (data.memos || {})[d];
  if (other) marks = new Map();
  // ㊒（有給付与日）は乗務の班の後ろに付ける
  h += `<div class="drv">${showOpt('drv') ? Shift.workingDrivers(d) : ''}${movedMark && showOpt('hen') ? '<span class="hvm" title="出番を移して乗務した日（出変出）">変</span>' : ''}${marks.has(d) && showOpt('mark') ? '<span class="gm">㊒</span>' : ''}</div><div class="duty">${showOpt('duty') ? Shift.dutyOfficer(d) : ''}${memo && showOpt('mark') ? '<span class="mm" title="メモあり">㋱</span>' : ''}</div>` +
    `<div class="val${Values.isRevenue(value) && !hideRev ? ' rev' : ''}" style="${vst}${other || hideBox ? ';visibility:hidden' : ''}">${hideRev ? '' : esc(dayLabel(d, value, p))}</div></div>`;
  return h;
}

/** 拘束集計の行：合計／上限、残り、平均、最長、この先の見込み。入力がない期間は出さない（今の期間だけ案内を出す） */
function kousokuItems(s, p) {
  const dn = p === DAILY_NIGHT, ps = s.periodStart, pe = s.periodEnd, today = todayIso();
  const k = Kousoku.summary(kStoreCounted(), ps, pe, dn);
  const it = (t, cls) => `<span class="${cls || ''}">${esc(t)}</span>`;
  const klink = `<button class="paidlink chip" data-kl="${s.ym}">⏱ 拘束時間リスト</button>`;
  if (!k.count) return today >= ps && today <= pe ? [`<span class="c-gray" style="white-space:normal">未入力（「営収取込」で一緒に読み取れます）</span>`, `<span>${klink}</span>`] : null;
  const F = Kousoku.fmt, out = [];
  out.push(`<span><b>合計 ${F(k.total)}</b>／${F(k.limit)}</span>`, `<span>${klink}</span>`);   // チップは別の部品にして、狭い画面では次の行へ回す
  if (k.total > k.limit) out.push(it(`⚠ 上限を${F(k.total - k.limit)}超えています`, 'c-alert b'));
  else out.push(it(`残り ${F(k.limit - k.total)}`));
  out.push(it(`平均 ${F(k.avg)}／回（${k.count}回）`));
  out.push(it(`最長 ${Kousoku.label(k.max)}（${dMonth(k.maxDay)}/${dDay(k.maxDay)}）`));
  // この先の見込み：まだ拘束時間が入っていない、これからの出番の日 × 平均
  if (today <= pe) {
    const led = ledger(); let rest = 0;
    for (let d = today > ps ? today : ps; d <= pe; d = addDays(d, 1)) {
      if (kStore()[d]) continue;
      const v = led.displayValue(d), n = Values.norm(v);
      if (Values.isPaid(v) || Values.isAbsent(v) || n === '休' || n === '休み' || n === '公出消') continue;
      const work = dn ? (dow(d) !== 0 && dow(d) !== 6 && !Holidays.isHoliday(d)) : isOwnShift(d);
      if (work || n === '出' || n === '出変出' || Values.isRevenue(v)) rest++;
    }
    if (rest > 0) {
      const est = k.total + k.avg * rest;
      out.push(it(`見込み 約${Math.round(est / 60)}時間（あと${rest}回）`, est > k.limit ? 'c-alert b' : ''));
    }
  }
  // 1回ごとのチェック：同じ内容ごとに日付をまとめる（「13時間超え（延長）」は回数だけ）
  const groups = {};
  for (const d of Object.keys(k.checks).sort()) for (const c of k.checks[d]) {
    const key = c.text.replace(/（次回.*）$/, '').replace(/週\d+回目/, '週4回以上');
    (groups[key] = groups[key] || { level: c.level, ds: [], hint: '' }).ds.push(d);
    if (c.text !== key && /次回/.test(c.text)) groups[key].hint = c.text.slice(key.length);
  }
  for (const [key, g] of Object.entries(groups)) {
    const ds = g.ds.map(d => `${dMonth(d)}/${dDay(d)}`).join('、');
    if (key === '13時間超え（延長）') out.push(it(`13時間超え（延長）${g.ds.length}回：${ds}`, 'c-orange'));
    else out.push(it(`${g.level === 'red' ? '⚠ ' : ''}${key}${g.hint}：${ds}`, g.level === 'red' ? 'c-alert b' : 'c-orange b'));
  }
  return out;
}
function summaryHtml(s, p) {
  const it = (t, cls) => `<span class="${cls || ''}">${esc(t)}</span>`;
  const row = (label, items) => `<div class="srow"><div class="slabel">${label}</div><div class="sitems">${items.join('')}</div></div>`;
  const ps = s.periodStart, pe = s.periodEnd;
  // 隔日の集計は、その期間の自分の班（期間の終わりの日の班）で出す
  const r1 = [it(`${Shift.PATTERN_LABELS[s.dailyNight || ownHann(pe) === DAILY_NIGHT ? p : ownHann(pe)]}：${dMonth(ps)}/${dDay(ps)}～${dMonth(pe)}/${dDay(pe)}`)];
  const ylink = `<span><button class="paidlink chip" data-yt="${ymY(s.ym)}">📅 年間出番表</button></span>`;
  if (s.dailyNight) { r1.push(it(`責任出番：${s.base}出番`)); r1.push(it(`平日${s.weekdays}日（祝${s.weekdayHolidays}）土${s.saturdays} 日${s.sundays}`)); }
  else {
    // 公出を取り消した（公出消の日がある）時は、それが分かるように書く（v77）
    const kc = Math.min(s.consumedPaid || 0, s.shiftExtra);
    // v94：取り消した分を引いた数を合計にし、「−公出消」はマスや回数集計と同じオレンジで出す
    r1.push(`<span>${esc(`合計：${s.shiftTotal - kc}出番＝${s.shiftBase}出番＋公出${s.shiftExtra}`)}${kc ? `<b class="c-orange">−公出消${kc}</b>` : ''}</span>`);
    // 締め日をまたいで出番を移した時など、班の決まった出番日の数と違う時は、その差を添える
    if (s.shiftChange) r1.push(it(`出番変更${s.shiftChange > 0 ? '＋' : '−'}${Math.abs(s.shiftChange)}`, 'b'));
    // 締め日を過ぎた期間に、何も入っていない出番日が残っていたら知らせる（出変休などの入れ忘れ）
    // 出番を移したのに、移す前の出番日に出変休がない日（過去の期間も）。ボタンで出変休にできる
    if (s.missedOff.length) r1.push(`<span class="c-alert" style="white-space:normal">⚠ 出変休の入れ忘れ？ ${s.missedOff.map(x => `${dMonth(x.date)}/${dDay(x.date)}（${dMonth(x.moved)}/${dDay(x.moved)}に乗務）<button class="paidlink chip" data-off="${x.date}">出変休にする</button>`).join(' ')}</span>`);
    if (s.blankShiftDays.length) r1.push(it(`⚠ 空欄の出番日：${s.blankShiftDays.map(d => `${dMonth(d)}/${dDay(d)}`).join('・')}（休んだ日なら出変休・有給・欠勤を入れてください）`, 'c-alert'));
  }
  r1.push(ylink);
  if (!s.dailyNight) r1.push(`<span><button class="paidlink chip" data-legend>❓ マスの見かた</button></span>`);
  const r2 = [];
  if (s.dailyNight) {
    // 日勤・夜勤も単位を「出番」にそろえる（v85）
    r2.push(it(s.scheduledExtra > 0 ? `予定：${s.scheduledBase}出番＋公出${s.scheduledExtra}` : `予定：${s.scheduledWork}出番`));
    r2.push(it(`乗務：${s.actualWork}出番` + (s.actualExtra > 0 ? `（公出${s.actualExtra}）` : '')));
    r2.push(it(`欠勤：${s.absent}出番`, 'c-red b'));
    r2.push(it(`有給：${s.paid}出番`, 'c-paid b'));
    if (s.consumedPaid > 0) r2.push(it(`公出取消し：${s.consumedPaid}出番`, 'c-orange b'));
  } else {
    // 隔日は単位を「出番」にそろえる（v84）
    r2.push(it(`乗務：${s.baseShifts}出番`)); r2.push(it(`乗務した公出：${s.extraCount}出番`));
    r2.push(it(`欠勤：${s.absent}出番`, 'c-red b')); r2.push(it(`有給：${s.paid}出番`, 'c-paid b'));
    if (Shift.isNewRulePeriod(s.ym) && s.consumedPaid > 0) r2.push(it(`公出取消し：${s.consumedPaid}出番`, 'c-orange b'));
  }
  if (s.remainingToClear <= 0) { const over = -s.remainingToClear; r2.push(it('責任出番：クリア' + (s.dailyNight && over > 0 ? `（+${over}）` : ''), 'c-green b')); }
  else r2.push(it(`クリアまで：${s.remainingToClear}出番`, 'c-blue b'));   // 目標の数なので良い・悪いの色にしない（v88）
  // 有給残はタップすると有給取得のリストを出す
  // リンクは「有給取得リスト」の部分だけ
  const plink = `<button class="paidlink chip" data-paid="${s.ym}">🌴 有給取得リスト</button>`;
  if (!s.hasHireDate) r2.push(`<span class="c-gray">有給残：--${plink}</span>`);
  else r2.push(`<span><b class="c-paid">有給残：${s.paidRemaining ? s.paidRemaining.shifts : 0}出番</b>${plink}</span>`);
  if (s.dailyNight && s.shortage > 0) r2.push(it(`⚠ 予定が${s.shortage}出番不足`, 'c-alert b'));
  const r3 = [];
  if (!s.dailyNight || s.extraCount > 0) { r3.push(it(`出番：${yen(s.baseRevenue)}円`)); r3.push(it(`公出：${yen(s.extraRevenue)}円`)); }
  r3.push(it(`月間：${yen(s.totalRevenue)}円`, 'b'));
  // ボタンは金額の下の行にまとめて並べる（画面の幅で折り返し方が変わらないように）
  r3.push(`<div class="sbtns"><button class="salbtn" data-sal="${s.ym}"><span class="ic">💴</span>給料計算</button><button class="salbtn rvbtn" data-rv="${s.ym}"><span class="ic">📷</span>営収取込</button><a class="salbtn nkbtn" href="${NOKIN_URL}"><span class="ic">${CALC_SVG}</span>納金電卓</a></div>`);
  const rk = kousokuItems(s, p);
  // 設定の「表示」で外した集計は出さない（v106）。全部外れたら枠ごと出さない
  const rows = (showOpt('sp') ? row('期間情報', r1) : '') + (showOpt('sc') ? row('回数集計', r2) : '') + (rk && showOpt('sk') ? row('拘束集計', rk) : '') + (showOpt('ss') ? row('営収集計', r3) : '');
  return rows ? `<div class="sum">${rows}</div>` : '';
}

const HOME_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>';
function monthInner(ym) {
  const led = ledger(), p = pattern(), simple = simpleMode;   // 隔日にも簡易表示（v102）：集計を隠す
  const cellSimple = simple && p === DAILY_NIGHT;   // マスの中を簡単にするのは日勤・夜勤だけ。隔日はマスの中はそのまま（v103）
  const other = otherView();
  const red = other ? new Set() : union(led.publicDutyDates(ym), led.publicDutyDates(ym + 1));
  const marks = led.allGrantMarks, today = todayIso();
  const offset = dow(atDay(ym, 1)), len = monthLen(ym), rows = Math.ceil((offset + len) / 7);
  let g = '';
  for (let i = 0; i < rows * 7; i++) {
    const day = i - offset + 1;
    g += (day >= 1 && day <= len) ? cellHtml(atDay(ym, day), led, red, marks, today, cellSimple, other) : '<div class="cell"></div>';
  }
  const grid = `<div class="grid${cellSimple ? ' simple' : ''}">${g}</div>`;
  return (ym === ymNow()
    ? `<div class="nowbox"><div class="mtitle now">${ymJp(ym)}<span class="nowtag">今月</span></div>${grid}</div>`
    : `<div class="monbox"><div class="mtitle other">${ymJp(ym)}<button class="homebtn" data-home aria-label="今月へ戻る">${HOME_SVG}</button></div>${grid}</div>`) +
    (simple ? '' : other ? otherSummaryHtml(ym, p) : summaryHtml(led.summary(ym), p));
}
/** 「❓ マスの見かた」：隔日のマスの色・線・枠の意味を、見本のマスと一緒に出す */
function showLegend() {
  const col = Shift.PATTERN_COLORS[ownHann(todayIso())] || Shift.PATTERN_COLORS['1'];
  const box = (style, inner) => `<div style="position:relative;flex:none;width:46px;height:38px;border:.5px solid #bbb;border-radius:3px;${style}">${inner || ''}</div>`;
  // ラベルの見本：白いマスの下にラベル
  const lab = (text, c) => box('background:#fff', `<span style="position:absolute;left:3px;right:3px;bottom:3px;font-size:10px;line-height:15px;text-align:center;border:1px solid #999;border-radius:3px;background:${c[0]};color:${c[1]};font-weight:700">${text}</span>`);
  const rows = [
    [box(`background:${col}`), '<b>乗務する日</b>（出番日・出変出）'],
    [box('background:#fff'), '<b>乗務しない日</b>（出番でない日・休んだ日）。休んだ理由はラベルの色で分かります'],
    [lab('出変休', ['#D9D9D9', '#333']), '<b>出変休</b>：出番日だったが、出番を別の日に移した日'],
    [lab('出変出', [col, '#222']), '<b>出変出</b>：出番を移して乗務する（した）日。出変休と2つで1組'],
    [box(`background:${col}`, '<span style="position:absolute;right:4px;top:11px" class="hvm">変</span>'), '<b>変</b>：出変出の日に営収を入れた日（出番を移して乗務した日）'],
    [lab('有給', ['#2E7D32', '#fff']), '<b>有給</b>：出番に数える（有給残が減る）'],
    [lab('欠勤', ['#E53935', '#fff']), '<b>欠勤</b>：出番に数えない（責任出番が足りなくなる）'],
    [lab('公出消', ['#FFD9A8', '#9A4A00']), '<b>公出消</b>：公出がある期間に休んだ日（有給残も欠勤も減らない）'],
    [box('background:#fff;box-shadow:inset 0 0 0 2.5px red'), '<b>赤枠</b>：公出の日（期間の後ろの出番から数える）'],
    [box('background:#fff', '<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--orange);font-weight:700">㊒</span>'), '有給が付与される日'],
    [box('background:#fff', '<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-weight:700">㋱</span>'), 'メモがある日']
  ];
  openDialog({
    title: 'マスの見かた（隔日）',
    body: rows.map(([b, t]) => `<div style="display:flex;align-items:center;gap:10px;margin:6px 0;font-size:14px">${b}<div>${t}</div></div>`).join('') +
      '<div style="font-size:13px;color:#666;margin-top:6px">※ 出番を移した時は、移す前の出番日に「出変休」、乗務する日に「出変出」を入れます。片方を入れると、もう片方をどこに入れるか聞きます。</div>',
    buttons: [{ label: '閉じる', cls: '' }]
  });
}
/** ほかの班の予定を見ている時の集計欄：その班の予定の日数だけ */
function otherSummaryHtml(ym, p) {
  if (!showOpt('sp')) return '';   // 設定の「表示」で期間情報を外した時（v106）
  const ps = Shift.periodStart(ym), pe = Shift.periodEnd(ym);
  const total = Shift.shiftDaysInPeriod(ym, p).length, base = Shift.baseLimit(ymM(ym), false);
  return `<div class="sum"><div class="srow"><div class="slabel">期間情報</div><div class="sitems">` +
    `<span>${esc(Shift.PATTERN_LABELS[p] || p)}の予定：${dMonth(ps)}/${dDay(ps)}～${dMonth(pe)}/${dDay(pe)}</span>` +
    `<span>合計：${total}出番＝${Math.min(total, base)}出番＋公出${Math.max(0, total - base)}</span>` +
    `<span><button class="paidlink chip" data-yt="${ymY(ym)}">📅 年間出番表</button></span></div></div></div>`;
}

const monthsEl = $('#months');
let rangeStart = 0, rangeEnd = -1;
const CHUNK = 6;
function makeSection(ym) {
  const s = document.createElement('section'); s.className = 'month'; s.dataset.ym = ym; s.innerHTML = monthInner(ym); return s;
}
function headerBottom() { return $('#top').getBoundingClientRect().bottom; }
function buildRange(center) {
  rangeStart = center - CHUNK; rangeEnd = center + CHUNK;
  monthsEl.textContent = '';
  for (let ym = rangeStart; ym <= rangeEnd; ym++) monthsEl.appendChild(makeSection(ym));
}
function sectionOf(ym) { return monthsEl.querySelector(`section[data-ym="${ym}"]`); }
// ===== 有給取得のリスト（有給残をタップ）=====
/** 有給の日を付与期間ごとにまとめて表示。日付を押すとカレンダーのその日へ移動する */
/**
 * 年間出番表：給料の月（前月19日〜その月18日）ごとに、日勤・夜勤と1〜5班の出番の日数を並べる。
 * 日勤・夜勤は土日祝を除いた日数。責任出番を超える月は、超えた分（公出）を「+1」のように添える
 */
function showYearTable(year) {
  const cols = [DAILY_NIGHT, '1', '2', '3', '4', '5'], cur = pattern(), nowYm = Shift.periodMonthOf(todayIso());
  const count = (ym, c) => c === DAILY_NIGHT
    ? Shift.datesOf(ym).filter(d => dow(d) !== 0 && dow(d) !== 6 && !Holidays.isHoliday(d)).length
    : Shift.shiftDaysInPeriod(ym, c).length;
  const PC = Shift.PATTERN_COLORS;
  // 1本の行の中で、左から日勤・夜勤 → 1班 → … → 5班 の色へなめらかに変わるグラデーション
  const rowBg = `linear-gradient(90deg, #F1F4F7 0 15%, ${PC[DAILY_NIGHT]} 22%, ${PC['1']} 36%, ${PC['2']} 50%, ${PC['3']} 64%, ${PC['4']} 78%, ${PC['5']} 93%)`;
  // 自分の列の両側の線（班の色を濃くしたもの）
  const LINE = { [DAILY_NIGHT]: '#E0A050', '1': '#E58BC0', '2': '#A98BE0', '3': '#4FB8CC', '4': '#6CC07E', '5': '#C2C24E' };
  const mineCss = cols.includes(cur) ? `box-shadow: inset 2px 0 0 ${LINE[cur]}, inset -2px 0 0 ${LINE[cur]};` : '';
  const html = y => {
    const tot = Object.fromEntries(cols.map(c => [c, 0]));
    let rows = '';
    for (let m = 1; m <= 12; m++) {
      const ym = YM(y, m), ps = Shift.periodStart(ym), pe = Shift.periodEnd(ym);
      rows += `<tr${ym === nowYm ? ' class="now"' : ''} style="background:${rowBg}"><th>${m}月<small>${dMonth(ps)}/${dDay(ps)}〜<wbr>${dMonth(pe)}/${dDay(pe)}</small></th>` + cols.map(c => {
        const n = count(ym, c), base = Shift.baseLimit(m, c === DAILY_NIGHT); tot[c] += n;
        return `<td${c === cur ? ` style="font-weight:700;${mineCss}"` : ''}>${n}${n > base ? `<sup>+${n - base}</sup>` : ''}</td>`;
      }).join('') + '</tr>';
    }
    const home = y !== dYear(todayIso()) ? `<button class="ythome" data-ythome aria-label="今年へ戻る">${HOME_SVG}</button>` : '<span class="ytnow">今年</span>';
    return `<div class="ytframe" data-y="${y}"><table class="yt"><colgroup><col class="ym"><col><col><col><col><col><col></colgroup><thead>
      <tr class="ytband"><th colspan="7"><b>${y}年</b>${home}</th></tr>
      <tr class="ythead"><th>月</th>${cols.map(c => `<th${c === cur ? ` style="color:#7A1F44;background:${PC[c]}"` : ''}>${c === DAILY_NIGHT ? '日勤<br>夜勤' : c + '班'}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><th>計</th>${cols.map(c => `<td>${tot[c]}</td>`).join('')}</tr></tfoot></table></div>`;
  };
  // 前の年から5年先までを一度に並べ、開いた時は今年の表を一番上にする
  const thisYear = dYear(todayIso()), FIRST = thisYear - 1, LAST = thisYear + 5;
  const note = `<div class="ytnote">※ 月は給料の月（前の月の19日〜その月の18日）です。日勤・夜勤は土日祝を除いた日数です。右上の <b style="color:#B45309">+1</b> は責任出番（隔日11出番・1月と5月は10出番、日勤・夜勤22出番・1月と5月は20出番）を超える分（公出）です。</div>`;
  let all = ''; for (let y = FIRST; y <= LAST; y++) all += html(y);
  openDialog({
    title: `年間出番表<span class="ytrange">（${FIRST}〜${LAST}年）</span><button class="paidlink chip ytjump" data-ytnote aria-label="注意書きへ">※注</button>`,
    body: `<div id="ytYears">${all}</div><div class="ytlimit">表示は${LAST}年（5年先）までです。<br>先の年の祝日は、今の法律で計算しています。</div>${note}`,
    onMount: ov => {
      const box = ov.querySelector('.db');
      const goYear = (y, smooth) => {
        const t = ov.querySelector(`.ytframe[data-y="${y}"]`); if (!t) return;
        const top = t.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 4;
        box.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
      };
      // 家のマーク：今年の表へスクロール
      ov.addEventListener('click', e => { if (e.target.closest('[data-ythome]')) goYear(thisYear, true); });
      // 見出しの横の「※注」：一番下の注意書きまでスクロール
      ov.querySelector('[data-ytnote]').onclick = () => box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
      goYear(Math.min(Math.max(year, FIRST), LAST), false);
    },
    buttons: [{ label: '閉じる' }]
  });
}
/** 拘束時間リスト：締め期間の出番の日を並べ、拘束時間をその場で直して、まとめて保存する */
function showKousokuList(ym) {
  const p = pattern(), dn = p === DAILY_NIGHT, led = ledger(), today = todayIso();
  const ps = Shift.periodStart(ym), pe = Shift.periodEnd(ym), ks = kStore();
  const limit = dn ? Kousoku.LIMIT_NIKKIN : Kousoku.LIMIT_KAKUJITSU, once = dn ? Kousoku.ONCE_NIKKIN : Kousoku.ONCE_KAKUJITSU;
  const rows = [];
  for (let d = ps; d <= pe; d = addDays(d, 1)) {
    const v = led.displayValue(d), n = Values.norm(v);
    const off = Values.isPaid(v) || Values.isAbsent(v) || n === '休' || n === '休み' || n === '公出消';
    const sched = dn ? (dow(d) !== 0 && dow(d) !== 6 && !Holidays.isHoliday(d)) : isOwnShift(d);
    const work = Values.isRevenue(v) || n === '出' || n === '出変出';
    if (!ks[d] && !work && !sched) continue;               // 出番でも拘束の記録もない日は出さない
    const what = Values.isRevenue(v) ? `${yen(Values.revenue(v))}円` : (v ? dayLabel(d, v, p) : (d > today ? '予定' : ''));
    rows.push({ d, what, input: !!ks[d] || !off, nr: !work && !sched });   // nr：乗務の記録がない日（拘束時間があっても数えない）
  }
  const F = Kousoku.fmt;
  const body = `<div class="klhead" id="klSum"></div>
    <div style="font-size:12px;color:#666">時刻をタップして、数字を4つ打つと直せます（1609 → 16:09。コロンは自動で入ります）。消すと未入力になります。</div>
    <div class="kllist">${rows.map((x, i) => `<div class="klrow${x.d === today ? ' td' : ''}">
      <span class="kld">${dMonth(x.d)}/${dDay(x.d)}<small>(${WEEK[dow(x.d)]})</small></span>
      <span class="klw">${esc(x.what)}</span>
      ${x.input ? `<input class="inp klin" data-d="${x.d}"${x.nr ? ' data-nr="1"' : ''} autocomplete="off" placeholder="--:--" value="${esc(ks[x.d] || '')}">` : '<span class="kldash">―</span>'}
      <span class="klnote" data-n="${x.d}"></span></div>`).join('') || '<div style="padding:10px 0;color:#666">この期間には出番の日がありません。</div>'}</div>`;
  const recalc = ov => {
    let total = 0, cnt = 0, bad = 0;
    // 1回ごとのチェックは、画面の値も入れた全部の記録で計算する（前後の出番は期間外も見る）
    // 打っている途中（数字が4つそろう前）の行は、まだ前の値のままとして扱う
    const cur = Object.assign({}, ks);
    ov.querySelectorAll('.klin[data-nr]').forEach(el => { delete cur[el.dataset.d]; });   // 乗務の記録がない日はチェックにも使わない
    ov.querySelectorAll('.klin:not([data-nr])').forEach(el => { if (typingTime(el)) return; const m = Kousoku.parse(el.value.trim()); if (m === null) delete cur[el.dataset.d]; else cur[el.dataset.d] = Kousoku.fmt(m); });
    const chk = Kousoku.checks(cur, dn);
    ov.querySelectorAll('.klin').forEach(el => {
      const t = el.value.trim(), m = Kousoku.parse(t), note = ov.querySelector(`[data-n="${el.dataset.d}"]`);
      const typing = typingTime(el);
      el.classList.toggle('err', !!t && m === null && !typing);
      note.textContent = ''; note.className = 'klnote';
      const nr = !!el.dataset.nr;
      if (typing) { if (nr) return; const o = Kousoku.parse(ks[el.dataset.d]); if (o !== null) { total += o; cnt++; } return; }   // 打っている途中は判定を出さない
      if (!t) { note.textContent = el.dataset.d <= today && !nr ? '未入力' : ''; note.classList.add('gray'); return; }
      if (m === null) { bad++; if (!typing) { note.textContent = '形が違います'; note.classList.add('red'); } return; }
      if (nr) { note.textContent = '⚠ 乗務の記録がない日（合計に数えません）'; note.classList.add('red'); return; }
      total += m; cnt++;
      const day = m >= 1440 ? `＝${Kousoku.label(m)}　` : '';
      const cs = chk[el.dataset.d] || [];
      if (cs.length) { note.textContent = day + cs.map(c => (c.level === 'red' ? '⚠' : '') + c.text).join('　'); note.classList.add(cs.some(c => c.level === 'red') ? 'red' : 'orange'); }
      else if (day) note.textContent = day;
    });
    ov.querySelector('#klSum').innerHTML = `<b>合計 ${F(total)}</b>／${F(limit)}　` +
      (total > limit ? `<b class="c-red">${F(total - limit)}超え</b>` : `残り ${F(limit - total)}`) + `　<span style="color:#666">${cnt}回</span>`;
    return bad;
  };
  openDialog({
    title: `${ymJp(ym)}分 拘束時間リスト<div class="klsub">${dMonth(ps)}/${dDay(ps)}〜${dMonth(pe)}/${dDay(pe)}</div>`, body,
    onMount: ov => { ov.querySelectorAll('.klin').forEach(timeMask); recalc(ov); ov.addEventListener('input', () => recalc(ov)); ov.addEventListener('change', () => recalc(ov)); ov.addEventListener('focusout', () => setTimeout(() => recalc(ov), 0)); },
    buttons: [{ label: 'やめる' }, { label: '保存', cls: '', onClick: () => {
      const ov = document.querySelector('.kllist').closest('.ov');
      if (recalc(ov)) { document.activeElement && document.activeElement.blur(); if (recalc(ov)) { toast('⚠️ 「形が違います」の行を直してください（数字4つ。例：1609）'); return false; } }
      const nk = Object.assign({}, kStore()); let ch = 0;
      ov.querySelectorAll('.klin').forEach(el => {
        const d = el.dataset.d, m = Kousoku.parse(el.value), nv = m === null ? undefined : F(m);
        if (nv === nk[d]) return;
        if (nv === undefined) delete nk[d]; else nk[d] = nv; ch++;
      });
      if (!ch) { toast('変更はありませんでした'); return; }
      update(Object.assign({}, data, { [kKey()]: nk }));
      toast(`✅ ${ch}日分の拘束時間を保存しました`);
    } }]
  });
}
function showPaidList(ym) {
  const L = ledger(), p = pattern(), hire = data.hireDate, today = todayIso();
  // ほかの勤務（隔日／日勤・夜勤）で取った有給も一緒に並べる（有給残は通しで数えるため）
  const O = otherLedger(p), otherTag = p === DAILY_NIGHT ? '隔日' : '日勤・夜勤';
  const entries = Object.keys(L.store).filter(d => Values.isPaid(L.store[d])).map(d => ({ d, consumed: L.isConsumed(d), days: L.dps }))
    .concat(Object.keys(O.store).filter(d => Values.isPaid(O.store[d])).map(d => ({ d, consumed: O.isConsumed(d), days: O.dps, other: otherTag })))
    .sort((a, b) => a.d < b.d ? 1 : -1);
  const asOf = Shift.periodEnd(ym);
  const rem = L.paidRemaining(asOf);
  const dps = L.dps;
  const fmtD = d => `${dYear(d)}/${dMonth(d)}/${dDay(d)}(${WEEK[dow(d)]})`;
  const row = x => `<button class="plrow" data-go="${x.d}"><span>${fmtD(x.d)}</span>` +
    (x.consumed ? '<span class="pltag gray">公出消（残は減らない）</span>' : '<span class="pltag">有給</span>') +
    (x.d > today ? '<span class="pltag blue">予定</span>' : '') + (x.other ? `<span class="pltag gray">${x.other}</span>` : '') + '</button>';
  const headInfo = `<div class="plhead">${esc(Shift.PATTERN_LABELS[p])}　` +
    (rem ? `<b class="c-orange">有給残：${rem.shifts}出番</b>（${rem.days}日）<span style="color:#666">　${ymJp(ym)}分の締め日（${dMonth(asOf)}/${dDay(asOf)}）時点</span>` : '<span style="color:#666">入社年月日が未入力のため、有給残は計算できません（取得日だけ表示します）。</span>') + '</div>';
  let body = '';
  if (!entries.length) body += '<div style="padding:12px 0;color:#666">有給の記録はありません。</div>';
  else if (!hire) body += `<div class="plgrp">${entries.slice().reverse().map(row).join('')}</div>`;
  else {
    // 付与日ごとに区切る（付与日〜次の付与日の前日）
    const last = entries[0].d > today ? entries[0].d : today;
    const gs = PaidLeave.grants(hire, addDays(last, 400));
    const marks = L.allGrantMarks;
    const groups = [];
    gs.forEach((g, i) => {
      const end = i + 1 < gs.length ? addDays(gs[i + 1].date, -1) : null;
      // 期間の中は古い順（取った順）に並べる。期間の枠は新しい順のまま
      const list = entries.filter(x => x.d >= g.date && (end === null || x.d <= end)).reverse();
      if (g.date > last && !list.length) return;
      groups.push({ g, end, list });
    });
    const before = entries.filter(x => !gs.length || x.d < gs[0].date).reverse();
    if (before.length) body += `<details class="plgrp"><summary><b>最初の付与より前</b></summary>${before.map(row).join('')}</details>`;
    body += groups.map((gr, i) => {
      const used = gr.list.filter(x => !x.consumed).length, cons = gr.list.length - used;
      const usedDays = gr.list.filter(x => !x.consumed).reduce((t, x) => t + x.days, 0);
      const m = marks.get(gr.g.date);
      const head = `${dYear(gr.g.date)}/${dMonth(gr.g.date)}/${dDay(gr.g.date)}〜${gr.end ? `${dYear(gr.end)}/${dMonth(gr.end)}/${dDay(gr.end)}` : ''}`;
      // 繰越＝付与した直後の合計から今回の付与分を引いた日数（前の年から持ち越した分）
      const carry = m ? Math.max(0, m.cumulative - Math.min(gr.g.days, PaidLeave.MAX_GRANT)) : null;
      const line1 = `${gr.g.days}日付与${carry === null ? '' : carry > 0 ? `＋繰越${carry}日` : '・繰越なし'}${m ? `（付与後の有給残 ${m.remainingShifts}出番）` : ''}`;
      const plan = gr.list.filter(x => !x.consumed && x.d > today).length;
      const line2 = `使った有給：${usedDays}日（${used}出番${plan ? `・うち予定${plan}出番` : ''}）${cons ? `　公出消：${cons}出番` : ''}`;
      return `<details class="plgrp"${i >= groups.length - 2 ? ' open' : ''}${i === groups.length - 1 ? ' id="plNow"' : ''}><summary><b>${head}</b><br><span style="font-size:12px;color:#555">${line1}<br>${line2}</span></summary>` +
        (gr.list.length ? gr.list.map(row).join('') : '<div style="padding:6px 4px;color:#888;font-size:13px">この期間の有給はありません</div>') + '</details>';
    }).join('');
  }
  body += '<div style="font-size:12px;color:#666">日付を押すと、カレンダーのその日に移動します。</div>';
  openDialog({
    title: '📋 有給取得のリスト' + headInfo, body,
    onMount: (ov, close) => {
      // 古い順に並ぶので、開いた時は一番下の今の期間の見出しまで送っておく
      const now = ov.querySelector('#plNow'), db = ov.querySelector('.db');
      const toNow = () => { if (now) db.scrollTop += now.getBoundingClientRect().top - db.getBoundingClientRect().top - 4; };
      toNow(); requestAnimationFrame(toNow); setTimeout(toNow, 120);   // 表示が落ち着いてからもう一度
      ov.addEventListener('click', e => {
        const b = e.target.closest('[data-go]'); if (!b) return;
        close(); jumpToDate(b.dataset.go);
      });
    },
    buttons: [{ label: '閉じる' }]
  });
}
/** カレンダーのその日へ移動して、少しの間光らせる */
function jumpToDate(d) {
  scrollToMonth(ymOf(d), true);
  setTimeout(() => {
    const c = monthsEl.querySelector(`[data-d="${d}"]`); if (!c) return;
    c.scrollIntoView({ block: 'center', behavior: 'smooth' });
    c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 2000);
  }, 350);
}
function scrollToMonth(ym, smooth) {
  if (ym < rangeStart || ym > rangeEnd) buildRange(ym);
  const s = sectionOf(ym);
  const y = window.scrollY + s.getBoundingClientRect().top - headerBottom();
  window.scrollTo({ top: Math.max(0, Math.round(y)), behavior: smooth ? 'smooth' : 'auto' });
  ensureRange();
}
function extendTop() {
  const before = document.documentElement.scrollHeight, y = window.scrollY;
  const frag = document.createDocumentFragment();
  for (let ym = rangeStart - CHUNK; ym < rangeStart; ym++) frag.appendChild(makeSection(ym));
  monthsEl.insertBefore(frag, monthsEl.firstChild);
  rangeStart -= CHUNK;
  window.scrollTo(0, y + document.documentElement.scrollHeight - before);
}
function extendBottom() {
  for (let ym = rangeEnd + 1; ym <= rangeEnd + CHUNK; ym++) monthsEl.appendChild(makeSection(ym));
  rangeEnd += CHUNK;
}
function ensureRange() {
  if (calHidden()) return;
  const margin = window.innerHeight * 2;
  if (window.scrollY < margin) extendTop();
  if (document.documentElement.scrollHeight - (window.scrollY + window.innerHeight) < margin) extendBottom();
}
function refreshMonths() {
  for (const s of monthsEl.children) s.innerHTML = monthInner(Number(s.dataset.ym));
}
function refreshAll() { refreshMonths(); renderHeader(); }
const calHidden = () => $('#calView').hidden;

/** 画面の上半分を占めている月 */
function topMonth() {
  const hb = headerBottom(), half = (window.innerHeight - hb) / 2;
  const secs = monthsEl.children;
  for (let i = 0; i < secs.length; i++) {
    const r = secs[i].getBoundingClientRect();
    if (r.bottom > hb) {
      if (r.bottom - hb < half && i + 1 < secs.length) return Number(secs[i + 1].dataset.ym);
      return Number(secs[i].dataset.ym);
    }
  }
  return curYm;
}
let shownYm = null;
function setTitle(ym) {
  if (ym === shownYm) return;
  const btn = $('#title'); const old = btn.querySelector('span:last-child');
  const sp = document.createElement('span'); sp.textContent = ymJp(ym);
  if (shownYm !== null && old) {
    const up = ym > shownYm;
    btn.querySelectorAll('span').forEach(x => { if (x !== old) x.remove(); });
    old.className = up ? 'out-up' : 'out-down';
    sp.className = up ? 'in-up' : 'in-down';
    setTimeout(() => old.remove(), 460);
  } else btn.textContent = '';
  btn.appendChild(sp);
  shownYm = ym;
}
let scrollTimer = null, ticking = false;
window.addEventListener('scroll', () => {
  if (calHidden()) return;
  if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; setTitle(topMonth()); ensureRange(); }); }
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {   // スクロールが止まってから
    const t = topMonth();
    if (t !== curYm) { curYm = t; fillDailyNightDefaults(); }
  }, 250);
}, { passive: true });

function renderHeader() {
  const p = pattern(), dn = p === DAILY_NIGHT;
  const pb = $('#patBtn'); pb.textContent = `${Shift.PATTERN_LABELS[p] || p} ▼`; pb.style.background = Shift.PATTERN_COLORS[p] || '#fff';
  const sw = $('#modeSw'); sw.hidden = false;   // 隔日でも詳細／簡易を切り替える（v102）
  // 自分の班以外を表示している時は、予定を見ているだけだと分かる帯を出す
  let band = $('#viewBand');
  const vm = viewMode();
  if (vm !== 'own') {
    if (!band) { band = document.createElement('div'); band.id = 'viewBand'; $('#top').appendChild(band); }
    band.textContent = vm === 'other' ? `👀 ${Shift.PATTERN_LABELS[p] || p}の予定を表示中（自分は${ownLabel()}）`
      : `👀 ${dn ? '日勤・夜勤' : '隔日'}の記録を表示中（今の自分：${ownLabel()}）`;
  } else if (band) band.remove();
  sw.querySelectorAll('button').forEach(b => b.classList.toggle('on', (b.dataset.simple === '1') === simpleMode));
}

// 班の選択メニュー
$('#patBtn').addEventListener('click', e => {
  e.stopPropagation();
  const old = document.querySelector('.patmenu'); if (old) { old.remove(); return; }
  const m = document.createElement('div'); m.className = 'patmenu';
  for (const k of Shift.PATTERN_KEYS) {
    const b = document.createElement('button'); b.textContent = Shift.PATTERN_LABELS[k] + (k === ownHann(todayIso()) || (k === ownKakujitsu() && ownHann(todayIso()) === DAILY_NIGHT) ? '（自分）' : ''); b.style.background = Shift.PATTERN_COLORS[k];
    b.addEventListener('click', () => { m.remove(); if (k !== pattern()) setPattern(k); });
    m.appendChild(b);
  }
  // 一番下：自分の班（異動・訂正）。設定の「異動・訂正 ›」と同じ画面を開く
  const ch = document.createElement('button'); ch.textContent = '⚙ 自分の班（異動・訂正）…'; ch.style.cssText = 'background:#fff;color:var(--blue);font-weight:700';
  ch.addEventListener('click', () => { m.remove(); hannDialog(); });
  m.appendChild(ch);
  $('#top').appendChild(m);
  setTimeout(() => document.addEventListener('click', function off(ev) { if (!m.contains(ev.target)) m.remove(); document.removeEventListener('click', off); }), 0);
});
$('#modeSw').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const want = b.dataset.simple === '1'; if (want === simpleMode) return;
  const keep = topMonth(); simpleMode = want; refreshAll(); scrollToMonth(keep);
});
$('#title').addEventListener('click', () => monthPicker(topMonth()));
$('#gear').addEventListener('click', () => go('setting'));
monthsEl.addEventListener('click', e => {
  if (e.target.closest('[data-home]')) { scrollToMonth(ymNow(), true); return; }
  const pl = e.target.closest('[data-paid]');
  if (pl) { showPaidList(+pl.dataset.paid); return; }
  const off = e.target.closest('[data-off]');
  if (off) {
    const d = off.dataset.off, r = submit(d, '休');
    toast(r.ok ? `${dMonth(d)}/${dDay(d)}を出変休にしました` + (r.msg ? '\n' + r.msg : '') : r.msg);
    return;
  }
  if (e.target.closest('[data-legend]')) { showLegend(); return; }
  const yt = e.target.closest('[data-yt]');
  if (yt) { showYearTable(+yt.dataset.yt); return; }
  const kl = e.target.closest('[data-kl]');
  if (kl) { showKousokuList(+kl.dataset.kl); return; }
  const rv = e.target.closest('[data-rv]');
  if (rv) { startRevenueImport(+rv.dataset.rv); return; }
  const sal = e.target.closest('[data-sal]');
  if (sal) { const ym = Number(sal.dataset.sal); salaryInput = ledger().summary(ym).salary; go('salary'); return; }
  const c = e.target.closest('.cell.day'); if (c) dayDialog(c.dataset.d);
});

// ===== 年月の選択 =====
function monthPicker(initial) {
  let year = ymY(initial); const now = ymNow();
  const grid = () => {
    let h = '';
    for (let m = 1; m <= 12; m++) {
      const ym = YM(year, m);
      h += `<button data-ym="${ym}" class="${ym === initial ? 'cur' : ym === now ? 'now' : ''}">${m}月</button>`;
    }
    return h;
  };
  openDialog({
    title: `<div class="hrow" style="justify-content:space-between"><button class="btn ghost" id="py">◀</button><span id="yv">${year}年</span><button class="btn ghost" id="ny">▶</button></div>`,
    body: `<div class="mgrid" id="mg">${grid()}</div>`,
    buttons: [{ label: '閉じる' }, { label: '今月へ', onClick: () => scrollToMonth(now) }],
    onMount: (ov, close) => {
      const redraw = () => { ov.querySelector('#yv').textContent = `${year}年`; ov.querySelector('#mg').innerHTML = grid(); };
      ov.querySelector('#py').onclick = () => { year--; redraw(); };
      ov.querySelector('#ny').onclick = () => { year++; redraw(); };
      ov.querySelector('#mg').addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        close(); const t = Number(b.dataset.ym); scrollToMonth(t, Math.abs(t - topMonth()) <= 3);
      });
    }
  });
}

// ===== 日付の入力ダイアログ =====
/** その日のメモを保存（空なら消す）。render=true で画面を描き直す */
function saveMemo(d, text, render) {
  const t = String(text || '').trim(), m = Object.assign({}, data.memos || {});
  if ((m[d] || '') === t) { if (render) refreshAll(); return; }
  if (t) m[d] = t; else delete m[d];
  update(Object.assign({}, data, { memos: m }), { noRender: !render });
}
/**
 * 拘束時間の入力欄：数字を打つだけで「16:09」の形に自動でコロンを入れる（数字キーボードで入れられる）。
 * コロンを消そうとしたら、その前の数字を消す。欄を離れたら「9:05」「16:00」のように整える。
 */
function timeMask(el) {
  el.setAttribute('inputmode', 'numeric'); el.setAttribute('pattern', '[0-9]*');
  let prev = el.value;
  el.addEventListener('input', () => {
    let d = el.value.normalize('NFKC').replace(/\D/g, '');
    if (d === prev.replace(/\D/g, '') && el.value.length < prev.length) d = d.slice(0, -1);   // コロンだけ消された
    d = d.slice(0, 4);
    el.value = d.length <= 2 ? d : d.slice(0, 2) + ':' + d.slice(2);
    prev = el.value;
  });
  el.addEventListener('blur', () => {
    const m = Kousoku.parse(el.value);
    if (m !== null && el.value !== Kousoku.fmt(m)) { el.value = Kousoku.fmt(m); prev = el.value; el.dispatchEvent(new Event('change', { bubbles: true })); }
  });
}
/** 打っている途中（数字が4つそろう前）は、形の違いを知らせない */
const typingTime = el => document.activeElement === el && el.value.replace(/\D/g, '').length < 4;
function saveKousoku(d, text, render) {
  const m = Object.assign({}, kStore()), min = Kousoku.parse(text);
  if (min === null) delete m[d]; else m[d] = Kousoku.fmt(min);
  update(Object.assign({}, data, { [kKey()]: m }), { noRender: !render });
}
function dayDialog(d) {
  if (otherView()) return otherDayDialog(d);
  if (wrongWorkDay(d)) return wrongWorkDialog(d);
  const led = ledger(), p = led.pattern, dn = p === DAILY_NIGHT;
  const current = led.displayValue(d);
  const red = union(led.publicDutyDates(ymOf(d)), led.publicDutyDates(ymOf(d) + 1)).has(d);
  const grant = led.allGrantMarks.get(d);
  const hn = Holidays.nameOf(d);
  let info = `<div>乗務：${Shift.workingDrivers(d)}　当番：${Shift.dutyOfficer(d)}</div>`;
  const w = Weather.data[d];
  if (w) {
    let t = Weather.icon(w.code) + ' ';
    if (w.max != null && w.min != null) t += `最高${w.max}℃ / 最低${w.min}℃`;
    if (w.precip_prob != null) t += `　降水確率${Math.trunc(w.precip_prob)}%`;
    else if (w.precip_sum != null) t += `　降水量${w.precip_sum}mm`;
    info += `<div style="font-size:14px">${t}</div>`;
  }
  if (grant) info += `<div style="font-size:14px;color:var(--orange)">㊒ 有給${grant.days}日付与（累計${grant.cumulative}日）　有給残：${grant.remainingShifts}出番</div>`;
  if (red) info += `<div style="font-size:14px;color:red">赤枠：残っている公出の日</div>`;
  // 有給・欠勤を入れられない日：日勤・夜勤は土日祝、隔日は出番でない日
  const noPaid = dn ? paidBlockedDay(d) : !isOwnShift(d);
  if (noPaid) info += `<div style="font-size:14px;color:red">${dn ? '土日祝は' : '出番の日ではないので、'}${dn ? '' : '出・'}有給・欠勤${dn ? '' : '・出変休'}を入力できません</div>`;
  // 出変出を入れられない日：隔日は出番日、日勤・夜勤は平日（どちらも、もともと出番の日）
  const noChange = dn ? !paidBlockedDay(d) : isOwnShift(d);
  // 今の入力は入力欄に入れておく（営収は数字、出・有給などはその文字）
  const init = Values.isRevenue(current) ? String(Values.revenue(current)) : (!dn && Values.isOff(current || '') && isOwnShift(d)) ? '出変休' : shortValue(String(current || ''));   // 隔日の出番日の休は「出変休」と出す（v92。v97 から出番日だけ：マスの表示とそろえる）
  const words = dn ? ['出', '休', '有給', '欠勤', '出変出', 'クリア'] : ['出', '有給', '欠勤', '出変出', '休', 'クリア'];
  // 押せないボタン：有給・欠勤（隔日は出・出変休も）は noPaid の日、出変出は noChange の日
  const blocked = x => (noPaid && (x === '有給' || x === '欠勤' || (!dn && (x === '休' || x === '出')))) || (noChange && x === '出変出');
  const wLabel = x => !dn && x === '休' ? '出変休' : x;   // 隔日の「休」ボタンは「出変休」と出す（保存は「休」）
  const body = info +
    `<div class="field" style="margin-top:6px"><div class="inwrap">` +
    `<input id="rev" class="inp" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="done" placeholder="営収" aria-label="営収" value="${init.length <= Values.MAX_DIGITS ? esc(init) : ''}">` +
    `<button class="clr" id="clr" aria-label="入力を消す" ${init ? '' : 'hidden'}>✕</button></div><div class="errtxt" id="err"></div></div>` +
    `<div class="wbtns">${words.map(x => `<button data-w="${x}"${blocked(x) ? ` disabled aria-label="${wLabel(x)}（入力できない日です）"` : ''}>${wLabel(x)}</button>`).join('')}</div>` +
    (dn ? '' : `<div style="font-size:12px;color:#666;margin-top:2px">出変休＝出番を移して休む出番日<br>出変出＝出番を移して乗る日</div>`) +
    `<div class="field kfield"><label for="kous">拘束時間</label><input id="kous" class="inp" type="text" autocomplete="off" placeholder="--:--" aria-label="拘束時間" value="${esc(kStore()[d] || '')}"><span class="khint" id="khint"></span><span class="errtxt" id="kerr"></span></div>` +
    `<div class="field"><textarea id="memo" class="inp memo" rows="2" maxlength="300" placeholder="メモ" aria-label="メモ">${esc((data.memos || {})[d] || '')}</textarea></div>`;
  openDialog({
    title: `${dMonth(d)}月${dDay(d)}日（${WEEK[dow(d)]}）` + (hn ? `<div class="hn">${esc(hn)}</div>` : ''),
    body,
    dismissable: false,   // 外側タップでは閉じない。戻るボタンは下で「キャンセル」として扱う
    buttons: [{ label: 'キャンセル', id: 'cancelDay', onClick: () => false }, { label: '保存', cls: '', id: 'saveRev', onClick: () => false }],
    onMount: (ov, close) => {
      const inp = ov.querySelector('#rev'), err = ov.querySelector('#err'), clr = ov.querySelector('#clr');
      // メモは「保存」か、出・有給などのボタンを押した時だけ保存する（キャンセルなら捨てる）
      const memoEl = ov.querySelector('#memo'), memo0 = memoEl.value.trim();
      const memoChanged = () => memoEl.value.trim() !== memo0;
      // 拘束時間もメモと同じく「保存」か出・有給などのボタンで保存する。読めない形なら保存しないで知らせる
      const kEl = ov.querySelector('#kous'), kErr = ov.querySelector('#kerr'), k0 = kEl.value.trim();
      const kOk = () => { const t = kEl.value.trim(); if (!t || Kousoku.parse(t) !== null) { kErr.textContent = ''; return true; } kErr.textContent = '数字4つで入れてください（例：1609 → 16:09）'; kEl.focus(); return false; };
      const kSave = () => { if (kEl.value.trim() !== k0) saveKousoku(d, kEl.value, false); };
      const kHint = ov.querySelector('#khint');
      const showDay = () => { const m = Kousoku.parse(kEl.value); kHint.textContent = m !== null && m >= 1440 ? `＝${Kousoku.label(m)}` : ''; };
      timeMask(kEl); showDay();
      kEl.addEventListener('input', () => { kErr.textContent = ''; showDay(); }); kEl.addEventListener('change', showDay);
      // Androidの戻るボタンで入力画面だけを閉じられるよう、履歴を1つ積んでおく
      history.pushState(Object.assign({}, history.state, { dlg: 1 }), '', location.href);
      dialogBack = () => cancel(true);
      const done = () => {
        if (dialogBack) { dialogBack = null; ignorePop = true; history.back(); }   // 積んだ履歴を戻す
        close();
      };
      // キャンセル・戻るボタンは確認なしで閉じる（メモは保存しない）。外側のタップでは閉じない
      const cancel = fromBack => {
        if (fromBack) { dialogBack = null; close(); } else done();
      };
      ov.querySelector('#cancelDay').addEventListener('click', () => cancel(false));
      const setErr = m => { err.textContent = m || ''; inp.classList.toggle('err', !!m); };
      const send = (raw, checked) => {
        if (!kOk()) return;
        // 隔日：となりの出番でない日に乗務の記録があるのに、この出番日へ欠勤・有給を入れる時は、出変休の間違いでないか聞く
        const nv = Values.normalizeInput(raw);
        if (!dn && !checked && nv && (Values.isAbsent(nv) || Values.isPaid(nv))) {
          const moved = movedNeighbor(d);
          if (moved) {
            const md = x => `${dMonth(x)}/${dDay(x)}`, w = Values.isPaid(nv) ? '有給' : '欠勤';
            openDialog({
              title: '出変休ではありませんか？',
              body: `<div style="font-size:14px">となりの${md(moved)}（出番でない日）に乗務の記録があります。出番を${md(moved)}に移したのなら、${md(d)}は${w}ではなく「出変休」です。</div>`,
              buttons: [{ label: 'キャンセル' }, { label: `${w}のまま入れる`, onClick: () => { setTimeout(() => send(raw, true), 0); } },
                { label: '出変休にする', cls: '', onClick: () => { setTimeout(() => send('休', 'noAsk'), 0); } }]
            });
            return;
          }
        }
        // 隔日：出番でない日（出番を移して乗務した日）の金額を消す時は、「出変出」に戻すか、出番変更も取り消すか聞く（v89）
        const cur = led.store[d] == null ? '' : String(led.store[d]);
        if (!dn && !checked && nv === '' && !isOwnShift(d) && Values.isRevenue(cur)) {
          const md = x => `${dMonth(x)}/${dDay(x)}`, getS = x => data.sales[x] == null ? '' : String(data.sales[x]);
          const offs = [addDays(d, -1), addDays(d, 1)].filter(x => isOwnShift(x) && Values.isOff(getS(x)));
          openDialog({
            title: '金額を消しますか？',
            body: `<div style="font-size:14px">${md(d)}は出番でない日に乗務した日（出変出）です。金額だけ消す時は「出変出」に戻します。` +
              (offs.length ? `出番変更をやめた時は、${offs.map(md).join('・')}の出変休も消します。` : '') + '</div>',
            buttons: [{ label: 'キャンセル' },
              { label: offs.length ? '出番変更も取り消す' : '空にする', onClick: () => { setTimeout(() => {
                send('', 'noAsk');
                if (!offs.length) return;
                const ym = Shift.periodMonthOf(offs[0]), before = ledger().consumedPaidIn(ym);
                const s2 = Object.assign({}, data.sales); for (const x of offs) s2[x] = '';
                update(Object.assign({}, data, { sales: s2 }));
                const note = paidNote(offs[0], '', ym, before);
                toast(`${md(d)}を空にして、${offs.map(md).join('・')}の出変休も消しました` + (note ? '\n' + note : ''));
              }, 0); } },
              { label: '「出変出」に戻す', cls: '', onClick: () => { setTimeout(() => send('出変出', 'noAsk'), 0); } }]
          });
          return;
        }
        const prev = cur;
        const r = submit(d, raw);
        if (!r.ok && r.msg && r.msg.startsWith('営収は')) { setErr(r.msg); return; }
        kSave();
        if (memoChanged()) saveMemo(d, memoEl.value, true); else refreshAll();
        if (r.msg) toast(r.msg);
        done();
        if (!dn && r.ok && checked !== 'noAsk') setTimeout(() => afterShiftMove(d, prev), 0);   // 出変休・出変出を入れた・消した時は、相方を聞く
      };
      inp.addEventListener('input', () => {
        const digits = inp.value.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFF10 + 48)).replace(/\D/g, '');
        if (digits.length <= Values.MAX_DIGITS) { setErr(''); inp.value = digits; }
        else { inp.value = digits.slice(0, Values.MAX_DIGITS); setErr('営収は6桁（999,999円）までです'); }
        clr.hidden = inp.value === '';
      });
      clr.addEventListener('click', () => { inp.value = ''; clr.hidden = true; setErr(''); inp.focus(); });
      // 入力欄が最初のまま（出・有給などをそのまま）なら、入力は変えずにメモだけ保存する
      // 入力欄を空にして保存したら、その日の入力を消す（「クリア」と同じ）
      const revChanged = () => inp.value.trim() !== init.trim();
      // キーボードの ✓（Enter）は「保存」と同じ
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      ov.querySelector('.wbtns').addEventListener('click', e => { const b = e.target.closest('button'); if (b) send(b.dataset.w === 'クリア' ? '' : b.dataset.w); });
      // 「保存」：入力欄を変えていれば入力とメモ、変えていなければメモだけ保存して閉じる
      const save = () => {
        if (revChanged()) { send(inp.value); return; }
        if (!kOk()) return;
        kSave(); saveMemo(d, memoEl.value, true); done();
      };
      ov.querySelector('#saveRev').addEventListener('click', save);
    }
  });
}

// ===== 標準報酬月額の登録 =====
function pensionLabel(e) {
  const since = ymY(e.from) <= 2000 ? '以前から' : `${ymJp(e.from)}分〜`;
  const src = e.premium != null ? `厚生年金 ${yen(e.premium)}円 → ` : '';
  return `${since}　${src}標準報酬月額 ${yen(e.hyoujyun)}円`;
}
// 設定画面の一覧用：1行目に「いつから」と変更・削除ボタン、2行目に金額（画面の幅いっぱいを使う）。金額は区切りの途中で折り返さない
function pensionRowHtml(e, buttons) {
  const since = ymY(e.from) <= 2000 ? '以前から' : `${ymJp(e.from)}分〜`;
  // 標準報酬月額を直接入れた行も、厚生年金の額（標準報酬 × 9.15%）を出す
  const prem = e.premium != null ? e.premium : Pension.premiumOf(e.hyoujyun);
  const src = `<span class="nw">厚生年金 ${yen(prem)}円</span>　`;
  return `<div class="pen-top"><span class="pen-since">${esc(since)}</span>${buttons}</div><div class="pen-amt">${src}<span class="nw">標準報酬月額 ${yen(e.hyoujyun)}円</span></div>`;
}
function savePension(e) {
  updateSettings(s => Object.assign(s, { pensionHistory: s.pensionHistory.filter(x => x.from !== e.from).concat([e]).sort((a, b) => a.from - b.from) }));
  rerenderView();
}
function pensionDialog(initialFrom) {
  const initial = data.settings.pensionHistory.find(x => x.from === initialFrom) || null;
  let from = initialFrom, direct = !!(initial && initial.premium == null);
  let text = !initial ? '' : String(initial.premium == null ? initial.hyoujyun : initial.premium);
  openDialog({
    title: '標準報酬月額の登録',
    body: `<div style="font-size:14px;color:#555">何月分の給料から使う値ですか</div>
      <div class="stepper" style="justify-content:space-between"><button id="pf">◀</button><button class="v ympick" id="fv"></button><button id="nf">▶</button></div>
      <div class="pyq" id="pyq"></div>
      <div class="pympanel" id="pymp" hidden>
        <div class="hrow" style="justify-content:space-between"><button class="btn ghost" id="ppy">◀</button><span id="pyv" style="font-weight:700"></span><button class="btn ghost" id="pny">▶</button></div>
        <div class="mgrid" id="pmg"></div>
      </div>
      <div class="sub" style="font-size:12px">※ 毎年9月に見直され、10月分の給料から変わります</div>
      <label class="frow" style="min-height:36px"><input type="radio" name="pm" value="0" class="radio-i"> 給与明細の「厚生年金」の額を入れる</label>
      <label class="frow" style="min-height:36px"><input type="radio" name="pm" value="1" class="radio-i"> 標準報酬月額を直接入れる</label>
      <div class="field"><label for="pv" id="pl"></label><input id="pv" class="inp" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off"></div>
      <div id="pres"></div>`,
    buttons: [{ label: 'やめる' }, { label: '保存', cls: '', id: 'psave', onClick: () => false }],
    onMount: (ov, close) => {
      const inp = ov.querySelector('#pv'), res = ov.querySelector('#pres'), sv = ov.querySelector('#psave');
      ov.querySelectorAll('.radio-i').forEach(r => { r.style.cssText = 'width:20px;height:20px;accent-color:var(--blue)'; });
      inp.value = text;
      let hyoujyun = null;
      const calc = () => {
        ov.querySelector('#fv').textContent = `${ymJp(from)}分から`;
        ov.querySelectorAll('input[name=pm]').forEach(r => { r.checked = (r.value === '1') === direct; });
        ov.querySelector('#pl').textContent = direct ? '標準報酬月額（円）' : '厚生年金（円）';
        inp.placeholder = direct ? '例：360000' : '例：32940';
        const value = Number(inp.value) || 0;
        hyoujyun = direct ? (value > 0 ? value : null) : Pension.fromPremium(value, from);
        if (hyoujyun != null) {
          const perDay = Math.floor(hyoujyun / 300) * 10;
          let h = `<div style="font-size:16px;font-weight:700;color:var(--blue)">→ 標準報酬月額：${yen(hyoujyun)}円</div>` +
            `<div style="font-size:13px;color:#444">有給手当：隔日 1出番 ${yen(perDay * 2)}円 ／ 日勤・夜勤 1出番 ${yen(perDay)}円</div>`;
          if (!direct && Math.abs(Pension.premiumOf(hyoujyun) - value) > 100)
            h += `<div style="font-size:13px;color:var(--orange)">⚠ この区分の厚生年金は ${yen(Pension.premiumOf(hyoujyun))}円です。金額を確認してください</div>`;
          res.innerHTML = h;
        } else res.innerHTML = value > 0 ? '<div style="font-size:13px;color:red">金額が正しくありません</div>' : '';
        sv.disabled = hyoujyun == null;
      };
      ov.querySelector('#pf').onclick = () => { from--; calc(); drawYm(); };
      ov.querySelector('#nf').onclick = () => { from++; calc(); drawYm(); };
      // 年月を早く選べるように：①よく使う「10月分」のボタン ②年月の文字をタップすると年と月の一覧が開く
      const qy = ymY(Pension.latestChangeMonth(ymNow()));
      const quick = [qy, qy - 1, qy - 2].map(y => YM(y, Pension.CHANGE_MONTH));
      const drawQuick = () => {
        ov.querySelector('#pyq').innerHTML = quick.map(ym => `<button data-q="${ym}" class="${ym === from ? 'on' : ''}">${ymY(ym)}年10月</button>`).join('');
      };
      let pyear = ymY(from);
      const pnl = ov.querySelector('#pymp');
      const drawYm = () => {
        drawQuick();
        if (pnl.hidden) return;
        ov.querySelector('#pyv').textContent = `${pyear}年`;
        let h = '';
        for (let m = 1; m <= 12; m++) { const ym = YM(pyear, m); h += `<button data-ym="${ym}" class="${ym === from ? 'cur' : ''}">${m}月</button>`; }
        ov.querySelector('#pmg').innerHTML = h;
      };
      ov.querySelector('#pyq').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; from = Number(b.dataset.q); pnl.hidden = true; calc(); drawYm(); });
      ov.querySelector('#fv').onclick = () => { pnl.hidden = !pnl.hidden; pyear = ymY(from); drawYm(); };
      ov.querySelector('#ppy').onclick = () => { pyear--; drawYm(); };
      ov.querySelector('#pny').onclick = () => { pyear++; drawYm(); };
      ov.querySelector('#pmg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; from = Number(b.dataset.ym); pnl.hidden = true; calc(); drawYm(); });
      drawQuick();
      ov.querySelectorAll('input[name=pm]').forEach(r => r.addEventListener('change', () => { direct = r.value === '1'; inp.value = ''; calc(); }));
      inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 7); calc(); });
      sv.addEventListener('click', () => {
        if (hyoujyun == null) return;
        savePension({ from, hyoujyun, premium: direct ? null : Number(inp.value) });
        close();
      });
      calc();
    }
  });
}

// ===== 画面の切り替え（戻るジェスチャーで戻れるよう履歴を使う） =====
let salaryInput = null;
let savedScroll = 0;
function go(view) {
  if (view === currentView()) return;
  history.pushState({ v: view }, '', '#' + view);
  showView(view);
}
const currentView = () => !$('#salaryView').hidden ? 'salary' : !$('#settingView').hidden ? 'setting' : 'cal';
function showView(view) {
  const was = currentView();
  if (was === 'cal' && view !== 'cal') savedScroll = window.scrollY;
  $('#calView').hidden = view !== 'cal';
  $('#salaryView').hidden = view !== 'salary';
  $('#settingView').hidden = view !== 'setting';
  if (view !== 'salary') salaryState = null;
  if (view === 'salary') { salaryState = null; renderSalary(); window.scrollTo(0, 0); }
  else if (view === 'setting') { renderSetting(); window.scrollTo(0, 0); }
  else { refreshAll(); window.scrollTo(0, savedScroll); }
}
let dialogBack = null;   // 入力画面が開いている時に戻るボタンを押したら呼ぶ
let ignorePop = false;   // 入力画面を閉じた時に自分で戻した履歴は無視する
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop = false; return; }
  if (dialogBack) { const f = dialogBack; dialogBack = null; f(); return; }
  document.querySelectorAll('.ov').forEach(o => o.remove());
  const h = location.hash.slice(1);
  // 給料計算の「入力内容」と「計算結果」の行き来。入れた数字は消さない
  if ((h === 'salary' || h === 'salary-result') && currentView() === 'salary' && salaryState) { salaryStep(h === 'salary-result'); return; }
  if (h === 'salary-result') history.replaceState({ v: 'salary' }, '', '#salary');
  showView(h === 'salary-result' ? 'salary' : h === 'salary' || h === 'setting' ? h : 'cal');
});
function back() { if (history.state && history.state.v) history.back(); else { history.replaceState(null, '', location.pathname); showView('cal'); } }
function rerenderView() { const v = currentView(); if (v === 'salary') renderSalaryDynamic(); else if (v === 'setting') renderSetting(); }

// ===== 給料計算 =====
let salaryState = null;
function salaryKind() {
  const src = salaryState.src;
  return !src.dailyNight ? 'kakujitsu' : data.settings.nikkin ? 'nikkin' : 'yakin';
}
function renderSalary() {
  const v = $('#salaryView');
  if (!salaryState) {
    let src = salaryInput;
    if (!src) { const next = ymNow() + 1; const m = ymM(next); src = { year: ymY(next), month: m, uriage: 0, koushutsu: 0, jyoumusu: 0, yuukyu: 0, noAbsence: true, sekinin: !(m === 1 || m === 5), dailyNight: false }; }
    salaryState = { src, uriage: String(src.uriage), koushutsu: String(src.koushutsu), jyoumusu: String(src.jyoumusu), yuukyu: String(src.yuukyu),
      payYm: YM(src.year, src.month), sekinin: src.sekinin };
  }
  const st = salaryState, dn = st.src.dailyNight, sekHi = dn ? 22 : 11, sekLo = dn ? 20 : 10;
  const numField = (id, label) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" class="inp" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="${esc(st[id])}"></div>`;
  const tg = (id, label, on) => `<label class="frow"><span class="lbl">${label}</span><input type="checkbox" class="tg" id="${id}" ${on ? 'checked' : ''}></label>`;
  v.innerHTML = `<div class="vbar"><button class="back" aria-label="戻る">←</button><span id="salTitle"></span></div>
  <div class="vbody" id="salOut" hidden>
    <div class="card" id="salResult"></div>
  </div>
  <div class="vbody" id="salIn">
    <div class="card">
      <h2>入力内容</h2>
      <div class="sub">カレンダーの集計値が入っています。必要なら直してください。</div>
      <div class="frow"><span class="lbl">給与年月</span><div class="stepper"><button id="pm">◀</button><span class="v" id="pymv"></span><button id="nm">▶</button></div></div>
      <div class="note">※2026年7月分から新賃率適用</div>
      <div class="frow"><span class="lbl">責任出番</span>
        <label class="radio"><input type="radio" name="sek" value="1">${sekHi}出番</label><label class="radio"><input type="radio" name="sek" value="0">${sekLo}出番</label></div>
      ${numField('uriage', '営業収入（円）')}
      ${numField('koushutsu', '公出営収（円）')}
      <div class="note">※責任出番を超えた分の営収（65%が公出手当）</div>
      ${numField('jyoumusu', dn ? '乗務数' : '乗務数（公出除く）')}
      ${numField('yuukyu', '有給（出番）')}
      ${tg('noAbsence', '欠勤なし（精勤手当）', true)}
      ${tg('noAccident', '事故なし（無事故手当）', data.settings.noAccident)}
      <div class="note" id="lowNote" hidden></div>
      ${tg('meeting', '明け集 出席・先月（教育手当）', data.settings.meeting)}
      <div class="pen" id="penSec"></div>
    </div>
    <div class="memo">
      ＊ 有給手当／1出番 ＝ 標準報酬月額 ÷ ${dn ? 30 : 15}（10円未満切捨て）<br>
      ＊ 標準報酬月額 ＝ 給与明細の厚生年金 ÷ 0.0915（毎年10月分の給料から変わります）<br>
      ＊ 新賃金は2026年7月分から適用
    </div>
    <div class="hrow">${dn ? '<button class="btn line" data-rt="nikkin">日勤歩率表</button><button class="btn line" data-rt="yakin">夜勤歩率表</button>' : '<button class="btn line" data-rt="kakujitsu">歩率表</button>'}</div>
  </div>
  <div class="salbar${BETA ? ' beta' : ''}"><button class="btn" id="salGo">計算する</button><button class="btn line" id="salFix" hidden>← 入力内容を直す</button></div>`;
  v.querySelector('.back').onclick = back;
  // 「計算する」で結果の画面へ。戻るジェスチャーでも入力内容に戻れるよう履歴を積む
  v.querySelector('#salGo').onclick = () => {
    if (document.activeElement) document.activeElement.blur();
    history.pushState({ v: 'salary-result' }, '', '#salary-result'); salaryStep(true);
  };
  v.querySelector('#salFix').onclick = back;
  for (const id of ['uriage', 'koushutsu', 'jyoumusu', 'yuukyu']) v.querySelector('#' + id).addEventListener('input', e => { st[id] = e.target.value; renderSalaryDynamic(); });
  // キーボードの ✓（Enter）はキーボードを閉じるだけ
  v.querySelectorAll('.inp').forEach(x => x.addEventListener('keydown', e => { if (e.key === 'Enter') x.blur(); }));
  v.querySelector('#pm').onclick = () => changeMonth(-1);
  v.querySelector('#nm').onclick = () => changeMonth(1);
  v.querySelectorAll('input[name=sek]').forEach(r => r.addEventListener('change', () => { st.sekinin = r.value === '1'; renderSalaryDynamic(); }));
  // 日勤・夜勤の切り替え（結果の見出しの行にある）。結果は描き直されるので、親要素で受ける
  v.querySelector('#salResult').addEventListener('click', e => {
    const b = e.target.closest('[data-kbn]'); if (!b) return;
    updateSettings(s => Object.assign(s, { nikkin: b.dataset.kbn === '1' })); renderSalaryDynamic();
  });
  v.querySelector('#noAbsence').addEventListener('change', e => {
    // 手で直した分はこの画面の中だけ
    st.absOverride = e.target.checked;
    renderSalaryDynamic();
  });
  v.querySelector('#noAccident').addEventListener('change', e => {
    // 責任出番に届いている時は普段の設定として保存。届いていない時はこの画面の中だけの変更にする
    if (salaryCleared()) updateSettings(s => Object.assign(s, { noAccident: e.target.checked }));
    else st.accOverride = e.target.checked;
    renderSalaryDynamic();
  });
  v.querySelector('#meeting').addEventListener('change', e => { updateSettings(s => Object.assign(s, { meeting: e.target.checked })); renderSalaryDynamic(); });
  v.querySelectorAll('[data-rt]').forEach(b => b.addEventListener('click', () => rateTable(b.dataset.rt)));
  function changeMonth(delta) { st.payYm += delta; const m = ymM(st.payYm); st.sekinin = !(m === 1 || m === 5); renderSalaryDynamic(); }
  salaryStep(false);
  renderSalaryDynamic();
}
/** 入力内容（false）と計算結果（true）の画面を切り替える */
function salaryStep(result) {
  const v = $('#salaryView'), st = salaryState;
  if (result) st.inScroll = window.scrollY;
  v.querySelector('#salIn').hidden = result; v.querySelector('#salOut').hidden = !result;
  v.querySelector('#salGo').hidden = result; v.querySelector('#salFix').hidden = !result;
  v.querySelector('#salTitle').textContent = result ? '給料明細書' : '給料計算';
  if (result) renderSalaryDynamic();
  window.scrollTo(0, result ? 0 : st.inScroll || 0);
}
/** 入力欄の数字。全角の数字やカンマもそのまま読む */
function salaryNum(x) { const n = parseInt(String(x).normalize('NFKC').replace(/[,、\s]/g, ''), 10); return Number.isFinite(n) ? n : 0; }
/** 責任出番をクリアしているか（乗務数＋有給） */
function salaryCleared() {
  const st = salaryState;
  return Salary.sekininCleared({ kind: salaryKind(), sekinin: st.sekinin, jyoumusu: salaryNum(st.jyoumusu), yuukyu: salaryNum(st.yuukyu) });
}
function renderSalaryDynamic() {
  const v = $('#salaryView'); if (v.hidden || !salaryState) return;
  const st = salaryState, s = data.settings, dn = st.src.dailyNight;
  const num = salaryNum;
  const pension = Pension.entryFor(s.pensionHistory, st.payYm);
  const needReview = Pension.needsReview(s.pensionHistory, st.payYm, s.pensionConfirmed);
  const kind = salaryKind();
  // 責任出番に届かない月は「欠勤なし」「事故なし」を外す（届けば付く）。手でチェックを直せばそちらを使う。
  // 乗務数などを変えて届く・届かないが入れ替わったら、手で直した分は取り消して決まりどおりに戻す
  const cleared = salaryCleared();
  if (st.wasCleared !== cleared) { st.wasCleared = cleared; st.absOverride = st.accOverride = null; }
  const noAccident = cleared ? s.noAccident : st.accOverride === true;
  const noAbsence = st.absOverride == null ? cleared : st.absOverride;
  const r = Salary.calc({ year: ymY(st.payYm), month: ymM(st.payYm), kind, uriage: num(st.uriage), koushutsu: num(st.koushutsu),
    jyoumusu: num(st.jyoumusu), yuukyu: num(st.yuukyu), noAbsence, noAccident, meeting: s.meeting,
    hyoujyun: pension ? pension.hyoujyun : 0, sekinin: st.sekinin });
  const w = r.main, minU = Salary.minUriage(r.isNewWage, st.sekinin);
  // 営業収入が下限より少ない時は手当が付かないので、スイッチも外して押せなくする（保存した設定は変えない。下限に届けば戻る）
  const low = num(st.uriage) < minU;
  for (const [id, on] of [['noAccident', noAccident], ['noAbsence', noAbsence]]) {
    const t = v.querySelector('#' + id); t.checked = on && !low; t.disabled = low; t.closest('.frow').style.opacity = low ? '.5' : '';
  }
  const ln = v.querySelector('#lowNote'); ln.hidden = !low;
  ln.textContent = `※営業収入が${yen(minU)}円に届いていないため、精勤・無事故・通勤手当は付きません`;
  const lost = [!noAbsence && '精勤', !noAccident && '無事故'].filter(Boolean).join('・');   // 責任出番に届かず付かない手当
  const badge = (t, bg, fg) => `<span class="badge" style="background:${bg};color:${fg}">${t}</span>`;
  const irow = (l, val) => `<div class="irow"><span>${l}</span><b>${val}</b></div>`;
  const d = r.diff, col = d > 0 ? '#2F855A' : d < 0 ? '#C53030' : 'gray', sg = d >= 0 ? '+' : '-';
  v.querySelector('#salResult').innerHTML =
    // 日勤・夜勤は一番上の帯の色で区別（日勤＝オレンジ、夜勤＝紺）。右のボタンで切り替え
    (dn ? (kind === 'nikkin'
      ? `<div class="kband day"><b>☀ 日勤の給与</b><button data-kbn="0">夜勤に切替 ⇄</button></div>`
      : `<div class="kband night"><b>🌙 夜勤の給与</b><button data-kbn="1">日勤に切替 ⇄</button></div>`) : '') +
    `<div class="hrow"><h2>${ymJp(st.payYm)}分給与</h2>` +
    badge(r.isNewWage ? '新賃金適用' : '旧賃金適用', r.isNewWage ? '#E7F7ED' : '#E8F3FC', r.isNewWage ? '#1F8A4C' : 'var(--blue)') + '</div>' +
    (r.note ? `<div style="color:#C53030;font-weight:700">${r.note}</div>` : '') +
    irow('本給・深夜手当・時間外手当', yen(w.honkyu) + '円') + irow('精勤手当', yen(w.seikin) + '円') + irow('無事故手当', yen(w.mujiko) + '円') +
    (!cleared && lost ? `<div class="note">※責任出番（${Salary.sekininCount({ kind, sekinin: st.sekinin })}出番）に届いていないため、${lost}手当は付きません（乗務数＋有給で判定）</div>` : '') +
    irow('通勤手当', yen(w.tsukin) + '円') +
    (low ? `<div class="note">※営業収入が${yen(minU)}円に届いていないため、精勤・無事故・通勤手当は付きません</div>` : '') +
    irow('教育手当', yen(w.kyouiku) + '円') + irow('公出手当（65%）', yen(w.koushutsuTeate) + '円') +
    irow('有給手当', yen(w.yuukyuTeate) + '円') + irow('歩率（手当除く）', w.rate.toFixed(2) + '%') +
    `<div class="total"><span>総支給額</span><span class="n">${yen(w.total)}円</span></div>` +
    `<div class="diff"><span>${r.isNewWage ? '旧賃金' : '新賃金'}との差額</span><b style="color:${col}">${sg}${yen(Math.abs(d))}円（${sg}${r.diffPct.toFixed(2)}%）</b></div>`;
  v.querySelector('#pymv').textContent = `${ymJp(st.payYm)}分`;
  v.querySelectorAll('input[name=sek]').forEach(x => { x.checked = (x.value === '1') === st.sekinin; });
  // 標準報酬月額
  const yk = num(st.yuukyu);
  let ph = `<div class="hrow" style="justify-content:space-between"><b style="font-size:14px">標準報酬月額（有給手当に使用）</b><button class="btn ghost" id="penEdit">${pension ? '変更' : '登録する'}</button></div>`;
  if (!pension) ph += `<div style="font-size:13px;color:${yk >= 1 ? 'red' : 'gray'};font-weight:${yk >= 1 ? 700 : 400}">${ymJp(st.payYm)}分に使う値が未登録です。給与明細の「厚生年金」の額を入れてください。</div>`;
  else {
    const perDay = Math.floor(pension.hyoujyun / 300) * 10;
    ph += `<div style="font-size:14px">${esc(pensionLabel(pension))}</div><div style="font-size:13px;color:#555">有給手当 1出番 ${yen(dn ? perDay : perDay * 2)}円</div>`;
  }
  if (needReview) ph += `<div class="warn">⚠ ${ymY(Pension.latestChangeMonth(st.payYm))}年10月分から標準報酬月額が変わっている可能性があります。給与明細の厚生年金の額を確認してください。
    <div class="hrow"><button class="btn ghost" id="penNew">新しい額を登録</button><button class="btn ghost" id="penSame">変わっていない</button></div></div>`;
  const ps = v.querySelector('#penSec'); ps.innerHTML = ph;
  const edit = () => pensionDialog(needReview || !pension ? Pension.latestChangeMonth(st.payYm) : pension.from);
  ps.querySelector('#penEdit').onclick = edit;
  if (needReview) {
    ps.querySelector('#penNew').onclick = edit;
    ps.querySelector('#penSame').onclick = () => { const y = ymY(Pension.latestChangeMonth(st.payYm)); updateSettings(s2 => Object.assign(s2, { pensionConfirmed: s2.pensionConfirmed.concat([y]) })); renderSalaryDynamic(); };
  }
}

/** 歩率表（プログラム内の表から作る） */
function rateTable(kind) {
  const nik = kind === 'nikkin';
  const tbl = nik ? Salary.RATES_NIKKIN : Salary.RATES_KAKUJITSU;
  const man = v => String(Number((v / 10000).toFixed(2))) + '万';   // 40万・43.7万・44.85万（末尾の0だけ消す）
  let rows = '';
  tbl.forEach((rate, i) => {
    rows += `<tr><td>${man(330000 + i * 10000)}〜</td><td>${man(379500 + i * 11500)}〜</td><td>${rate.toFixed(2)}%</td></tr>`;
  });
  rows += nik ? `<tr><td>59万〜</td><td>67.85万〜</td><td>59.24%</td></tr><tr><td>599,990〜</td><td>689,989〜</td><td>59.50%</td></tr><tr><td>60万〜</td><td>69万〜</td><td>60.25%</td></tr>`
    : `<tr><td>90万〜</td><td>103.5万〜</td><td>${Salary.TOP_KAKUJITSU.toFixed(2)}%</td></tr>`;
  const title = nik ? '日勤歩率表' : kind === 'yakin' ? '夜勤歩率表' : '歩率表（隔日）';
  const low = nik ? `責任出番に届かない営収は旧52.00%。旧33万未満（責任10出番で30万以上）・新37.95万未満は${Salary.RATES_NIKKIN[0].toFixed(2)}%`
    : '責任出番に届かない営収は旧52.00%。旧33万未満（責任10出番で30万以上）・新37.95万未満は48.00%';
  openDialog({ title, body: `<div class="sub">${low}</div><div class="sthead" style="overflow-x:auto"><table class="rt"><tr><th>旧賃金 営収</th><th>新賃金 営収</th><th>歩率</th></tr>${rows}</table></div>`, buttons: [{ label: '閉じる', cls: '' }] });
}

// ===== 設定 =====
function renderSettingWeatherBtn() {
  const b = document.querySelector('#wxBtn'); if (!b) return;
  b.disabled = Weather.loading; b.textContent = Weather.loading ? '取得中…' : '今すぐ更新';
}
/**
 * 隔日の出番変更の相方：出変休を入れたら前日・翌日のどちらを出変出にするか、出変出を入れたら前日・翌日のどちらの出番日を出変休にするかを聞く。
 * 出変休・出変出を外した時は、となりに残った相方も消すか聞く。聞く画面から入れた値では、もう聞き返さない
 */
/**
 * 出番日 d のとなりで、出番でないのに乗務の記録（出変出・営収・出）があり、まだ相方の出変休がない日。なければ null。
 * 相方がある＝その日のもう片方のとなりの出番日が出変休になっている
 */
function movedNeighbor(d) {
  if (!isOwnShift(d)) return null;
  const st = data.sales, get = x => st[x] == null ? '' : String(st[x]);
  for (const x of [addDays(d, -1), addDays(d, 1)]) {
    if (isOwnShift(x)) continue;
    const n = Values.norm(get(x));
    if (!(n === '出変出' || n === '出' || Values.isRevenue(get(x)))) continue;
    const other = x < d ? addDays(x, -1) : addDays(x, 1);
    if (isOwnShift(other) && Values.isOff(get(other))) continue;   // もう片方の出番日から移した分
    return x;
  }
  return null;
}
function afterShiftMove(d, prev) {
  const st = data.sales, get = x => st[x] == null ? '' : String(st[x]);
  const v = get(d), md = x => `${dMonth(x)}/${dDay(x)}`;
  const isChg = x => Values.norm(x) === '出変出';
  const near = [addDays(d, -1), addDays(d, 1)];
  const empty = x => get(x).trim() === '';
  const side = x => x < d ? '前日' : '翌日';
  // 入れた：相方の候補（入力済みの日は上書きしない）
  const ask = (pairWord, cand, title, msg) => {
    if (!cand.length) return;
    openDialog({
      title, body: `<div style="font-size:14px">${msg}</div>`,
      buttons: cand.map(x => ({ label: `${side(x)}（${md(x)}）を${pairWord === '休' ? '出変休' : '出変出'}にする`, cls: '', onClick: () => {
        const r = submit(x, pairWord); refreshAll(); toast(r.ok ? `${md(x)}を${pairWord === '休' ? '出変休' : '出変出'}にしました` + (r.msg ? '\n' + r.msg : '') : r.msg);
      } })).concat([{ label: '自分で入れる（離れた日など）' }])
    });
  };
  const worked = x => isChg(get(x)) || Values.isWork(get(x)) || Values.isRevenue(get(x));
  // 出番でない日 x の相方の出変休（x のとなりの出番日の出変休。d は除く）がもうあるか
  // y の出変休は、y の反対どなりにも乗務の記録（出番でない日）がある時はそちらの相方とみなす
  const paired = x => [addDays(x, -1), addDays(x, 1)].some(y => {
    if (y === d || !isOwnShift(y) || !Values.isOff(get(y))) return false;
    const z = y < x ? addDays(y, -1) : addDays(y, 1);
    return isOwnShift(z) || !worked(z);
  });
  if (Values.isOff(v) && !Values.isOff(prev)) {
    // となりの出番でない日に、もう乗務の記録（営収・出変出）があって相方がいなければ、その日と組なので聞かない
    if (near.some(x => !isOwnShift(x) && worked(x) && !paired(x))) return;
    return ask('出変出', near.filter(x => !isOwnShift(x) && empty(x)), 'どこに移しましたか？', `${md(d)}を出変休にしました。乗務する日に「出変出」を入れます。`);
  }
  // 出番でない日に営収を入れた時（空欄・出変出からでなく）も、移す前の出番日を聞く。相方の出変休がもうあれば聞かない
  if (!isOwnShift(d) && Values.isRevenue(v) && !Values.isRevenue(prev) && !isChg(prev) && !paired(d)) {
    return ask('休', near.filter(x => isOwnShift(x) && empty(x)), 'どの出番日から移しましたか？', `${md(d)}は出番でない日です。出番を移したのなら、移す前の出番日に「出変休」を入れます。`);
  }
  if (isChg(v) && !isChg(prev) && !paired(d)) {
    return ask('休', near.filter(x => isOwnShift(x) && empty(x)), 'どの出番日から移しましたか？', `${md(d)}を出変出にしました。移す前の出番日に「出変休」を入れます。`);
  }
  // 外した：となりに残った相方を消すか聞く
  const leftover = (word, test) => {
    const pairs = near.filter(x => test(get(x)) && (word === '出変出' ? !isOwnShift(x) : isOwnShift(x)));
    if (!pairs.length) return;
    confirmDialog(`${word}も消しますか？`, `${md(d)}の${word === '出変出' ? '出変休' : '出変出'}を外しました。となりの${pairs.map(md).join('・')}に${word}が残っています。出番変更を取り消したのなら、${word}も消してください。`, `${word}を消す`, () => {
      const yms = [...new Set(pairs.map(Shift.periodMonthOf))], before = yms.map(ym => ledger().consumedPaidIn(ym));
      const s2 = Object.assign({}, data.sales); for (const x of pairs) s2[x] = '';
      update(Object.assign({}, data, { sales: s2 }));
      const notes = yms.map((ym, i) => paidNote(pairs[0], '', ym, before[i])).filter(Boolean);
      toast(`${pairs.map(md).join('・')}の${word}を消しました` + (notes.length ? '\n' + notes.join('\n') : ''));
    });
  };
  if (Values.isOff(prev) && !Values.isOff(v)) return leftover('出変出', isChg);
  // 出変出の日に営収を入れた時（乗務した）は外したのではないので聞かない
  if (isChg(prev) && !isChg(v) && !Values.isRevenue(v)) return leftover('出変休', x => Values.isOff(x));
}
/** 今の画面と勤務が違う日を押した時：入力はせず、その日の勤務の画面に切り替えられるようにする */
function wrongWorkDialog(d) {
  const h = ownHann(d), hn = Holidays.nameOf(d);
  openDialog({
    title: `${dMonth(d)}月${dDay(d)}日（${WEEK[dow(d)]}）` + (hn ? `<div class="hn">${esc(hn)}</div>` : ''),
    body: `<div style="font-size:14px">${esc(wrongWorkDay(d))}</div>`,
    buttons: [{ label: '閉じる' }, { label: `${Shift.PATTERN_LABELS[h]}の画面にする`, cls: '', onClick: () => { setPattern(h); refreshAll(); } }]
  });
}
/** ほかの班の予定を見ている時に日付を押した時：乗務・当番・天気だけ出す（入力はしない） */
function otherDayDialog(d) {
  const p = pattern(), hn = Holidays.nameOf(d), w = Weather.data[d];
  let body = `<div>乗務：${Shift.workingDrivers(d)}　当番：${Shift.dutyOfficer(d)}</div>`;
  body += `<div style="font-size:14px">${esc(Shift.PATTERN_LABELS[p] || p)}：${Shift.isShiftDay(d, p) ? '出番の日' : '出番でない日'}</div>`;
  if (w) body += `<div style="font-size:14px">${Weather.icon(w.code)} ${w.max != null && w.min != null ? `最高${w.max}℃ / 最低${w.min}℃` : ''}</div>`;
  body += `<div style="font-size:13px;color:#7A4B00;margin-top:8px">ほかの班の予定を表示中です。入力は「▼」で自分の班（${esc(Shift.PATTERN_LABELS[ownKakujitsu()] || ownLabel())}）に戻してから行ってください。</div>`;
  openDialog({ title: `${dMonth(d)}月${dDay(d)}日（${WEEK[dow(d)]}）` + (hn ? `<div class="hn">${esc(hn)}</div>` : ''), body, buttons: [{ label: '閉じる' }] });
}
// ===== 自分の班（隔日）の履歴 =====
const HANNS = ['1', '2', '3', '4', '5', DAILY_NIGHT];
function hannCardHtml() {
  const h = data.settings.hannHistory, cur = curHannEntry();
  return `<div class="card" style="background:#FFF5FA">
    <div class="hrow" style="justify-content:space-between;flex-wrap:nowrap">
      <div style="display:flex;flex-direction:column;gap:4px;min-width:0">
        <span style="white-space:nowrap"><b>🚕 自分の班</b>　<b style="background:${Shift.PATTERN_COLORS[cur.hann]};padding:2px 8px;border-radius:6px">${Shift.PATTERN_LABELS[cur.hann]}</b></span>
        <span style="font-size:13px;color:#555">${cur.from === Shift.START ? '最初から' : hannShort(cur.from) + 'から'}</span>
      </div>
      <button class="btn ghost" id="hannOpen" style="white-space:nowrap;font-size:15px">異動・訂正 ›</button>
    </div>
    ${h ? '' : `<div style="font-size:13px;color:#C62828;margin-top:6px">まだ決めていません（今は${Shift.PATTERN_LABELS[cur.hann]}として計算しています）</div>`}
  </div>`;
}
/** 履歴を古い順に */
const hannAsc = () => (data.settings.hannHistory || ownHist()).slice().sort((a, b) => a.from < b.from ? -1 : 1);
/** 今日の自分の班の行 */
function curHannEntry() {
  const asc = hannAsc(), t = todayIso();
  return asc.filter(e => e.from <= t).pop() || asc[0];
}
const hannShort = d => `${dYear(d)}/${dMonth(d)}/${dDay(d)}`;
/** 変わった日の入力を調べる。だめな時はその理由の文を返す（2025/1/1より前は計算しないので選べない） */
function hannDateErr(d) {
  if (!d) return '変わった日を選んでください';
  if (d <= Shift.START) return `${jpDate(Shift.START)}以前の日は選べません（計算は${jpDate(Shift.START)}からのため）。ずっと前から今の班なら、「最初〜」の行の「訂正」で班を直してください。`;
  return '';
}
/** 履歴を変えたあと、開いている画面を描き直す */
function afterHannChange() { renderSetting(); setTimeout(hannDialog, 0); }
/**
 * 自分の班（異動・訂正）：設定の「異動・訂正 ›」と「▼」メニューから開く。
 * 一番上に「＋ 異動した日を追加」、その下に履歴（新しい順。今日の班に「現在」）。行の「訂正 ›」で直す
 */
function hannDialog() {
  const asc = hannAsc(), cur = curHannEntry(), L = k => Shift.PATTERN_LABELS[k];
  const rows = asc.map((e, i) => {
    const next = asc[i + 1];
    const range = (e.from === Shift.START ? '最初' : hannShort(e.from)) + '〜' + (next ? hannShort(addDays(next.from, -1)) : '');
    return `<div class="hrow" style="justify-content:space-between;flex-wrap:nowrap;padding:8px 2px;border-top:1px solid #EEF1F4">
      <span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${e === cur ? '<span style="font-size:12px;color:#fff;background:#C2185B;border-radius:6px;padding:1px 7px">現在</span>' : ''}<span>${range}</span><b style="background:${Shift.PATTERN_COLORS[e.hann]};padding:1px 8px;border-radius:6px">${L(e.hann)}</b></span>
      <button class="btn ghost" data-hedit="${e.from}" style="white-space:nowrap">訂正 ›</button></div>`;
  }).reverse().join('');
  openDialog({
    title: '自分の班（異動・訂正）',
    body: `<button class="btn ghost" id="hdAdd" style="display:block;width:100%;text-align:left;padding:10px 2px;font-size:15px">＋ 異動した日を追加</button>
      ${rows}
      <div style="font-size:13px;color:#666;margin-top:10px">変わった日より前は、前の班で出番・公出・有給を計算します。</div>`,
    buttons: [{ label: '閉じる', cls: '' }],
    onMount: (ov, close) => {
      ov.querySelector('#hdAdd').onclick = () => { close(); setTimeout(addHannDialog, 0); };
      ov.querySelectorAll('[data-hedit]').forEach(b => b.onclick = () => { close(); setTimeout(() => editHannDialog(b.dataset.hedit), 0); });
    }
  });
}
/** 異動した日を追加：変わった日と新しい班を選ぶ */
function addHannDialog() {
  let dlg = null;
  openDialog({
    title: '異動した日を追加', onMount: ov => { dlg = ov; },
    body: `<div style="font-size:14px">① 変わった日</div>
      <input type="date" id="haFrom" class="inp" style="max-width:200px" min="${addDays(Shift.START, 1)}" aria-label="変わった日">
      <div style="font-size:14px;margin-top:10px">② 新しい班</div>
      <select id="haSel" class="inp" style="max-width:200px" aria-label="新しい班"><option value="">班を選んでください</option>${HANNS.map(k => `<option value="${k}">${Shift.PATTERN_LABELS[k]}</option>`).join('')}</select>
      <div class="errtxt" id="haErr"></div>
      <div style="font-size:13px;color:#666">この日から新しい班で計算します。前の日までは今の班のままです。</div>`,
    buttons: [{ label: '戻る', onClick: () => { setTimeout(hannDialog, 0); } }, { label: '登録する', cls: '', onClick: () => {
      const d = parseDate(dlg.querySelector('#haFrom').value), hann = dlg.querySelector('#haSel').value, err = dlg.querySelector('#haErr');
      const de = hannDateErr(d); if (de) { err.textContent = de; return false; }
      if (!hann) { err.textContent = '新しい班を選んでください'; return false; }
      addOwnHann(d, hann); afterHannChange();
    } }]
  });
}
/** 履歴の1行を訂正：班（最初の行以外は日付も）を直す。2行以上ある時は削除もできる */
function editHannDialog(from) {
  const e = hannAsc().find(x => x.from === from); if (!e) return;
  const h = data.settings.hannHistory, isStart = from === Shift.START, L = k => Shift.PATTERN_LABELS[k]; let dlg = null;
  const canDel = h && h.length > 1;
  openDialog({
    title: isStart ? '最初の班を訂正' : '班の履歴を訂正', onMount: ov => { dlg = ov; const del = ov.querySelector('#heDel'); if (del) del.style.marginRight = 'auto'; },
    body: `${isStart ? '<div style="font-size:14px">最初に選んだ班が間違っていた時に直します。</div>' : `<div style="font-size:14px">変わった日</div><input type="date" id="heFrom" class="inp" style="max-width:200px" min="${addDays(Shift.START, 1)}" value="${from}" aria-label="変わった日">`}
      <div style="font-size:14px;margin-top:10px">班</div>
      <select id="heSel" class="inp" style="max-width:200px" aria-label="班">${HANNS.map(k => `<option value="${k}"${k === e.hann ? ' selected' : ''}>${L(k)}</option>`).join('')}</select>
      <div class="errtxt" id="heErr"></div>`,
    buttons: (canDel ? [{ label: 'この行を削除', cls: 'ghost danger', id: 'heDel', onClick: () => {
      setTimeout(() => confirmDialog('この行を削除しますか？', `${isStart ? '最初' : hannShort(from)}からの${L(e.hann)}を履歴から消します。`, '削除', () => {
        const rest = data.settings.hannHistory.filter(x => x.from !== from);
        // 一番古い行を消した時は、残りの一番古い行を「最初から」にする
        if (rest.length && rest[0].from > Shift.START && !rest.some(x => x.from <= Shift.START)) rest[0] = { from: Shift.START, hann: rest[0].hann };
        setHannHistory(rest); afterHannChange();
      }), 0);
    } }] : []).concat([{ label: '戻る', onClick: () => { setTimeout(hannDialog, 0); } }, { label: '訂正する', cls: '', onClick: () => {
      const hann = dlg.querySelector('#heSel').value;
      if (isStart) {
        if (hann === e.hann) { setTimeout(hannDialog, 0); return; }
        setTimeout(() => confirmDialog('最初の班を訂正しますか？', startFixMsg(hann), '訂正する', () => { addOwnHann(Shift.START, hann); afterHannChange(); }), 0);
        return;
      }
      const d = parseDate(dlg.querySelector('#heFrom').value);
      const de = hannDateErr(d); if (de) { dlg.querySelector('#heErr').textContent = de; return false; }
      const base = (data.settings.hannHistory || ownHist()).filter(x => x.from !== from);
      let list = base.filter(x => x.from !== d).concat([{ from: d, hann }]).sort((a, b) => a.from < b.from ? -1 : 1);
      list = list.filter((x, i) => i === 0 || x.hann !== list[i - 1].hann);
      setHannHistory(list); toast(`${jpDate(d)}から${L(hann)}に訂正しました`); afterHannChange();
    } }])
  });
}
function setHannHistory(list) {
  const m = new Map(); for (const e of list) m.set(e.from, e.hann);
  const out = [...m.keys()].sort().map(from => ({ from, hann: m.get(from) }));
  const now = Shift.hannAt(todayIso(), out);
  // 表示中の班も今の自分の班（日勤・夜勤）に合わせる
  updateSettings(st => Object.assign(st, { hannHistory: out, pattern: now }, now === DAILY_NIGHT ? {} : { hann: now }));
  fillDailyNightDefaults();
}
/**
 * 自分の班を「この日から◯班」にする。from が Shift.START（最初から）の時は、最初の班だけを直す（異動した日からの班はそのまま）。
 * となり合って同じ班の行は1つにまとめる
 */
function addOwnHann(from, hann) {
  const base = (data.settings.hannHistory || ownHist()).slice().sort((a, b) => a.from < b.from ? -1 : 1);
  let list;
  if (from === Shift.START) { list = base.slice(1); list.unshift({ from: Shift.START, hann }); }
  else list = base.filter(e => e.from !== from).concat([{ from, hann }]).sort((a, b) => a.from < b.from ? -1 : 1);
  list = list.filter((e, i) => i === 0 || e.hann !== list[i - 1].hann);
  setHannHistory(list);
  toast(from === Shift.START ? `最初の班を${Shift.PATTERN_LABELS[hann]}に直しました` : `${jpDate(from)}から${Shift.PATTERN_LABELS[hann]}にしました`);
}
/** 「最初から」を選んだ時の確認の文 */
function startFixMsg(hann) {
  const later = (data.settings.hannHistory || ownHist()).filter(e => e.from > Shift.START);
  return `最初の班を${Shift.PATTERN_LABELS[hann]}に直します。` + (later.length ? '異動した日からの班はそのままです。' : 'これまでの全部の期間が、この班で計算し直されます。');
}
function bindHannCard(v) {
  v.querySelector('#hannOpen').onclick = hannDialog;
}
/**
 * 自分の班をまだ決めていない時（v58で追加）は、最初に一度だけ聞く。
 * ①今の班 → ②ずっとその班か（全期間）、途中で変わったか（変わった日と、その前の班）。決まったら then を呼ぶ
 */
function askOwnHann(then) {
  const done = () => { if (then) setTimeout(then, 0); };
  if (data.settings.hannHistory) return done();
  if (pattern() === DAILY_NIGHT && !Object.keys(data.sales).length) return done();   // 日勤・夜勤だけ使っている人には聞かない
  const cur = ownHist()[0].hann, L = k => Shift.PATTERN_LABELS[k];
  const btns = (attr, sel, skip) => HANNS.filter(k => k !== skip).map(k => `<button data-${attr}="${k}" style="background:${Shift.PATTERN_COLORS[k]}${k === sel ? ';font-weight:700' : ''}">${L(k)}</button>`).join('');
  const step1 = () => openDialog({
    title: '今の自分の班を選んでください',
    body: `<div style="font-size:14px">出番日・公出・有給の判定は「自分の班」で行います。上の「▼」でほかの班を選んでも、予定を見るだけになります。</div>
      <div class="wbtns" style="margin-top:10px">${btns('oh', cur)}</div>`,
    dismissable: false, buttons: [],
    onMount: (ov, close) => ov.querySelectorAll('[data-oh]').forEach(b => b.onclick = () => { close(); setTimeout(() => step2(b.dataset.oh), 0); })
  });
  const finish = (list, msg) => { setHannHistory(list); toast(msg); done(); };
  const step2 = now => openDialog({
    title: `ずっと${L(now)}でしたか？`,
    body: `<div style="font-size:14px">途中で班が変わった（異動した、隔日と日勤・夜勤を切り替えた）時は、変わった日と、その前の班を選びます。</div>`,
    dismissable: false,
    buttons: [{ label: '← 班を選び直す', onClick: () => { setTimeout(step1, 0); } },
      { label: '途中で変わった', onClick: () => { setTimeout(() => step3(now), 0); } },
      { label: `はい（全期間${L(now)}）`, cls: '', onClick: () => finish([{ from: Shift.START, hann: now }], `自分の班を${L(now)}（全期間）にしました`) }]
  });
  const step3 = now => {
    let prev = null;
    openDialog({
      title: `${L(now)}になった日と、その前の班`,
      body: `<div class="hrow" style="flex-wrap:wrap"><label style="font-size:14px">${L(now)}になった日</label><input type="date" id="ohFrom2" class="inp" style="max-width:170px" aria-label="${L(now)}になった日"></div>
        <div style="font-size:14px;margin-top:6px">その前の班</div><div class="wbtns" style="margin-top:4px">${btns('op', null, now)}</div>
        <div class="errtxt" id="ohErr"></div>
        <div style="font-size:13px;color:#666;margin-top:6px">※ 2回以上変わった人は、あとで設定画面の「🚕 自分の班」の「異動・訂正」で追加してください。</div>`,
      dismissable: false,
      onMount: ov => ov.querySelectorAll('[data-op]').forEach(b => b.onclick = () => {
        prev = b.dataset.op; ov.querySelectorAll('[data-op]').forEach(x => { x.style.fontWeight = x === b ? '700' : ''; x.style.outline = x === b ? '3px solid #1F6FC5' : ''; });
      }),
      buttons: [{ label: '← 戻る', onClick: () => { setTimeout(() => step2(now), 0); } },
        { label: '決定', cls: '', onClick: () => {
          const ov = document.getElementById('ohFrom2').closest('.ov'), err = ov.querySelector('#ohErr');
          const from = parseDate(ov.querySelector('#ohFrom2').value);
          if (!from || from <= Shift.START) { err.textContent = `${L(now)}になった日を選んでください`; return false; }
          if (!prev) { err.textContent = 'その前の班を選んでください'; return false; }
          finish([{ from: Shift.START, hann: prev }, { from, hann: now }], `${jpDate(from)}から${L(now)}（その前は${L(prev)}）にしました`);
        } }]
    });
  };
  step1();
}

function renderSetting() {
  const v = $('#settingView'); if (v.hidden) return;
  const hire = data.hireDate;
  let grantInfo = '';
  if (hire) {
    const n = new Date(); const until = iso(n.getFullYear() + 1, n.getMonth() + 1, Math.min(n.getDate(), 28));
    const gs = PaidLeave.grants(hire, until).slice(-3);
    grantInfo = gs.length ? '付与日（直近）：' + gs.map(g => `${jpDate(g.date)} ${g.days}日`).join('、') : `初回付与日：${jpDate(PaidLeave.firstGrantDate(hire))}`;
  }
  const hist = data.settings.pensionHistory.slice().sort((a, b) => b.from - a.from);
  const standalone = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  v.innerHTML = `<div class="vbar"><button class="back" aria-label="戻る">←</button>設定<button class="appver" id="appver" aria-label="最新の版を読み込み直す">${APP_VERSION} ↻</button></div>
  <div class="vbody">
    <div class="card" style="background:#F0FFF0"><h2>📅 入社年月日</h2>
      <div class="big">${hire ? jpDate(hire) : '未設定'}</div>
      <div class="hrow"><input type="date" id="hire" class="inp" style="max-width:220px" value="${hire || ''}" aria-label="入社年月日">${hire ? '<button class="btn ghost" id="hireClr">クリア</button>' : ''}</div>
      ${grantInfo ? `<div style="font-size:13px;color:#555">${grantInfo}</div>` : ''}
      <div style="font-size:13px;color:#666">※ 入社年月日を入れると、カレンダーの有給付与日に ㊒ が付き、有給残が計算されます。</div>
    </div>
    ${BETA ? `<div class="card" style="background:#F6EEFA"><h2>🧪 試験版</h2>
      <div style="font-size:14px">試験版のデータを消して、本番のカレンダーのデータをもう一度コピーします。本番のデータは変わりません。</div>
      <button class="btn wide" id="betaReload" style="background:#7B1FA2">本番のデータで入れ直す</button></div>` : ''}
    ${hannCardHtml()}
    <div class="card" style="background:#FFFDF5"><h2>💴 標準報酬月額（有給手当の計算に使用）</h2>
      <div style="font-size:13px;color:#555">毎年9月に見直され、10月分の給料から変わります。給与明細の「厚生年金」の額を、変わった月ごとに登録してください。過去の月の給料は、その当時の値で計算されます。<b style="color:#D32F2F">標準報酬月額の9.15%が厚生年金額になります。</b></div>
      ${hist.length ? '' : '<div style="color:gray">未登録</div>'}
      ${hist.map(e => `<div class="pen-row">${pensionRowHtml(e, `<span class="pen-b"><button class="btn ghost" data-pe="${e.from}">変更</button><button class="btn ghost danger" data-pd="${e.from}">削除</button></span>`)}</div>`).join('')}
      <div><button class="btn" id="penAdd">＋ 登録する</button></div>
    </div>
    <div class="card" style="background:#F0F8FF"><h2>💾 データのバックアップと復元</h2>
      <div style="font-size:14px">データはこのスマホのブラウザ内に保存されています。機種変更やブラウザのデータ消去に備えて、ときどきバックアップを保存してください。Android版・Web版（出番ですョ!）のバックアップファイルからも復元できます。</div>
      <button class="btn wide" id="exp" style="background:#2196F3">📥 バックアップを保存</button>
      <div style="font-size:13px;color:#555;margin-top:-2px">スマホの「ダウンロード」フォルダに保存されます。</div>
      ${navigator.share ? '<div><button class="btn ghost" id="expShare" style="padding:4px 0;font-size:14px">☁️ Googleドライブなどに保存（共有）</button></div>' : ''}
      <button class="btn wide" id="imp" style="background:#FF9800">📤 バックアップから復元</button>
      <div style="font-size:14px">${(() => { const m = backupMeta(); const c = inputCount(data);
        const close = latestClose(), due = backupDue(m);
        const st = due ? '<b style="color:#C53030">未保存</b>' : '<b style="color:#2F855A">保存済み ✅</b>';
        const last = m ? `${jpDate(m.date)}（${daysSince(m.date) === 0 ? '今日' : daysSince(m.date) + '日前'}）${m.count}件 → 今 ${c}件` : `まだありません（今のデータ ${c}件）`;
        return `${closeLabel(close)}の分：${st}<br><span style="font-size:13px;color:#555">最終バックアップ：${last}</span><br><span style="font-size:12px;color:#888">※ 毎月19日以降、その月の18日締めの分を保存するまでお知らせが出ます。</span>`; })()}</div>
      <div style="font-size:13px;color:#666">※ 復元しても今のデータは消えません。空いている日だけ、バックアップの内容を戻します。</div>
      <div style="font-size:13px;color:#666">※ 機種変更の前は、保存したファイルを新しいスマホに移すか、Googleドライブなどに保存してください。</div>
    </div>
    <div class="card"><h2>🔑 合言葉（営収取込）</h2>
      <div style="font-size:14px">営収リストの読み取りに使います。納金電卓と同じ合言葉で、どちらかで入れれば両方で使えます。</div>
      <div id="rpState" style="font-weight:700"></div>
      <div class="hrow"><button class="btn" id="rpSet"></button><button class="btn line" id="rpDel">消す</button></div>
    </div>
    <div class="card"><h2>👁 表示</h2>
      <div style="font-size:14px">カレンダーのマスに出すものを選びます。チェックを外すと表示されません。</div>
      <label class="disp all"><input type="checkbox" id="dispAll">全て</label>
      ${DISP_ITEMS.map(([k, t]) => `<label class="disp"><input type="checkbox" data-disp="${k}" ${showOpt(k) ? 'checked' : ''}>${t}</label>`).join('')}
    </div>
    <div class="card"><h2>🌤 天気</h2>
      <div style="font-size:14px">Open-Meteo（気象庁モデル優先）。予報は8時間ごとに自動更新、過去は実際の天気を表示します。地点：中央区役所付近</div>
      <div><button class="btn line" id="wxBtn"></button></div>
    </div>
    ${standalone ? '' : `<div class="card" style="background:#FFF8E8"><h2>📱 ホーム画面に追加</h2>
      <div style="font-size:14px">Safariの共有ボタン（□↑）→「ホーム画面に追加」で、アプリのように全画面で使えます。ホーム画面から開くと、しばらく使わなくてもデータが消されにくくなります。</div></div>`}
    <div class="card" style="background:#F8F8FF"><h2>📖 使い方</h2><ul class="help">
      <li><b>入力</b>　日付をタップ → 営収の金額を入れて「保存」。出・休・有給・欠勤・出変出は、ボタンを押すだけで記録されます。</li>
      <li><b>マスの色（自分の班）</b>　班の色＝乗務する日（出番日・出変出）、白＝乗務しない日（出番でない日・休んだ日）。休んだ理由はラベルの色で見分けます（出変休＝灰色、有給＝緑、欠勤＝赤、公出消＝オレンジ）。</li>
      <li><b>出番変更（隔日）</b>　乗務する先の日（出番でない日）に「出変出」、移す前の出番日に「出変休」を入れます（2つで1組）。締め日をまたいで移すと、その期間の合計日数と公出の数が変わります。出・有給・欠勤・出変休は出番日だけ、出変出は出番でない日だけに入れられます。「出」は、乗務する（した）出番日で営収がまだの日に使います。</li>
      <li><b>自分の班</b>　出番日・公出・有給の判定は、設定の「自分の班」で行います。上の「▼」でほかの班を選ぶと、その班の予定を見られます（入力・集計は自分の班のまま）。異動や、隔日と日勤・夜勤の切り替えがあったら、設定の「自分の班」の「異動・訂正」で「異動した日を追加」します。有給残は隔日と日勤・夜勤を通して数えます。</li>
      <li><b>メモ</b>　入力画面の一番下に書き、「保存」で保存します。メモがある日は <b style="color:#7B1FA2">㋱</b> が付きます。</li>
      <li><b>色と印</b>　濃い紫＝営収あり、薄い赤＝有給、赤＝欠勤、赤枠＝残っている公出、㊒＝有給の付与日。</li>
      <li><b>締め期間</b>　前月19日〜当月18日（「締め日」の帯が付いた日が締め日）。上の年月をタップすると、好きな月へ移動できます。</li>
      <li><b>有給取得のリスト</b>　集計欄の有給残の横にある「有給取得リスト」をタップ。付与期間ごとに、取った日・公出消・予定が古い順に並びます。日付を押すとその日へ移動します。</li>
      <li><b>営収取込</b>　集計欄の「📷 営収取込」で、会社の端末の「指導用データ」を撮影すると、その期間の営収をまとめて入れます（合言葉が必要）。</li>
      <li><b>公出と有給・欠勤</b>　公出が残っている期間に休んだ日は、届けがなくても公出の取り消しになり、欠勤にはなりません。欠勤・有給を入れると「公出消」と表示されます（有給残は減らず、欠勤にも数えません）。公出の数だけ、まず欠勤、次に日付の早い有給から公出消になります。あとで出番変更で公出の数が変わると、自動で付け直します。<br>※隔日勤務は 2026/4/19 からのルールです。</li>
      <li><b>日勤・夜勤</b>　空欄の平日は「出」、土日祝は「休」が自動で入ります。責任出番は 乗務＋有給 が22出番（1月・5月は20出番）以上でクリア。土日祝は有給を取れません。</li>
    </ul></div>
  </div>`;
  v.querySelector('.back').onclick = back;
  v.querySelector('#appver').onclick = () => confirmDialog('最新の版を読み込み直しますか？', 'ブラウザに残っている古い画面のファイルを消して、サーバーから読み込み直します。入力したデータは消えません。', '読み込み直す', forceUpdate);
  v.querySelector('#hire').addEventListener('change', e => { const d = parseDate(e.target.value); if (d) { update(Object.assign({}, data, { hireDate: d })); renderSetting(); } });
  const hc = v.querySelector('#hireClr'); if (hc) hc.onclick = () => { update(Object.assign({}, data, { hireDate: null })); renderSetting(); };
  bindHannCard(v);
  // 「全て」：全部に入っていればチェック、一部だけなら「－」（v109）
  const dAll = v.querySelector('#dispAll'), dBoxes = [...v.querySelectorAll('[data-disp]')];
  const syncAll = () => { const n = dBoxes.filter(c => c.checked).length; dAll.checked = n === dBoxes.length; dAll.indeterminate = n > 0 && n < dBoxes.length; };
  syncAll();
  dBoxes.forEach(c => c.addEventListener('change', () => { syncAll(); updateSettings(st => Object.assign(st, { hide: Object.assign({}, st.hide, { [c.dataset.disp]: !c.checked }) })); }));
  dAll.addEventListener('change', () => {
    const on = dAll.checked; dBoxes.forEach(c => { c.checked = on; }); syncAll();
    updateSettings(st => Object.assign(st, { hide: on ? {} : Object.fromEntries(DISP_ITEMS.map(([k]) => [k, true])) }));
  });
  const br = v.querySelector('#betaReload');
  if (br) br.onclick = () => confirmDialog('本番のデータで入れ直しますか？', '試験版で入れたデータは消えて、本番のカレンダーと同じになります。本番のデータは変わりません。', '入れ直す', () => {
    const t = lsGet('deban_data');
    if (t === null) { toast('本番のデータがありません'); return; }
    lsSet(LS_DATA, t); data = loadData(); ledgerCache = null;
    renderSetting(); refreshAll(); toast('✅ 本番のデータで入れ直しました');
  });
  v.querySelector('#penAdd').onclick = () => pensionDialog(Pension.latestChangeMonth(ymNow()));
  v.querySelectorAll('[data-pe]').forEach(b => b.onclick = () => pensionDialog(Number(b.dataset.pe)));
  v.querySelectorAll('[data-pd]').forEach(b => b.onclick = () => {
    const e = data.settings.pensionHistory.find(x => x.from === Number(b.dataset.pd));
    confirmDialog('削除しますか？', pensionLabel(e), '削除', () => { updateSettings(s => Object.assign(s, { pensionHistory: s.pensionHistory.filter(x => x.from !== e.from) })); renderSetting(); });
  });
  v.querySelector('#exp').onclick = () => exportBackup('download');
  const es = v.querySelector('#expShare'); if (es) es.onclick = () => exportBackup('share');
  v.querySelector('#imp').onclick = pickRestoreFile;
  const rpShow = () => {
    const has = !!relayPass();
    v.querySelector('#rpState').innerHTML = has ? '<span style="color:#2F855A">✅ 入力済み</span>' : '<span style="color:#C53030">未入力</span>';
    v.querySelector('#rpSet').textContent = has ? '変更する' : '入力する';
    v.querySelector('#rpDel').style.display = has ? '' : 'none';
  };
  rpShow();
  v.querySelector('#rpSet').onclick = async () => { if (await askRelayPass('合言葉を入れてください（山と言ったら？）')) toast('✅ 合言葉を保存しました'); rpShow(); };
  v.querySelector('#rpDel').onclick = () => openDialog({
    title: '合言葉を消しますか？',
    body: '<div>このスマホに保存した合言葉を消します。納金電卓の合言葉も一緒に消えます。</div>',
    buttons: [{ label: 'やめる' }, { label: '消す', cls: 'danger', onClick: () => { setRelayPass(''); rpShow(); toast('合言葉を消しました'); } }]
  });
  v.querySelector('#wxBtn').onclick = () => Weather.refresh(true);
  renderSettingWeatherBtn();
}

// ===== バックアップの見張り（空のデータで保存しない・忘れたら知らせる） =====
const LS_BK = 'backup_meta';          // { date: 'YYYY-MM-DD', count: 件数 }
const LS_BK_SNOOZE = 'backup_snooze'; // 「あとで」を押した日
const LS_WELCOME = 'welcome_shown';
// 「変わったところ」の案内を見た印（本物と試験版で別々）。案内の中身を変えたら NEWS_ID も変える
const NEWS_ID = 'v75-hann', LS_NEWS = BETA ? 'news_seen_beta' : 'news_seen';
/** 更新した時に一度だけ「変わったところ」を出す。初めて使う人（データなし）には出さない */
function showNews() {
  if (lsGet(LS_NEWS) === NEWS_ID) return false;
  lsSet(LS_NEWS, NEWS_ID);
  if (!inputCount(data)) return false;
  const li = t => `<li style="margin:6px 0">${t}</li>`;
  openDialog({
    title: '📢 変わったところ',
    // v98：見た目の変更だけを出す（操作の細かい変更は載せない）。隔日と日勤・夜勤で分ける
    body: `<ul style="padding-left:1.2em;margin:0;font-size:14px">` +
      li('<b>休んだ日のマス</b>：' + (pattern() === DAILY_NIGHT ? '有給・欠勤・公出消' : '出変休・有給・欠勤・公出消') + 'の日は、マスが白になります。休んだ理由は下のラベルの色で分かります（有給＝緑、欠勤＝赤、公出消＝オレンジ）。') +
      (pattern() === DAILY_NIGHT ? '' :
        li('<b>出番変更</b>：言い方を「出変休」（移す前の出番日）と「出変出」（乗務する日）に変えました。出番を移して乗務した日は、班の横に「変」が付きます。')) +
      `</ul><div style="font-size:13px;color:#666;margin-top:6px">マスの色や線の意味は、集計欄の「❓ マスの見かた」でいつでも見られます。</div>`,
    buttons: [{ label: 'マスの見かた', onClick: () => { setTimeout(showLegend, 0); } }, { label: 'OK', cls: '' }]
  });
  return true;
}
/** 自分で入力した件数（日勤・夜勤で自動的に入る「出」「休」は数えない） */
function inputCount(d) {
  let n = 0;
  for (const v of Object.values(d.sales)) if (String(v).trim() !== '') n++;
  for (const [k, v] of Object.entries(d.dailyNight)) if (String(v).trim() !== '' && v !== Shift.dailyNightDefault(k)) n++;
  n += Object.keys(d.kousoku || {}).length + Object.keys(d.kousokuDN || {}).length;
  return n;
}
function backupMeta() { try { return JSON.parse(lsGet(LS_BK) || 'null'); } catch (e) { return null; } }
function daysSince(isoDate) { return toEpoch(todayIso()) - toEpoch(isoDate); }
/** いちばん最近の締め日（18日）。19日からはその月の18日、18日まではその前の月の18日 */
function latestClose(today) { const t = today || todayIso(); return dDay(t) >= 19 ? atDay(ymOf(t), 18) : atDay(ymOf(t) - 1, 18); }
/** 締め日の分をまだ保存していないか（最後のバックアップが締め日以前なら未保存） */
function backupDue(meta) { return !meta || meta.date <= latestClose(); }
function closeLabel(close) { return `${dMonth(close)}月18日締め`; }
function markBackedUp(count) { lsSet(LS_BK, JSON.stringify({ date: todayIso(), count })); }

/** 保存の前の確認。問題なければそのまま保存する */
/** mode: 'download'（ダウンロードフォルダに保存。標準）／'share'（共有画面からGoogleドライブなどへ） */
function exportBackup(mode) {
  mode = mode === 'share' ? 'share' : 'download';
  const count = inputCount(data);
  const meta = backupMeta();
  if (count === 0) {
    openDialog({
      title: 'データがありません',
      body: '<div>このブラウザには、まだ営収などの入力がありません。このまま保存すると<b>空のバックアップ</b>になります。</div>' +
        '<div style="margin-top:8px">以前のデータがある場合は、先に「バックアップから復元」をしてください。</div>',
      buttons: [{ label: 'やめる', cls: '' }, { label: '空のまま保存', cls: 'ghost danger', onClick: () => { doExport(count, mode); } }]
    });
    return;
  }
  if (meta && meta.count >= 10 && count < meta.count / 2) {
    openDialog({
      title: '件数が大きく減っています',
      body: `<div>前回のバックアップ（${jpDate(meta.date)}）：<b>${meta.count}件</b><br>今のデータ：<b>${count}件</b></div>` +
        '<div style="margin-top:8px">データが消えている可能性があります。前回のバックアップファイルを残したまま、別のファイルとして保存しますか？</div>',
      buttons: [{ label: 'やめる', cls: '' }, { label: '保存する', cls: 'ghost', onClick: () => { doExport(count, mode); } }]
    });
    return;
  }
  doExport(count, mode);
}
function doExport(count, mode) {
  const json = Backup.export(data);
  // 時刻も付けて、同じ日に何度保存しても名前がぶつからないようにする
  const now = new Date();
  const base = 'taxiSales_' + todayIso().replace(/-/g, '') + '_' + String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');
  const jsonFile = () => new File([json], base + '.json', { type: 'application/json' });
  if (mode !== 'share') { downloadFile(jsonFile(), count); return; }
  // 「PC版サイト」表示にしていると端末名が隠れるので、指で操作する画面かどうかでも判定する
  const mobile = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches);
  const can = f => { try { return !!(navigator.canShare && navigator.canShare({ files: [f] })); } catch (e) { return false; } };
  // iPhone は .json のまま共有できる。Android の Chrome/Brave は .json を共有できないので .txt にする（中身は同じ）
  // Android の Chrome は「共有できるか」の確認では .json も通すが、実際に送ると NotAllowedError で断る。
  // そのため Android では最初から .txt で渡す
  const android = /Android/.test(navigator.userAgent) || (mobile && !/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent));
  let file = new File([json], base + '.json', { type: 'application/json' });
  if (mobile && (android || !can(file))) file = new File([json], base + '.txt', { type: 'text/plain' });
  if (mobile && can(file)) {
    navigator.share({ files: [file], title: file.name })
      .then(() => { markBackedUp(count); toast('保存しました ✅'); renderSetting(); })
      .catch(e => { if (e && e.name !== 'AbortError') { toast('共有できなかったので、ダウンロードフォルダに保存します'); downloadFile(jsonFile(), count); } });
    return;
  }
  toast('このブラウザでは共有できないので、ダウンロードフォルダに保存します');
  downloadFile(jsonFile(), count);
}
function downloadFile(file, count) {
  try {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    markBackedUp(count);
    renderSetting();
    setTimeout(() => toast(`ダウンロードフォルダに保存しました ✅（${file.name}）`), 300);
  } catch (e) { toast('バックアップに失敗しました ❌'); }
}
function importBackup(file) {
  const rd = new FileReader();
  rd.onerror = () => toast('ファイルを読み込めませんでした ❌');
  rd.onload = () => {
    try {
      const r = Backup.import(data, String(rd.result));
      update(r.data);
      fillDailyNightDefaults();
      toast(`復元しました ✅ 戻した件数：${r.written}件（入力済みのため残した件数：${r.skipped}件）`);
      renderSetting();
    } catch (e) { toast('バックアップファイルの形式が正しくありません ❌'); }
  };
  rd.readAsText(file, 'utf-8');
}


// 復元用のファイル選択（起動時の案内からも使う）
const restoreInput = document.createElement('input');
restoreInput.type = 'file'; restoreInput.accept = '.json,.txt,application/json,text/plain'; restoreInput.hidden = true;
document.body.appendChild(restoreInput);
restoreInput.addEventListener('change', () => {
  const file = restoreInput.files && restoreInput.files[0]; if (!file) return;
  confirmDialog('バックアップから復元しますか？', '今のデータは消えません。空いている日だけ、バックアップの内容を戻します。', '復元する', () => importBackup(file));
});
function pickRestoreFile() { restoreInput.value = ''; restoreInput.click(); }

// ===== 営収リストの取り込み（写真 → Cloudflare中継 → Azure で読み取り）=====
const RELAY_URL = 'https://nokin-ocr.admin11pm.workers.dev/';
const RELAY_CONF = 'nokin_azure_v1';   // 合言葉は納金電卓と共通（同じサイトなので共有できる）
function relayPass() { try { return JSON.parse(lsGet(RELAY_CONF) || '{}').pass || ''; } catch (e) { return ''; } }
function setRelayPass(pass) {
  let c = {}; try { c = JSON.parse(lsGet(RELAY_CONF) || '{}') || {}; } catch (e) {}
  c.pass = pass; lsSet(RELAY_CONF, JSON.stringify(c));
}
async function relayPost(body, action, pass, sec) {
  const ctl = new AbortController(), waitSec = action ? 10 : (sec || 30), t0 = Date.now();
  const timer = setTimeout(() => ctl.abort(), waitSec * 1000);
  const note = (ok, err) => { if (!action) savePhotoConf({ last: Object.assign({ kb: Math.round(body.size / 1024), sec: err === 'timeout' ? waitSec : Math.round((Date.now() - t0) / 100) / 10, ok, err }, sendMeta) }); };
  try {
    const headers = { 'X-Pass': encodeURIComponent(pass) };
    if (action) headers['X-Action'] = action; else headers['Content-Type'] = 'image/jpeg';
    const res = await fetch(RELAY_URL, { method: 'POST', headers, body: body || undefined, signal: ctl.signal });
    let data; try { data = await res.json(); } catch (e) { data = { ok: 0, error: 'fail', message: `読み取りに失敗しました(コード${res.status})` }; }
    note(data.ok ? 1 : 0); return data;
  } catch (e) {
    // 時間切れ（待つ時間を過ぎた）と、つながらない（電波など）を分けて知らせる
    const timeout = ctl.signal.aborted; note(0, timeout ? 'timeout' : 'net');
    return { ok: 0, error: 'net', message: timeout ? `時間切れになりました（${waitSec}秒）` : '通信できませんでした（電波を確認してください）' };
  }
  finally { clearTimeout(timer); }
}
/* ---- カメラ設定（送る写真の大きさ・画質・待つ時間）----
   納金電卓と同じ保存場所・同じ画面。営収取込用は eishu（画面の細かい数字を読むので初期値は大きめ）、日報用は nokin */
const PHOTO_KEY = 'deban_photo_v1';
const PHOTO_DEF = { side: 3000, q: 92, sec: 30, retry: true };
const PHOTO_RANGE = { side: [1000, 3000], q: [50, 95], sec: [10, 90] };
function clampPhoto(c) {
  const o = Object.assign({}, PHOTO_DEF, c || {});
  for (const k in PHOTO_RANGE) {
    const [lo, hi] = PHOTO_RANGE[k]; let v = Math.round(Number(o[k]));
    if (!isFinite(v)) v = PHOTO_DEF[k];
    o[k] = Math.min(hi, Math.max(lo, v));
  }
  o.retry = o.retry !== false;
  return o;
}
function photoAll() { try { return JSON.parse(lsGet(PHOTO_KEY) || '{}') || {}; } catch (e) { return {}; } }
function photoConf() { return clampPhoto(photoAll().eishu); }
function savePhotoConf(patch) { const all = photoAll(); all.eishu = Object.assign({}, all.eishu || {}, patch); lsSet(PHOTO_KEY, JSON.stringify(all)); }
let sendMeta = null;   // いま送っている写真の長い辺・画質（「前回」に残して、設定にできるように）
function adoptPhoto(v) { savePhotoConf({ side: v.side, q: v.q }); toast(`カメラ設定を ${v.side}px・画質${v.q}% にしました`); }
/** 小さくした写真で送れた時に「次からこの設定にしますか？」と聞く */
function askAdopt(v, then) {
  openDialog({
    title: '小さくした写真で送れました',
    body: `<div><b>${v.side}px・画質${v.q}%</b> で送れました。次からこの設定にしますか？</div><div style="font-size:13px;color:#666">設定にすると、次から最初からこの大きさで送るので、失敗を待つ時間がなくなります。あとでカメラ設定で戻せます。</div>`,
    buttons: [{ label: 'しない', onClick: () => { setTimeout(then, 0); } }, { label: '次からこの設定にする', cls: '', onClick: () => { adoptPhoto(v); setTimeout(then, 0); } }],
    dismissable: false
  });
}
// 送り直す時の小さめの設定（長い辺7割・画質80%まで）
const smallerPhoto = c => ({ side: Math.max(1000, Math.round(c.side * 0.7 / 100) * 100), q: Math.min(c.q, 80) });
// 1枚のおよその大きさ（KB）。横:縦=3:4の写真を、画質ごとの1ピクセルあたりのビット数で見積もる
function estKB(side, q) {
  const pts = [[50, .6], [70, .9], [85, 1.4], [92, 2.0], [95, 2.6]];
  let bpp = pts[0][1];
  for (let i = 1; i < pts.length; i++) if (q >= pts[i - 1][0]) bpp = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * Math.min(1, (q - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]));
  return Math.round(side * side * 0.75 * bpp / 8 / 1024);
}
/** カメラ設定の画面（営収取込の画面の題名の横の「カメラ設定」から開く） */
function cameraSettingsDialog() {
  const c = photoConf();
  const $c = id => document.getElementById(id);
  const num = (id, label, v, lo, hi, step, unit) => `<label style="font-size:13px;color:#555">${label}</label>
    <div style="display:flex;align-items:center;gap:6px"><input class="inp" type="number" id="${id}" inputmode="numeric" min="${lo}" max="${hi}" step="${step}" value="${v}" style="width:6.5em;text-align:right"><span style="font-size:13px;color:#666">${unit}（${lo}〜${hi}）</span></div>`;
  openDialog({
    title: '<div class="sgrab"></div>カメラ設定（営収取込）',
    body: num('cmSide', '写真の長い辺', c.side, 1000, 3000, 100, 'ピクセル') + num('cmQ', '画質', c.q, 50, 95, 5, '%') + num('cmSec', '待つ時間', c.sec, 10, 90, 5, '秒') +
      `<label style="display:flex;align-items:center;gap:6px;font-size:14px;margin-top:4px"><input type="checkbox" id="cmRetry" style="width:20px;height:20px"${c.retry ? ' checked' : ''}>失敗したら小さくして送り直す</label>` +
      '<div id="cmEst" style="font-size:13px;background:#EEF3F8;border-radius:6px;padding:6px 8px;line-height:1.5"></div>' +
      '<div style="font-size:12px;color:#666;line-height:1.6">・通信エラーが出やすい時は、長い辺や画質を下げると送る量が減ります。<br>・指導用データは数字が細かいので、下げすぎると読み間違えやすくなります。<br>・設定はこのスマホだけに保存されます。</div>',
    buttons: [
      { label: '初期値', onClick: () => { fill(clampPhoto({})); return false; } },
      { label: '閉じる' },
      { label: '保存', cls: '', onClick: () => { const v = read(); savePhotoConf({ side: v.side, q: v.q, sec: v.sec, retry: v.retry }); toast('カメラ設定を保存しました'); } }
    ],
    onMount: ov => { ov.classList.add('bottom'); ['cmSide', 'cmQ', 'cmSec', 'cmRetry'].forEach(id => ov.querySelector('#' + id).addEventListener('input', est)); est(); }
  });
  function read() { return clampPhoto({ side: $c('cmSide').value, q: $c('cmQ').value, sec: $c('cmSec').value, retry: $c('cmRetry').checked }); }
  function fill(v) { $c('cmSide').value = v.side; $c('cmQ').value = v.q; $c('cmSec').value = v.sec; $c('cmRetry').checked = v.retry; est(); }
  function est() {
    const v = read(), last = photoAll().eishu && photoAll().eishu.last;
    let t = `目安：1枚 約${estKB(v.side, v.q).toLocaleString()}KB`;
    if (v.retry) { const sm = smallerPhoto(v); t += `（送り直しは ${sm.side}px・約${estKB(sm.side, sm.q).toLocaleString()}KB）`; }
    if (last) t += `<br>前回：${last.side ? `${last.side}px・${last.q}%・` : ''}${last.kb.toLocaleString()}KB・` + (last.ok ? `${last.sec}秒で読み取り` : last.err === 'timeout' ? `${last.sec}秒で時間切れ` : last.err === 'net' ? 'つながらず' : '読み取り失敗');
    // 前回うまく送れた値が今の設定と違う時は、1タップで設定にできるボタンを出す
    if (last && last.ok && last.side && (last.side !== v.side || last.q !== v.q)) t += `<button type="button" id="cmAdopt" class="btn line" style="display:block;margin-top:6px;font-size:14px;padding:5px 12px">前回送れた値（${last.side}px・${last.q}%）を設定にする</button>`;
    $c('cmEst').innerHTML = t;
    const ab = $c('cmAdopt'); if (ab) ab.onclick = () => { adoptPhoto(last); fill(photoConf()); };
  }
}
/** 合言葉を聞く（正しければ保存して返す。やめたら null） */
function askRelayPass(msg) {
  return new Promise(resolve => {
    let done = false; const finish = v => { if (!done) { done = true; resolve(v); } };
    openDialog({
      title: '合言葉', dismissable: false,
      body: `<div>${esc(msg || '山と言ったら？（納金電卓と同じ合言葉）')}</div>` +
        '<input type="text" id="rpPass" class="inp" autocomplete="off" autocapitalize="off" spellcheck="false" style="-webkit-text-security:disc;text-security:disc">' +
        '<label style="display:flex;align-items:center;gap:6px;font-size:14px"><input type="checkbox" id="rpShow" style="width:20px;height:20px">合言葉を表示する</label>' +
        '<div id="rpErr" style="color:#C53030;font-size:13px"></div>',
      buttons: [
        { label: 'やめる', onClick: () => { finish(null); } },
        { label: 'OK', cls: '', onClick: close => {
          const el = document.querySelector('#rpPass'), pass = el.value.trim(); if (!pass) return false;
          const err = document.querySelector('#rpErr'); err.textContent = '確認中…';
          relayPost(null, 'check', pass).then(r => {
            if (r.ok) { setRelayPass(pass); close(); finish(pass); }
            else err.textContent = r.error === 'pass' ? '合言葉が違います' : r.message;
          });
          return false;
        } }
      ],
      onMount: ov => {
        const el = ov.querySelector('#rpPass');
        ov.querySelector('#rpShow').onchange = e => { const v = e.target.checked ? 'none' : 'disc'; el.style.webkitTextSecurity = v; el.style.textSecurity = v; };
        setTimeout(() => el.focus(), 50);
      }
    });
  });
}
let revenueYm = null;   // 取り込む締め期間（給料の月）
/** 集計欄の「営収取込」：その期間の営収リストを撮影するか、写真から選ぶ */
async function startRevenueImport(ym) {
  revenueYm = ym;
  // 合言葉は撮影の前に聞く（撮影の後に聞くと、iPhoneでは見えないまま止まることがある）
  if (!relayPass() && !(await askRelayPass())) return;
  const s = Shift.periodStart(ym), e = Shift.periodEnd(ym);
  const IC = {
    cam: '<svg viewBox="0 0 24 24"><path d="M3 8h3l2-3h8l2 3h3v11H3z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    pic: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M4 18l5-5 4 4 3-3 4 4"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>'
  };
  const item = (k, color, label, note) => `<button class="sitem" data-k="${k}"><span class="sic" style="background:${color}">${IC[k === 'set' ? 'gear' : k]}</span><span><b>${label}</b><small>${note}</small></span><span class="sar">›</span></button>`;
  // 画面の下から出るメニュー。撮影・写真から選ぶ・カメラ設定を同じ並びで選ぶ
  openDialog({
    title: `<div class="sgrab"></div><div class="shead"><span>${ymJp(ym)}分の営収取込</span><button class="sx" aria-label="閉じる">✕</button></div>`,
    body: `<span class="spill">${dMonth(s)}/${dDay(s)}〜${dMonth(e)}/${dDay(e)}</span>` +
      '<div style="font-size:14px;line-height:1.6">会社の端末の「指導用データ」を撮影すると、この期間の営収と拘束時間をカレンダーに入れます。</div>' +
      '<div class="slist">' + item('cam', '#1E6FB8', '撮影する', '会社の端末の画面を撮る') + item('pic', '#3F8A60', '写真から選ぶ', '撮っておいた写真を使う') +
      item('set', '#7A8594', 'カメラ設定', '写真の大きさ・画質・待つ時間') + '</div>' +
      `<div style="font-size:12px;color:#777">取り込む前に確認画面が出ます。期間外の日付は取り込みません。${relayPass() ? '合言葉は入力済みです。' : '合言葉は最初の1回だけ聞かれます（納金電卓と同じ）。'}</div>`,
    buttons: [],
    onMount: (ov, close) => {
      ov.classList.add('bottom');
      ov.querySelector('.df').remove();
      ov.querySelector('.sx').addEventListener('click', close);
      ov.querySelectorAll('.sitem').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.k;
        if (k === 'set') { cameraSettingsDialog(); return; }   // 設定を閉じたら、このメニューに戻る
        close(); pickRevenuePhoto(k === 'cam');
      }));
    }
  });
}
function pickRevenuePhoto(camera) {
  // iPhoneのSafariは画面に置いていない部品だと「選んだ」合図が来ないことがあるので、隠して置いてから使う
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.hidden = true;
  if (camera) inp.setAttribute('capture', 'environment');
  inp.onchange = () => { const f = inp.files && inp.files[0]; inp.remove(); if (f) readRevenuePhoto(f); };
  document.body.appendChild(inp);
  inp.click();
}
/** 写真を長い辺 side px まで、半分ずつ段階的に縮めて、画質 q% のJPEGにする */
function shrinkPhoto(file, side, q) {
  return new Promise((ok, ng) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight, sc = Math.min(1, side / Math.max(w, h));
      const tw = Math.round(w * sc), th = Math.round(h * sc);
      let src = img, sw = w, sh = h;
      while (sw / 2 >= tw && sh / 2 >= th) {
        const t = document.createElement('canvas'); t.width = Math.round(sw / 2); t.height = Math.round(sh / 2);
        const c = t.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(src, 0, 0, t.width, t.height);
        src = t; sw = t.width; sh = t.height;
      }
      const cv = document.createElement('canvas'); cv.width = tw; cv.height = th;
      const cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(src, 0, 0, tw, th);
      URL.revokeObjectURL(url);
      cv.toBlob(b => b ? ok(b) : ng(new Error('blob')), 'image/jpeg', q / 100);
    };
    img.onerror = () => { URL.revokeObjectURL(url); ng(new Error('img')); };
    img.src = url;
  });
}
async function readRevenuePhoto(file) {
  let pass = relayPass() || await askRelayPass();
  if (!pass) return;
  const closeBusy = openDialog({ title: '読み取り中…', body: '<div>少しお待ちください（10秒ほど）</div>', buttons: [], dismissable: false });
  let r;
  const pc = photoConf();
  let adopt = null;   // 小さくした写真で送れた時の値（設定にするか聞く）
  try {
    sendMeta = { side: pc.side, q: pc.q };
    r = await relayPost(await shrinkPhoto(file, pc.side, pc.q), null, pass, pc.sec);
    // 通信エラー・時間切れの時は、小さくした写真で1回だけ送り直す
    if (!r.ok && r.error === 'net' && pc.retry) {
      const sm = smallerPhoto(pc);
      if (sm.side < pc.side || sm.q < pc.q) {
        const ovs = document.querySelectorAll('.ov'), dh = ovs.length && ovs[ovs.length - 1].querySelector('.db'); if (dh) dh.innerHTML = '<div>写真を小さくして送り直しています…</div>';
        sendMeta = sm;
        r = await relayPost(await shrinkPhoto(file, sm.side, sm.q), null, pass, pc.sec);
        if (r.ok) adopt = sm;
      }
    }
  }
  catch (e) { r = { ok: 0, error: 'bad', message: '写真を読み込めませんでした' }; }
  closeBusy();
  if (!r.ok && r.error === 'pass') {
    setRelayPass('');
    pass = await askRelayPass('合言葉が違います。入れ直してください'); if (!pass) return;
    return readRevenuePhoto(file);
  }
  if (!r.ok) { toast('⚠️ ' + (r.message || '読み取りに失敗しました')); return; }
  revenueLines = RevenueList.lines(r.blocks || []);
  // 小さくした写真で送れた時は、先に「次からこの設定にしますか？」と聞いてから確認画面へ
  if (adopt) askAdopt(adopt, showRevenueRows); else showRevenueRows();
}
let revenueLines = null;   // 最後に読み取った行（期間を変えて取り込み直す時に使う）
function showRevenueRows() {
  const range = revenueYm ? { start: Shift.periodStart(revenueYm), end: Shift.periodEnd(revenueYm) } : null;
  const rows = RevenueList.parse(revenueLines, todayIso(), range)
    .map(x => Object.assign(x, { out: !!range && (x.date < range.start || x.date > range.end) }));
  if (!rows.length) { toast('⚠️ 日付と売上を見つけられませんでした。一覧全体が写るように撮り直してください。'); return; }
  confirmRevenueImport(rows);
}
/** 確認画面：読み取った日付・売上を一覧にし、チェックした行だけ取り込む。金額はその場で直せる */
function confirmRevenueImport(rows) {
  const p = pattern(), store = storeFor(p), dn = p === DAILY_NIGHT, led = ledger();
  const items = rows.map(x => {
    const cur = store[x.date] || '';
    const curRev = Values.isRevenue(cur);
    let st, on = true;
    // 出番の日か：隔日は自分の班の出番日、日勤・夜勤は平日。そうでなくても「出」「出変出」や営収が入っていれば出番（出番変更・公出）
    const n = Values.norm(cur);
    const workDay = (dn ? (dow(x.date) !== 0 && dow(x.date) !== 6 && !Holidays.isHoliday(x.date)) : isOwnShift(x.date))
      || n === '出' || n === '出変出' || curRev;
    const offDay = !workDay;
    if (x.out) { st = '期間外'; on = false; }
    else if (x.amount === null) { st = '読めず'; on = false; }
    else if (curRev && Values.revenue(cur) === x.amount) {
      // 営収は同じでも、拘束時間がまだ入っていない・違う時は取り込む
      const ck = Kousoku.parse(kStore()[x.date]);
      if (x.kousoku != null && ck !== x.kousoku) st = '拘束追加'; else { st = '同じ'; on = false; }
    }
    else if (curRev) st = '上書き';
    // 休んだはずの日（有給・欠勤・公出消・出変休）に営収がある時は、入れ間違いか読み間違いなので、チェックを外して確かめてもらう（出変休は v95 から）
    else if (Values.isPaid(cur) || Values.isAbsent(cur) || Values.norm(cur) === '公出消' || Values.isOff(cur)) { st = '注意'; on = false; }
    else st = '新規';
    // 期間外だけは取り込めない。出番日以外（出番変更・公出など）は、リストに載っていれば乗務した日なので取り込める
    return Object.assign({}, x, { cur, st, on, offDay, lock: x.out });
  });
  // 期間の中で、カレンダーには営収があるのにリストに載っていない日（入れ間違いに気づけるように）
  const listed = new Set(rows.map(x => x.date));
  const notListed = revenueYm ? Object.keys(store).filter(d => d >= Shift.periodStart(revenueYm) && d <= Shift.periodEnd(revenueYm) && Values.isRevenue(store[d]) && !listed.has(d)).sort() : [];
  const stCol = { 新規: '#2F855A', 上書き: '#C2670A', 拘束追加: '#2B6CB0', 同じ: '#888', 注意: '#C53030', 読めず: '#C53030', 期間外: '#888' };
  // 全部が期間外なら、リストの日付から何月分かを推定して、その期間で取り込み直せるようにする
  let guessYm = null;
  if (revenueYm && items.length && items.every(x => x.out)) {
    const cnt = {};
    for (const x of items) { const ym = Shift.periodMonthOf(x.date); cnt[ym] = (cnt[ym] || 0) + 1; }
    guessYm = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    if (guessYm === revenueYm) guessYm = null;
  }
  const body = (guessYm ? `<div style="background:#FFF4E5;border:1px solid #F0A03C;border-radius:8px;padding:8px;font-size:14px">⚠️ 読み取った日付は、すべて${ymJp(revenueYm)}分の期間外です。<b>${ymJp(guessYm)}分</b>のリストではありませんか？<div style="margin-top:6px"><button class="btn" id="rvRetry" style="background:#7B1FA2">${ymJp(guessYm)}分として取り込む</button></div></div>` : '') +
    `<div style="font-size:13px;color:#555">チェックした行を取り込みます。金額や拘束時間が違う時は直してから取り込んでください。</div>
    <div class="sthead" style="overflow-x:auto"><table class="rt rvt"><tr><th></th><th>日付</th><th>売上</th><th style="font-size:12px">拘束時間</th><th style="font-size:12px">今の値</th></tr>
    ${items.map((x, i) => `<tr${x.lock ? ' style="opacity:.5"' : ''}><td><input type="checkbox" data-i="${i}" ${x.on ? 'checked' : ''}${x.lock ? ' disabled' : ''}></td>
      <td style="white-space:nowrap;text-align:center">${dMonth(x.date)}/${dDay(x.date)}<br>(${WEEK[dow(x.date)]})${x.offDay && !x.out ? '<br><span style="font-size:11px;color:#C2670A">出番日以外</span>' : ''}</td>
      <td><input class="inp rvamt" data-i="${i}" inputmode="numeric" value="${x.amount === null ? '' : x.amount}" style="width:4.6em;text-align:right;padding:4px 3px"${x.lock ? ' disabled' : ''}></td>
      <td><input class="inp rvkou" data-i="${i}" value="${x.kousoku == null ? '' : Kousoku.fmt(x.kousoku)}" placeholder="--:--" style="width:3.4em;text-align:right;padding:4px 3px"${x.lock ? ' disabled' : ''}><div class="rvknow" data-i="${i}" data-cur="${esc(kStore()[x.date] || '')}"></div></td>
      <td style="white-space:nowrap">${esc(x.cur ? (!dn && Values.isOff(x.cur) ? '出変休' : shortValue(led.displayValue(x.date) || x.cur)) : '－')}<br><b style="font-size:12px;color:${stCol[x.st]}">${x.st}</b></td></tr>`).join('')}
    </table></div><div id="rvSum" style="font-weight:700"></div>` +
    (notListed.length ? `<div style="background:#FFF4E5;border:1px solid #F0A03C;border-radius:8px;padding:6px 8px;font-size:13px">⚠️ <b>リストにない日に営収が入っています</b><br>${notListed.map(d => `${dMonth(d)}/${dDay(d)}(${WEEK[dow(d)]}) ${yen(Values.revenue(store[d]))}円`).join('<br>')}<br><span style="color:#666">入れ間違いでないか、カレンダーで確認してください（ここでは消しません）。リストの写真に写っていない行がないかも確認してください。</span></div>` : '') +
    (items.some(x => x.st === '注意') ? `<div style="font-size:12px;color:#666">※「注意」は、休みを入れてある日（${dn ? '休・' : '出変休・'}有給・欠勤）です。本当に乗務した日なら、チェックを付けて取り込んでください。</div>` : '') +
    (items.some(x => x.offDay && !x.out) ? '<div style="font-size:12px;color:#666">※「出番日以外」は、出番日ではない日です。出番変更や公出で乗務した日なら、そのまま取り込んでください。</div>' : '') +
    (items.some(x => x.out) ? '<div style="font-size:12px;color:#666">※「期間外」の日付は、この期間の取り込みには入りません。</div>' : '');
  const sum = ov => {
    // 拘束時間がもう入っていて、取り込む値と違う時だけ、欄の下に今の値を出す（気づかずに上書きしないように）
    ov.querySelectorAll('.rvknow').forEach(el => {
      const cur = el.dataset.cur, inp = ov.querySelector(`.rvkou[data-i="${el.dataset.i}"]`);
      const nv = Kousoku.parse(inp.value), cv = Kousoku.parse(cur);
      el.textContent = cv !== null && nv !== cv ? `今 ${Kousoku.fmt(cv)}` : '';
    });
    let n = 0, t = 0;
    ov.querySelectorAll('input[type=checkbox]').forEach(c => {
      if (!c.checked) return; const v = parseInt(String(ov.querySelector(`.rvamt[data-i="${c.dataset.i}"]`).value).replace(/\D/g, ''), 10);
      if (v > 0) { n++; t += v; }
    });
    ov.querySelector('#rvSum').textContent = `取り込む：${n}件　合計 ${yen(t)}円`;
  };
  openDialog({
    title: `${revenueYm ? ymJp(revenueYm) + '分 ' : ''}営収の取り込み（${items.length}件）`, body,
    onMount: (ov, close) => {
      ov.querySelectorAll('.rvkou').forEach(timeMask);
      sum(ov); ov.addEventListener('input', () => sum(ov)); ov.addEventListener('change', () => sum(ov));
      const rt = ov.querySelector('#rvRetry');
      if (rt) rt.onclick = () => { close(); revenueYm = guessYm; showRevenueRows(); };
    },
    buttons: [
      { label: 'やめる' },
      { label: '取り込む', cls: '', onClick: () => {
        const ov = document.querySelector('.rvt').closest('.ov');
        const ns = Object.assign({}, storeFor(p)), nk = Object.assign({}, kStore()); let n = 0, bad = 0, nkou = 0;
        const bare = [];   // 隔日：空欄だった出番でない日に営収を入れた日（出変休の入れ忘れを聞く）
        ov.querySelectorAll('input[type=checkbox]').forEach(c => {
          if (!c.checked) return;
          const x = items[+c.dataset.i]; if (x.lock) return;
          const v = Values.normalizeInput(String(ov.querySelector(`.rvamt[data-i="${c.dataset.i}"]`).value).replace(/[^\d]/g, ''));
          if (v === null || !Values.isRevenue(v)) { bad++; return; }
          if (!dn && !isOwnShift(x.date) && String(x.cur).trim() === '') bare.push(x.date);
          ns[x.date] = v; n++;
          const km = Kousoku.parse(ov.querySelector(`.rvkou[data-i="${c.dataset.i}"]`).value);
          if (km !== null && nk[x.date] !== Kousoku.fmt(km)) { nk[x.date] = Kousoku.fmt(km); nkou++; }
        });
        if (bad && !n) { toast('⚠️ 金額が正しくない行があります。直してから取り込んでください'); return false; }
        if (!n) { toast('取り込むデータがなかったので、何も変えていません'); return; }   // 閉じてカレンダーに戻る
        update(Object.assign({}, data, dn ? { dailyNight: ns } : { sales: ns }, { [kKey()]: nk }));
        toast(`✅ ${n}件の営収` + (nkou ? `と${nkou}件の拘束時間` : '') + 'を取り込みました' + (bad ? `（${bad}件は金額が正しくないため取り込んでいません）` : ''));
        if (bare.length) setTimeout(() => askMovedAfterImport(bare), 0);
      } }
    ]
  });
}

/**
 * 営収取込のあと：出番でない日に営収を入れたのに、となりの出番日に出変休がない日を知らせる。
 * 出番を移したのなら、となりの空欄の出番日をボタンで出変休にできる
 */
function askMovedAfterImport(dates) {
  const get = x => data.sales[x] == null ? '' : String(data.sales[x]), md = x => `${dMonth(x)}/${dDay(x)}`;
  const near = x => [addDays(x, -1), addDays(x, 1)].filter(isOwnShift);
  const list = dates.filter(x => !near(x).some(y => Values.isOff(get(y))));
  if (!list.length) return;
  const rows = list.map(x => {
    const cand = near(x).filter(y => get(y).trim() === '');
    return `<div style="margin-top:8px"><b>${md(x)}（${WEEK[dow(x)]}）</b>は出番でない日です。` +
      (cand.length ? `<div class="hrow" style="flex-wrap:wrap;margin-top:4px">${cand.map(y => `<button class="btn" data-off="${y}">${md(y)}を出変休にする</button>`).join('')}</div>`
        : '<div style="font-size:13px;color:#666">となりに空欄の出番日がありません。必要ならカレンダーで直してください。</div>') + '</div>';
  }).join('');
  openDialog({
    title: '出変休の入れ忘れはありませんか？',
    body: `<div style="font-size:14px">出番でない日に営収を取り込みました。出番を移した日なら、移す前の出番日に「出変休」を入れてください。${rows}</div>`,
    buttons: [{ label: '閉じる', cls: '' }],
    onMount: ov => ov.querySelectorAll('[data-off]').forEach(b => b.onclick = () => {
      const y = b.dataset.off, r = submit(y, '休'); refreshAll();
      toast(r.ok ? `${md(y)}を出変休にしました` + (r.msg ? '\n' + r.msg : '') : r.msg);
      if (r.ok) b.closest('.hrow').innerHTML = `<span style="color:#2F855A">✅ ${md(y)}を出変休にしました</span>`;
    })
  });
}

/** 起動時の案内：初めてなら復元の案内、データがあってバックアップが古ければ保存の案内 */
function backupCheck() {
  if (document.querySelector('.ov') || currentView() !== 'cal') return;
  const count = inputCount(data);
  if (count === 0) {
    if (lsGet(LS_WELCOME)) return;
    lsSet(LS_WELCOME, '1');
    openDialog({
      title: 'はじめに',
      body: '<div>以前に使っていたスマホやブラウザのデータがある場合は、先に<b>バックアップから復元</b>してください。</div>' +
        '<div style="margin-top:8px;font-size:13px;color:#666">あとからでも ⚙設定 →「バックアップから復元」でできます。</div>',
      buttons: [{ label: '新しく始める' }, { label: '復元する', cls: '', onClick: () => { pickRestoreFile(); } }]
    });
    return;
  }
  const meta = backupMeta();
  if (!backupDue(meta)) return;
  if (lsGet(LS_BK_SNOOZE) === todayIso()) return;
  const close = latestClose();
  const msg = `<b>${closeLabel(close)}</b>の分（${dMonth(atDay(ymOf(close) - 1, 19))}/19〜${dMonth(close)}/18）のバックアップがまだです。` +
    (meta ? `<div style="font-size:13px;color:#666;margin-top:4px">前回のバックアップ：${jpDate(meta.date)}（${meta.count}件）</div>` : '<div style="font-size:13px;color:#666;margin-top:4px">まだ一度もバックアップしていません。</div>');
  openDialog({
    title: 'バックアップのお願い',
    body: `<div>${msg}</div><div style="margin-top:8px">「今すぐ保存」を押すと、スマホの「ダウンロード」フォルダに保存されます。</div>`,
    buttons: [{ label: 'あとで', onClick: () => { lsSet(LS_BK_SNOOZE, todayIso()); } }, { label: '今すぐ保存', cls: '', onClick: () => { exportBackup(); } }]
  });
}

// ===== 端末の文字サイズ設定の打ち消し（カレンダー部分だけ。Android版の FixedFontScale と同じ考え方） =====
// 実際に表示された文字の幅と、文字サイズ設定の影響を受けない canvas で測った幅を比べて倍率を求める
function fixFontScale() {
  try {
    const fam = getComputedStyle(document.body).fontFamily;
    const txt = '0123456789日月火水木金土年';
    const sp = document.createElement('span');
    sp.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:400 40px ${fam};`;
    sp.textContent = txt; document.body.appendChild(sp);
    const dom = sp.getBoundingClientRect().width; sp.remove();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `400 40px ${fam}`;
    const ref = ctx.measureText(txt).width;
    if (!(dom > 0 && ref > 0)) return;
    const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;   // パソコン用の拡大は打ち消さない
    const ratio = dom / ref / zoom;
    const k = ratio > 1.04 ? 1 / ratio : 1;   // 大きくなっているときだけ縮める
    document.documentElement.style.setProperty('--k', k.toFixed(3));
  } catch (e) { /* 測れなければそのまま */ }
}
fixFontScale();
window.addEventListener('resize', fixFontScale);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fixFontScale(); });

// ===== 起動 =====
(function start() {
  Weather.loadCached();
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (/[?&]r=\d+/.test(location.search)) history.replaceState(null, '', location.pathname);   // 読み込み直し用の印を消す
  // 開いた時は、前に「▼」でほかの班を見ていても、今日の自分の班（日勤・夜勤）の表示に戻す（v83）。自分の班をまだ決めていない時はそのまま
  if (data.settings.hannHistory) {
    const own = ownHann(todayIso());
    if (own !== pattern()) update(Object.assign({}, data, { settings: Object.assign({}, data.settings, { pattern: own }, own === DAILY_NIGHT ? {} : { hann: own }) }), { noRender: true });
  }
  fillDailyNightDefaults();
  renderHeader();
  buildRange(curYm);
  setTitle(curYm);
  requestAnimationFrame(() => { scrollToMonth(curYm); setTitle(curYm); });
  Weather.refresh(false);
  // 自分の班を聞く（まだ決めていない時）→ 変わったところ（一度だけ）→ バックアップの案内
  askOwnHann(() => { if (!showNews()) setTimeout(() => { if (!document.querySelector('.ov')) backupCheck(); }, 800); });
  // 日付が変わったら「今日」の印を付け直す
  let lastDay = todayIso();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (todayIso() !== lastDay) { lastDay = todayIso(); ledgerCache = null; if (!calHidden()) refreshMonths(); }
    Weather.refresh(false);
  });
  if (!BETA && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (BETA) {
    const b = document.createElement('div');
    b.textContent = '🧪 試験版（ここでの入力は本物のカレンダーに反映されません）';
    b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:50;background:#7B1FA2;color:#fff;font-size:12px;text-align:center;padding:3px 4px calc(3px + env(safe-area-inset-bottom));pointer-events:none';
    document.body.appendChild(b);
  }
})();
