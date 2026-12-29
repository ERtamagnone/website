// Movimenti delle carte e festeggiamenti. Le carte che viaggiano sono copie in un livello sopra il tavolo:
// così non vengono tagliate dalla mano scorrevole e una nuova mossa può interromperle senza lasciare tracce.

const EASE_OUT = 'cubic-bezier(.23, 1, .32, 1)';
const EASE_MOVE = 'cubic-bezier(.77, 0, .175, 1)';
export const FLY = 380;      // viaggio di una carta
const STAGGER = 80;   // tra una carta pescata e la successiva
const HOLD = 620;     // tempo per leggere una carta girata andata male

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
let layer;
let live = [];
let hidden = [];

const div = (cls, ...kids) => { const el = document.createElement('div'); el.className = cls; el.append(...kids); return el; };
function getLayer() {
  if (!layer) { layer = div('fx'); layer.setAttribute('aria-hidden', 'true'); document.body.append(layer); }
  return layer;
}
function run(el, frames, options) {
  const a = el.animate(frames, { fill: 'both', ...options });
  live.push(a);
  return a;
}

export function stopFx() {
  live.forEach((a) => a.cancel());
  hidden.forEach((el) => { el.style.visibility = ''; });
  layer?.replaceChildren();
  live = [];
  hidden = [];
}

const measure = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: el.offsetWidth, h: el.offsetHeight, rot: el.style.getPropertyValue('--rot') || '0deg' };
};

/** Fotografa dove si trova ogni carta prima di ridisegnare il tavolo. */
export function capture(root) {
  if (!root.querySelector('.table')) return null;
  const shot = { cards: new Map(), pile: [], seats: new Map(), downs: [] };
  for (const el of root.querySelectorAll('[data-card]')) {
    const zone = el.closest('.hand') ? 'hand' : el.closest('.bench') ? 'bench' : el.closest('.pile') ? 'pile' : 'seat';
    if (el.closest('.pile.gone')) continue;
    const id = Number(el.dataset.card);
    shot.cards.set(id, { ...measure(el), zone });
    if (zone === 'pile') shot.pile.push(id);
  }
  shot.deck = measure(root.querySelector('.deck'));
  const pile = root.querySelector('.pile');
  shot.middle = { ...measure(pile), w: shot.deck.w, h: shot.deck.h };
  for (const el of root.querySelectorAll('[data-seat]')) shot.seats.set(Number(el.dataset.seat), { ...measure(el), w: 30, h: 43, rot: '0deg' });
  shot.downs = [...root.querySelectorAll('.spot')].map(measure);
  return shot;
}

/** Fa viaggiare una carta. flip: parte coperta e si gira. reveal: elemento vero, nascosto fino all'arrivo. */
function fly(face, from, to, { delay = 0, duration = FLY, flip = false, reveal, vanish = false, linger = 0, wait = false } = {}) {
  const turner = div('turner', face);
  if (flip) turner.append(div('card back turned'));
  const box = div('fly', turner);
  const size = Math.max(to.w, from.w); // si disegna alla misura più grande, per restare nitida
  const ratio = to.w >= from.w ? to.h / to.w : from.h / from.w;
  box.style.cssText = `--card-w:${size}px;--card-h:${size * ratio}px;left:${to.x - size / 2}px;top:${to.y - (size * ratio) / 2}px`;
  if (linger) box.style.zIndex = 1; // la carta girata si deve leggere
  getLayer().append(box);
  if (reveal) { reveal.style.visibility = 'hidden'; hidden.push(reveal); }
  const end = delay + duration + linger;
  run(box, [
    { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) rotate(${from.rot}) scale(${from.w / size})` },
    { transform: `translate(0, 0) rotate(${to.rot}) scale(${to.w / size})` },
  ], { duration, delay, easing: EASE_MOVE });
  run(turner, flip
    ? [{ transform: 'perspective(600px) rotateY(180deg)' }, { transform: 'perspective(600px) rotateY(90deg) scale(1.12)' }, { transform: 'perspective(600px) rotateY(0deg)' }]
    : [{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration, delay });
  if (wait) run(box, [{ opacity: 0 }, { opacity: 1 }], { duration: 1, delay });
  if (vanish) run(box, [{ opacity: 1 }, { opacity: 0 }], { duration: 120, delay: Math.max(0, end - 120), fill: 'forwards' });
  run(box, [{ visibility: 'visible' }, { visibility: 'visible' }], { duration: end || 1, fill: 'none' }).onfinish = () => {
    if (reveal) reveal.style.visibility = '';
    box.remove();
  };
}

function ring(at, kind, delay) {
  const el = div('ring ' + kind);
  el.style.cssText = `left:${at.x - 60}px;top:${at.y - 60}px`;
  getLayer().append(el);
  run(el, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(.8)', opacity: 1, offset: 0.25 }, { transform: 'scale(1.9)', opacity: 0 }],
    { duration: 520, delay, easing: EASE_OUT }).onfinish = () => el.remove();
}

/** Il 2 riavvolge la scala: le carte sotto girano all'indietro in un vortice e poi tornano al loro posto. */
function rewind(root, faces, at, glyph, delay) {
  ring(at, 'wave', delay);
  ring(at, 'wave thin', delay + 150);
  faces.forEach(({ face, at: from }, i) => {
    const box = div('fly', face);
    box.style.cssText = `--card-w:${from.w}px;--card-h:${from.h}px;left:${at.x - from.w / 2}px;top:${at.y - from.h / 2}px`;
    getLayer().append(box);
    const begin = (i / faces.length) * Math.PI * 2;
    const frames = [{ transform: `translate(${from.x - at.x}px, ${from.y - at.y}px) rotate(${from.rot})`, opacity: 1 }];
    for (let k = 1; k <= 8; k++) {
      const a = begin - (k / 8) * Math.PI * 1.6;
      const far = Math.sin((k / 8) * Math.PI) * 74;
      frames.push({ transform: `translate(${Math.cos(a) * far}px, ${Math.sin(a) * far}px) rotate(${-k * 45}deg) scale(${1 - k * 0.07})`, opacity: k < 6 ? 1 : (8 - k) / 3 });
    }
    run(box, [{ visibility: 'hidden' }, { visibility: 'visible' }], { duration: 1, delay });
    run(box, frames, { duration: 640, delay }).onfinish = () => box.remove();
  });
  for (const el of root.querySelectorAll('.pile .card')) {
    if (rankOf(el) !== 2) run(el, [{ opacity: 1 }, { opacity: 0, offset: 0.02 }, { opacity: 0, offset: 0.8 }, { opacity: 1 }], { duration: 760, delay, fill: 'none' });
  }
  if (glyph) {
    const mark = div('mark', glyph);
    mark.style.cssText = `left:${at.x - 55}px;top:${at.y - 55}px`;
    getLayer().append(mark);
    run(mark, [{ transform: 'rotate(120deg) scale(.6)', opacity: 0 }, { transform: 'rotate(-40deg) scale(1)', opacity: 1, offset: 0.4 }, { transform: 'rotate(-240deg) scale(1.25)', opacity: 0 }],
      { duration: 760, delay, easing: EASE_OUT }).onfinish = () => mark.remove();
  }
}
const rankOf = (el) => (Number(el.dataset.card) % 13) + 2;

/** Le carte eliminate dal 10 schizzano via dal tavolo. */
function scatter(faces, delay) {
  faces.forEach(({ face, at }, i) => {
    const box = div('fly', face);
    box.style.cssText = `--card-w:${at.w}px;--card-h:${at.h}px;left:${at.x - at.w / 2}px;top:${at.y - at.h / 2}px`;
    getLayer().append(box);
    const angle = (i / Math.max(1, faces.length - 1) - 0.5) * 2.2;
    run(box, [
      { transform: `rotate(${at.rot})`, opacity: 1 },
      { transform: `translate(${Math.sin(angle) * 130}px, ${-Math.cos(angle) * 90}px) rotate(${angle * 70}deg) scale(.7)`, opacity: 0 },
    ], { duration: 480, delay: delay + i * 25, easing: EASE_OUT }).onfinish = () => box.remove();
  });
}

/** Spostamenti brevi nella stessa zona: scorrere della mano, alzarsi di una carta scelta. */
function settle(root, before, skip = new Set()) {
  // Il banco cambia misura quando la mano finisce o si riempie: si muovono i posti interi.
  const spots = [...root.querySelectorAll('.spot')];
  const zoomed = spots.length > 0 && before.downs.length === spots.length && before.downs[0].w > 0 && Math.abs(measure(spots[0]).w - before.downs[0].w) > 1;
  if (zoomed) {
    spots.forEach((el, i) => {
      const now = measure(el), old = before.downs[i];
      el.animate([{ transform: `translate(${old.x - now.x}px, ${old.y - now.y}px) scale(${old.w / now.w})` }, { transform: 'none' }], { duration: 340, easing: EASE_OUT });
    });
  }
  for (const el of root.querySelectorAll(zoomed ? '.hand [data-card]' : '.hand [data-card], .bench [data-card]')) {
    const old = before.cards.get(Number(el.dataset.card));
    if (!old || skip.has(el)) continue;
    const now = measure(el);
    const dx = old.x - now.x, dy = old.y - now.y;
    const grow = old.w / now.w;
    if (Math.abs(dx) + Math.abs(dy) < 1 && Math.abs(grow - 1) < 0.02) continue;
    const base = getComputedStyle(el).transform;
    const rest = base === 'none' ? '' : base;
    el.animate([{ transform: `translate(${dx}px, ${dy}px) ${rest} scale(${grow})` }, { transform: `${rest} scale(1)` }], { duration: Math.abs(grow - 1) < 0.02 ? 200 : 340, easing: EASE_OUT });
  }
}

export function moveSelection(root, before) {
  if (before && !calm.matches) settle(root, before);
}

/**
 * Anima il passaggio dal tavolo fotografato in `before` a quello appena disegnato.
 * event: ultima voce del registro, solo se nuova. face(id): disegna una carta.
 */
export function animateTable(root, before, view, event, face) {
  if (!before) return;
  stopFx();
  if (calm.matches) return;
  const now = capture(root);
  const mine = event && event.p === view.me;
  const seat = event && !mine ? now.seats.get(event.p) : null;
  const flown = new Set();
  const el = (zone, c) => root.querySelector(`.${zone} [data-card="${c}"]`);
  const failed = event && (event.k === 'riskfail' || event.k === 'blindfail');
  let next = 0; // quando possono partire le carte successive

  if (event && (event.k === 'play' || failed)) {
    event.cards.forEach((c, i) => {
      const target = el('pile', c);
      const to = target ? measure(target) : now.middle;
      const from = event.from === 'deck' || event.k === 'riskfail' ? before.deck
        : mine && event.slot !== undefined ? before.downs[event.slot]
          : before.cards.get(c) || before.seats.get(event.p) || before.middle;
      const flip = event.from === 'deck' || event.from === 'down' || failed;
      const burnt = event.k === 'play' && view.pileCount === 0;
      fly(face(c), from, to, { delay: i * 50, flip, reveal: target, linger: failed ? HOLD : 0, vanish: burnt });
      if (burnt) scatter([{ face: face(c), at: to }], FLY + i * 50);
    });
    next = FLY + (event.cards.length - 1) * 50;
    if (event.k === 'play') {
      const at = { ...now.middle, ...(now.pile.length ? now.cards.get(now.pile[now.pile.length - 1]) : {}) };
      if (event.reset) rewind(root, before.pile.map((c) => ({ face: face(c), at: before.cards.get(c) })), at, face(event.cards[0]).querySelector('.s svg'), next - 40);
      else if (view.pileCount === 0) {
        ring(now.middle, 'fire', next - 60);
        scatter(before.pile.map((c) => ({ face: face(c), at: before.cards.get(c) })), next - 40);
      }
      const place = root.querySelector(`[data-seat="${event.p}"]`);
      if (event.stage && place) run(place, [{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 420, delay: next, fill: 'none' });
      if (event.place) confetti(mine ? now.downs[1] : seat, 26, next);
    } else next += HOLD;
  }

  // Carte raccolte dal tavolo da un avversario.
  if (event && seat && (event.k === 'take' || failed)) {
    const ids = failed ? [...before.pile, ...event.cards] : before.pile;
    ids.forEach((c, i) => {
      if (failed && before.cards.has(c) && before.pile.includes(c)) flyStill(face(c), before.cards.get(c), next);
      fly(face(c), before.cards.get(c)?.zone === 'pile' ? before.cards.get(c) : now.middle, seat, { delay: next + i * 45, vanish: true, wait: next > 0 });
    });
  }
  // Carte pescate da un avversario.
  if (seat) for (let i = 0; i < (event.drew || 0); i++) fly(div('card back'), before.deck, seat, { delay: next + i * STAGGER, vanish: true, wait: true });

  // Le mie carte: nuove in mano (pescate o raccolte) oppure passate tra mano e scoperte.
  const taking = mine && (event.k === 'take' || failed);
  if (taking && failed) before.pile.forEach((c) => flyStill(face(c), before.cards.get(c), next));
  const fresh = [];
  for (const node of root.querySelectorAll('.hand [data-card], .bench [data-card]')) {
    const c = Number(node.dataset.card);
    const old = before.cards.get(c);
    const zone = node.closest('.hand') ? 'hand' : 'bench';
    if (old && old.zone === zone) continue;
    flown.add(node);
    fresh.push({ node, c, old });
  }
  const gap = taking ? Math.min(45, 420 / Math.max(1, fresh.length)) : STAGGER;
  fresh.forEach(({ node, c, old }, i) => {
    const from = old || (taking ? before.middle : before.deck);
    fly(face(c), from, measure(node), { delay: next + (old && !taking ? 0 : i * gap), flip: !old && !taking, reveal: node, wait: next > 0 || !old });
  });
  settle(root, before, flown);
  // Finita la scelta iniziale i giocatori prendono posto attorno al tavolo.
  for (const node of root.querySelectorAll('[data-seat]')) {
    const old = before.seats.get(Number(node.dataset.seat)), to = now.seats.get(Number(node.dataset.seat));
    if (old && Math.hypot(old.x - to.x, old.y - to.y) > 24) node.animate([{ transform: `translate(${old.x - to.x}px, ${old.y - to.y}px)` }, { transform: 'none' }], { duration: 340, easing: EASE_OUT });
  }
}

/** Tiene ferma una carta al suo posto finché non tocca a lei muoversi. */
function flyStill(face, at, duration) { fly(face, at, at, { duration: Math.max(1, duration) }); }

/** Distribuzione iniziale: coperte, scoperte, mano; agli avversari una carta ciascuno per giro. */
export function dealTable(root, face) {
  stopFx();
  if (calm.matches) return;
  const now = capture(root);
  const spots = [...root.querySelectorAll('.spot')];
  spots.forEach((spot, i) => {
    const back = spot.querySelector('.back');
    if (back) fly(div('card back'), now.deck, measure(back), { delay: i * 60, reveal: back, wait: true });
    const up = spot.querySelector('[data-card]');
    if (up) fly(face(Number(up.dataset.card)), now.deck, measure(up), { delay: 220 + i * 70, flip: true, reveal: up, wait: true });
  });
  [...root.querySelectorAll('.hand [data-card]')].forEach((node, i) => fly(face(Number(node.dataset.card)), now.deck, measure(node), { delay: 460 + i * 70, flip: true, reveal: node, wait: true }));
  let k = 0;
  for (let lap = 0; lap < 3; lap++) for (const to of now.seats.values()) fly(div('card back'), now.deck, to, { delay: lap * 200 + (k++ % now.seats.size) * 18, vanish: true, wait: true });
}

const COLORS = ['#f4b73b', '#fbf4e4', '#ef5b3f', '#4fd8ff', '#9b7bff'];
export function confetti(at, count = 80, delay = 0) {
  if (calm.matches || !at) return;
  for (let i = 0; i < count; i++) {
    const el = div('bit');
    const x = (Math.random() - 0.5) * (count > 40 ? 420 : 200);
    const up = 60 + Math.random() * (count > 40 ? 240 : 90);
    const spin = (Math.random() - 0.5) * 1080;
    el.style.cssText = `left:${at.x}px;top:${at.y}px;background:${COLORS[i % COLORS.length]}`;
    getLayer().append(el);
    run(el, [
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 0, easing: EASE_OUT },
      { transform: `translate(${x * 0.8}px, ${-up}px) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(.4, 0, .8, .6)' },
      { transform: `translate(${x}px, ${260 - up / 3}px) rotate(${spin}deg)`, opacity: 0 },
    ], { duration: 1300 + Math.random() * 900, delay: delay + Math.random() * 120 }).onfinish = () => el.remove();
  }
}
