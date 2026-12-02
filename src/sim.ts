import { $, esc } from './dom';
import { icon } from './art';
import { SIM_BANKS, type SimBank, type SimQuestion } from './sim-data';

/* =============================================================
   SIMULASI UJIAN v4 — layout presisi, kartu opsi modern,
   transisi dua fase, sidebar collapsible, ring skor animasi.
   ============================================================= */
const dlg = $<HTMLDialogElement>('#sim-dialog');
const box = $('#sim-body');
const L = 'ABCDEFGHIJ';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const fmtT = (ms: number) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const plain = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const OUT = 'cubic-bezier(.22,1,.36,1)';
const SPRING = 'cubic-bezier(.3,1.35,.45,1)';
const isMobile = () => matchMedia('(max-width:820px)').matches;

function anim(el: Element | null | undefined, frames: Keyframe[], duration = 320, delay = 0, easing = OUT): Promise<unknown> {
  if (reduced.matches || !el?.animate) return Promise.resolve();
  const a = el.animate(frames, { duration, delay, easing, fill: 'backwards' });
  return a.finished.catch(() => {});
}

interface SimSession {
  pack: string; label: string;
  order: SimQuestion[];
  bankOf: Map<SimQuestion, SimBank>;
  answers: Record<string, string[]>;
  i: number; start: number; done: boolean; ragu: Record<string, boolean>;
}
let S: SimSession | null = null;
let timerId: number | undefined;
let sheetOn = false;
let closing = false;
let moving = false;

const shuffle = <T>(a: T[]): T[] => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

function draw(bank: SimBank, n: number, pool?: SimQuestion[]): SimQuestion[] {
  const src = pool || bank.questions;
  const groups = shuffle([...new Set(src.map(q => q.group))]).map(g => shuffle(src.filter(q => q.group === g)));
  const out: SimQuestion[] = []; let turn = 0;
  while (out.length < n && groups.some(g => g.length)) {
    const g = groups[turn % groups.length]; turn++;
    const q = g.shift(); if (q) out.push(q);
  }
  return out;
}

function buildOrder(pack: string): { order: SimQuestion[]; bankOf: Map<SimQuestion, SimBank>; label: string } {
  const bank = SIM_BANKS.find(b => b.id === pack)!;
  const bankOf = new Map<SimQuestion, SimBank>();
  let order: SimQuestion[] = [];
  if (pack === 'bing') {
    const stories = shuffle(bank.questions.filter(q => q.story));
    const rest = draw(bank, 40 - stories.length, bank.questions.filter(q => !q.story));
    const slots = shuffle([...Array(40).keys()]);
    const place: SimQuestion[] = Array(40);
    stories.forEach((q, j) => place[slots[j]] = q);
    rest.forEach((q, j) => place[slots[stories.length + j]] = q);
    order = place;
  } else order = draw(bank, 40);
  order.forEach(q => bankOf.set(q, bank));
  return { order, bankOf, label: bank.id === 'bing' ? 'Bahasa Inggris' : bank.id === 'pkk' ? 'PKK' : 'Sejarah' };
}

function creditOf(q: SimQuestion, ans: string[]): number {
  if (q.type !== 'multi') return ans.length === 1 && ans[0] === q.correct ? 1 : 0;
  const corr = q.correct.split(',');
  const b = ans.filter(x => corr.includes(x)).length;
  const w = ans.filter(x => !corr.includes(x)).length;
  return Math.max(0, (b - w) / corr.length);
}

function score() {
  let sum = 0, c = 0, p = 0, w = 0, k = 0;
  for (const q of S!.order) {
    const ans = S!.answers[q.id] || [];
    if (!ans.length) { k++; continue; }
    const v = creditOf(q, ans); sum += v;
    if (v >= 1) c++; else if (v > 0) p++; else w++;
  }
  return { c, p, w, k, total: S!.order.length, value: Math.round(sum / S!.order.length * 100) };
}

function metaOf() {
  const answered = S!.order.filter(x => (S!.answers[x.id] || []).length).length;
  const nRagu = S!.order.filter(x => S!.ragu[x.id]).length;
  return { answered, nRagu };
}
/* pembaruan presisi tanpa membangun ulang DOM: tanpa animasi ulang */
function updateMeta() {
  const shell = box.querySelector('.sim-shell.exam');
  if (!shell || !S) return;
  const { answered, nRagu } = metaOf();
  const bar = shell.querySelector<HTMLElement>('.xm-bar');
  if (bar) bar.style.width = Math.round(answered / S.order.length * 100) + '%';
  const tally = shell.querySelector('.xm-tally');
  if (tally) tally.innerHTML = `<span><b>${answered}</b>/${S.order.length} terjawab</span>${nRagu ? `<span class="t-ragu"><i></i>${nRagu} ragu</span>` : '<span></span>'}`;
  const cell = shell.querySelectorAll('.es-cell')[S.i];
  if (cell) {
    cell.classList.toggle('ans', (S.answers[S.order[S.i].id] || []).length > 0);
    cell.classList.toggle('ragu', !!S.ragu[S.order[S.i].id]);
  }
  const sb = shell.querySelectorAll('.xs-stats b');
  if (sb.length === 3) { sb[0].textContent = String(answered); sb[1].textContent = String(nRagu); sb[2].textContent = String(S.order.length - answered); }
}

/* ---------- tampilan ---------- */
function pickHTML(): string {
  const packs = [
    { id: 'bing', code: 'ENG–XI', name: 'Bahasa Inggris', n: 40, bab: 10, desc: 'Tata bahasa, teks, kosakata + 12 soal cerita (reading).' },
    { id: 'pkk', code: 'PKK–XI', name: 'PKK — Kewirausahaan', n: 40, bab: 6, desc: 'Kewirausahaan, kerja prestatif, SWOT, dan HaKI.' },
    { id: 'sej', code: 'SEJ–XI', name: 'Sejarah', n: 40, bab: 2, desc: 'Perjuangan bersenjata & diplomasi sesuai modul.' },
  ];
  return `<div class="sim-shell">
    <span class="sim-eyebrow"><span class="tiny-square"></span>SIMULASI UJIAN · KELAS XI</span>
    <h2 id="sim-title">Latihan seperti ujian sesungguhnya</h2>
    <p class="sim-lead">Soal diacak dari seluruh bab lalu disebar merata — komposisi baru di setiap sesi. Ada pilihan ganda biasa dan pilihan ganda kompleks (dinilai sebagian).</p>
    <div class="sim-picks">
      ${packs.map(p => `<button class="sim-pick" data-pack="${p.id}"><span class="sp-code">${p.code}</span><b>${p.name}</b><small>${p.desc}</small><span class="sp-n">${p.n}<i> soal</i><em>${p.bab} bab</em></span><span class="sp-go">${icon('arrow')}</span></button>`).join('')}
    </div>
    <p class="sim-foot">${icon('info')} Jawaban dinilai otomatis lengkap dengan pembahasan di akhir sesi.</p>
  </div>`;
}

function quizHTML(): string {
  const q = S!.order[S!.i];
  const bank = S!.bankOf.get(q)!;
  const ans = S!.answers[q.id] || [];
  const ragu = !!S!.ragu[q.id];
  const answered = S!.order.filter(x => (S!.answers[x.id] || []).length).length;
  const nRagu = S!.order.filter(x => S!.ragu[x.id]).length;
  const multi = q.type === 'multi';
  const chap = bank.chapters.find(c => c.id === q.group);
  const cells = S!.order.map((x, j) => {
    const st = [(S!.answers[x.id] || []).length ? 'ans' : '', S!.ragu[x.id] ? 'ragu' : '', j === S!.i ? 'cur' : ''].join(' ');
    return `<button class="es-cell ${st}" data-goto="${j}" aria-label="Soal ${j + 1}">${j + 1}</button>`;
  }).join('');
  const last = S!.i === S!.order.length - 1;
  return `<div class="sim-shell exam ${sheetOn ? 'sheet-open' : ''}">
    <header class="xm-head">
      <button class="xm-back" data-back aria-label="Kembali">${icon('arrow', 'flip')}</button>
      <span class="xm-mark">${S!.label[0]}</span><div class="xm-title"><span class="xm-subject">${S!.label}</span><span class="xm-meta">Soal ${S!.i + 1} dari ${S!.order.length}${chap ? ` · ${esc(chap.title)}` : ''}</span></div>
      <div class="xm-clock">${icon('clock')}<b id="sim-clock">${fmtT(Date.now() - S!.start)}</b></div>
    </header>
    <div class="xm-track"><div class="xm-bar" style="width:${Math.round(answered / S!.order.length * 100)}%"></div></div>
    <div class="xm-tally"><span><b>${answered}</b>/${S!.order.length} terjawab</span>${nRagu ? `<span class="t-ragu"><i></i>${nRagu} ragu</span>` : '<span></span>'}</div>
    <div class="xm-body">
      <aside class="xm-side">
        <div class="xs-head"><span class="xs-cap">Daftar nomor</span><button class="xs-shut" data-closesheet aria-label="Tutup panel">${icon('close')}</button></div>
        <div class="xs-grid">${cells}</div>
        <div class="xs-stats">
          <span class="is-ans"><i></i>Dijawab<b>${answered}</b></span>
          <span class="is-ragu"><i></i>Ragu<b>${nRagu}</b></span>
          <span class="is-none"><i></i>Kosong<b>${S!.order.length - answered}</b></span>
        </div>
        <div class="xs-actions">
          <button class="xm-btn primary" data-finish>${icon('check')} Selesai &amp; lihat skor</button>
          <button class="xm-btn ghost" data-back>${icon('close')} Ganti paket</button>
        </div>
      </aside>
      <section class="xm-main">
        <div class="xq-head">
          <span class="xq-no">${S!.i + 1}</span>
          <span class="xq-kind">${multi ? 'PGK · pilih semua yang benar' : 'Pilihan ganda'}</span>
          <div class="xq-acts">
            <button class="xq-act ${sheetOn ? 'on' : ''}" data-sheet title="Daftar nomor">${icon('grid')}<span>Nomor</span></button>
            <button class="xq-act ragu ${ragu ? 'on' : ''}" data-ragu title="Tandai ragu-ragu">${icon('flag')}<span>${ragu ? 'Tidak ragu' : 'Ragu'}</span></button>
          </div>
        </div>
        ${q.text ? `<div class="xq-passage">${q.text}</div>` : ''}
        <div class="xq-prompt">${q.prompt}</div>
        <div class="xq-opts">
          ${q.options.map((o, j) => `<button class="xq-opt ${ans.includes(o.id) ? 'on' : ''} ${multi ? 'box' : ''}" data-opt="${o.id}"><span class="xo-key">${L[j]}</span><span class="xo-body">${o.html}</span><span class="xo-check">${icon('check')}</span></button>`).join('')}
        </div>
        <div class="xq-nav">
          <button class="xm-btn ghost" data-prev ${S!.i === 0 ? 'disabled' : ''}>${icon('arrow', 'flip')}<span>Sebelumnya</span></button>
          <span class="xq-pos">${S!.i + 1}<i>/${S!.order.length}</i></span>
          ${last ? `<button class="xm-btn primary" data-finish>Selesai ${icon('check')}</button>` : `<button class="xm-btn primary" data-next><span>Berikutnya</span>${icon('arrow')}</button>`}
        </div>
      </section>
    </div>
    <div class="xm-scrim" data-closesheet></div>
  </div>`;
}

function pills(q: SimQuestion, ids: string[], cls: (id: string) => string): string {
  if (!ids.length) return '<em>tidak dijawab</em>';
  return ids.map(id => { const j = q.options.findIndex(o => o.id === id); return `<span class="sim-pill ${cls(id)}">${j >= 0 ? L[j] : '?'}</span>`; }).join('');
}

function resultHTML(): string {
  const r = score();
  const dur = fmtT(Date.now() - S!.start);
  const revs = S!.order.map((q, i) => {
    const ans = S!.answers[q.id] || [];
    const v = ans.length ? creditOf(q, ans) : 0;
    const cls = !ans.length ? 'none' : v >= 1 ? 'ok' : v > 0 ? 'mid' : 'no';
    const label = !ans.length ? 'Kosong' : v >= 1 ? 'Benar' : v > 0 ? 'Sebagian' : 'Salah';
    const corr = q.correct.split(',');
    const bank = S!.bankOf.get(q)!;
    const chap = bank.chapters.find(c => c.id === q.group);
    const isRight = (id: string) => corr.includes(id);
    return `<details class="sim-rev ${cls}">
      <summary><span class="rv-n">${i + 1}</span><span class="rv-t">${esc(plain(q.prompt).slice(0, 84))}${plain(q.prompt).length > 84 ? '…' : ''}</span><span class="rv-badge">${label}</span></summary>
      <div class="sim-rev-body">
        <span class="sim-chap">${esc(bank.code)} · ${chap ? esc(chap.title) : `Bab ${q.group}`}</span>
        <div class="xq-prompt">${q.prompt}</div>
        <div class="sim-ans-row"><b>Jawabanmu:</b> ${pills(q, ans, id => isRight(id) ? 'good' : 'bad')}</div>
        <div class="sim-ans-row"><b>Kunci:</b> ${pills(q, corr, () => 'good')}</div>
        <div class="sim-expl"><b>Pembahasan.</b> ${q.explanation}</div>
      </div>
    </details>`;
  }).join('');
  return `<div class="sim-shell">
    <div class="sim-res-head">
      <div class="xscore" id="sim-score" data-v="${r.value}"><div class="xscore-ring"><b>0<small>/100</small></b></div></div>
      <p class="sim-lead" style="margin-top:14px">${S!.order.length} soal selesai dalam ${dur}</p>
      <div class="sim-res-chips">
        <span class="sim-chip ok">${icon('check')}Benar <b>${r.c}</b></span>
        <span class="sim-chip mid">${icon('clock')}Sebagian <b>${r.p}</b></span>
        <span class="sim-chip no">${icon('close')}Salah <b>${r.w}</b></span>
        <span class="sim-chip none">Kosong <b>${r.k}</b></span>
      </div>
      <div class="sim-res-actions">
        <button class="xm-btn primary" data-again>${icon('grid')} Ulangi — acak baru</button>
        <button class="xm-btn ghost" data-ganti>Ganti paket</button>
        <button class="xm-btn ghost" data-close>Tutup</button>
      </div>
    </div>
    <div class="sim-revs">${revs}</div>
  </div>`;
}

/* ---------- animasi per state ---------- */
function animateState(dir = 0) {
  if (!S) {
    box.querySelectorAll('.sim-pick').forEach((el, i) => anim(el, [{ opacity: 0, transform: 'translateY(18px) scale(.96)' }, { opacity: 1, transform: 'none' }], 420, 70 + i * 80, SPRING));
    anim(box.querySelector('.sim-shell > .sim-eyebrow'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 300);
    return;
  }
  if (S.done) {
    const el = $('#sim-score');
    if (el) {
      const target = Number((el as HTMLElement).dataset.v) || 0;
      const t0 = performance.now(), dur = 1100;
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3), v = target * e;
        el.style.setProperty('--v', String(v));
        el.querySelector('b')!.innerHTML = `${Math.round(v)}<small>/100</small>`;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    box.querySelectorAll('.sim-chip').forEach((el, i) => anim(el, [{ opacity: 0, transform: 'translateY(12px) scale(.9)' }, { opacity: 1, transform: 'none' }], 360, 300 + i * 75, SPRING));
    box.querySelectorAll('.sim-res-actions .xm-btn').forEach((el, i) => anim(el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 320, 520 + i * 60));
    box.querySelectorAll('.sim-rev').forEach((el, i) => i < 14 && anim(el, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 340, 460 + Math.min(i, 12) * 45));
    return;
  }
  const main = box.querySelector('.xm-main');
  if (main) {
    anim(main, [{ opacity: 0, transform: `translateX(${22 * (dir || 1)}px)` }, { opacity: 1, transform: 'none' }], 340, 0, OUT);
    main.querySelectorAll('.xq-opt').forEach((el, i) => anim(el, [{ opacity: 0, transform: 'translateY(12px) scale(.985)' }, { opacity: 1, transform: 'none' }], 300, 70 + i * 45, OUT));
    anim(main.querySelector('.xq-head'), [{ opacity: 0 }, { opacity: 1 }], 240);
    anim(main.querySelector('.xq-prompt'), [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 280, 40);
    const bar = box.querySelector('.xm-bar'); if (bar) anim(bar, [{ opacity: 0 }, { opacity: 1 }], 300);
  }
}

function render(keepScroll = false, dir = 0) {
  const y = dlg.scrollTop;
  box.innerHTML = !S ? pickHTML() : S.done ? resultHTML() : quizHTML();
  if (keepScroll) dlg.scrollTop = y; else dlg.scrollTo(0, 0);
  animateState(dir);
  dlg.focus({ preventScroll: true });
}

async function goTo(j: number, dir?: number) {
  if (moving || !S) return;
  const d = dir ?? (j > S.i ? 1 : -1);
  moving = true;
  const main = box.querySelector('.xm-main');
  if (main && !S.done) await anim(main, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-18 * d}px)` }], 140, 0, 'ease-in');
  S.i = Math.max(0, Math.min(S.order.length - 1, j));
  if (isMobile()) setSheet(false);
  render(false, d);
  moving = false;
}

/* ---------- aksi ---------- */
function start(pack: string) {
  const b = buildOrder(pack);
  sheetOn = false;
  S = { pack, label: b.label, order: b.order, bankOf: b.bankOf, answers: {}, i: 0, start: Date.now(), done: false, ragu: {} };
  render();
  clearInterval(timerId);
  timerId = window.setInterval(() => { const el = $('#sim-clock'); if (el && S && !S.done) el.textContent = fmtT(Date.now() - S.start); }, 1000);
}

function finish() {
  const r = score();
  if (r.k > 0 && !confirm(`Masih ada ${r.k} soal kosong. Selesaikan dan lihat skor sekarang?`)) return;
  S!.done = true;
  clearInterval(timerId);
  render();
}

function setSheet(on: boolean) {
  sheetOn = on;
  const shell = box.querySelector('.sim-shell.exam');
  shell?.classList.toggle('sheet-open', on);
  shell?.querySelector('.xm-side')?.classList.toggle('open', on);
  shell?.querySelector('.xm-scrim')?.classList.toggle('show', on);
  shell?.querySelector('[data-sheet]')?.classList.toggle('on', on);
  if (on) shell?.querySelectorAll('.es-cell').forEach((el, i) => i < 20 && anim(el, [{ opacity: 0, transform: 'scale(.85)' }, { opacity: 1, transform: 'none' }], 260, i * 14, SPRING));
  if (on && isMobile()) setTimeout(() => shell?.querySelector('.es-cell.cur')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 340);
}

function busy() { return !!(S && !S.done && Object.values(S.answers).some(a => a.length)); }
function askExit(): boolean { return !busy() || confirm('Keluar dari simulasi? Jawaban pada sesi ini akan hilang.'); }
function closeAnim() {
  if (dlg.open && !closing) {
    closing = true;
    dlg.classList.add('is-closing');
    anim(dlg, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(16px) scale(.96)' }], 200).finally(() => { closing = false; dlg.close(); });
  }
}
function openSim() {
  if (dlg.open) return;
  document.body.classList.remove('menu-open');
  S = null; render();
  dlg.showModal();
  document.body.classList.add('dialog-open');
  anim(dlg, [{ opacity: 0, transform: 'translateY(26px) scale(.955)' }, { opacity: 1, transform: 'none' }], 460, 0, SPRING);
}

$('#sim-close').onclick = () => { if (askExit()) closeAnim(); };
dlg.addEventListener('cancel', e => { e.preventDefault(); if (askExit()) closeAnim(); });
dlg.addEventListener('click', e => { if (e.target === dlg && askExit()) closeAnim(); });
dlg.addEventListener('close', () => { clearInterval(timerId); document.body.classList.remove('dialog-open'); S = null; sheetOn = false; });
dlg.addEventListener('keydown', e => {
  if (S && !S.done) {
    if (e.key === 'ArrowRight' && S.i < S.order.length - 1) { e.preventDefault(); goTo(S.i + 1, 1); }
    if (e.key === 'ArrowLeft' && S.i > 0) { e.preventDefault(); goTo(S.i - 1, -1); }
  }
  if (e.key === 'Escape' && box.querySelector('.xm-side.open')) { setSheet(false); e.preventDefault(); }
});

box.addEventListener('click', e => {
  const t = e.target as HTMLElement;
  const go = (sel: string) => t.closest<HTMLElement>(sel);
  let el: HTMLElement | null;
  if (!S) {
    if ((el = go('[data-pack]'))) {
      anim(el, [{ transform: 'scale(1)' }, { transform: 'scale(.955)' }, { transform: 'scale(1)' }], 280, 0, SPRING).then(() => start(el!.dataset.pack!));
    }
    return;
  }
  if (S.done) {
    if ((el = go('[data-again]'))) start(S.pack);
    else if ((el = go('[data-ganti]'))) { S = null; render(); }
    else if ((el = go('[data-close]'))) closeAnim();
    return;
  }
  if ((el = go('[data-back]'))) { if (askExit()) { S = null; render(); } }
  else if ((el = go('[data-goto]'))) goTo(Number(el.dataset.goto));
  else if ((el = go('[data-sheet]'))) setSheet(!sheetOn);
  else if ((el = go('[data-closesheet]'))) setSheet(false);
  else if ((el = go('[data-ragu]'))) {
    const qq = S.order[S.i];
    if (S.ragu[qq.id]) delete S.ragu[qq.id]; else S.ragu[qq.id] = true;
    const btn = box.querySelector('.xq-act.ragu');
    btn?.classList.toggle('on', !!S.ragu[qq.id]);
    const lbl = btn?.querySelector('span');
    if (lbl) lbl.textContent = S.ragu[qq.id] ? 'Tidak ragu' : 'Ragu';
    updateMeta();
    anim(btn, [{ transform: 'scale(1) rotate(0)' }, { transform: 'scale(1.14) rotate(-7deg)' }, { transform: 'scale(1) rotate(0)' }], 360, 0, SPRING);
  }
  else if ((el = go('[data-prev]'))) goTo(S.i - 1, -1);
  else if ((el = go('[data-next]'))) goTo(S.i + 1, 1);
  else if ((el = go('[data-finish]'))) finish();
  else if ((el = go('[data-opt]'))) {
    const q = S.order[S.i]; const id = el.dataset.opt!;
    const cur = S.answers[q.id] || [];
    const next = q.type === 'multi' ? (cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]) : [id];
    S.answers[q.id] = next;
    /* tanpa render ulang: cukup togol kelas pada kartu + perbarui metrik */
    box.querySelectorAll<HTMLElement>('.xq-opt').forEach(o => o.classList.toggle('on', next.includes(o.dataset.opt!)));
    updateMeta();
    anim(box.querySelector(`[data-opt="${CSS.escape(id)}"] .xo-check`), [{ transform: 'scale(0) rotate(-45deg)' }, { transform: 'scale(1.15) rotate(0)' }, { transform: 'scale(1) rotate(0)' }], 380, 0, SPRING);
  }
});

document.addEventListener('click', e => { if ((e.target as HTMLElement).closest('[data-sim-open]')) openSim(); });
