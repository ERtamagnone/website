// Disegno delle schermate. Non conosce la rete: riceve lo stato e chiama le azioni passate da app.js.
import { rank, suit } from './engine.js';
import { MAX_BOTS } from './bot.js';
import { animateTable, calm, capture, confetti, dealTable, FLY, moveSelection, stopFx } from './fx.js';
import { isOn, play as sound, toggle as toggleSound } from './sound.js';
import { counts, pointsFor } from './scores.js';

/** Crea un elemento. I testi passano sempre da textContent, mai da HTML. */
export function h(tag, props = {}, ...kids) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className += ' ' + v;
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

const LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const NAME = { 2: 'Due', 3: 'Tre', 4: 'Quattro', 5: 'Cinque', 6: 'Sei', 7: 'Sette', 8: 'Otto', 9: 'Nove', 10: 'Dieci', 11: 'Jack', 12: 'Donna', 13: 'Re', 14: 'Asso' };
const SUITS = ['cuori', 'quadri', 'fiori', 'picche'];
const PATHS = [
  'M12 21C5 15 2 11.6 2 7.7 2 4.7 4.3 2.5 7 2.5c2 0 3.9 1.1 5 3 1.1-1.9 3-3 5-3 2.7 0 5 2.2 5 5.2 0 3.9-3 7.3-10 13.3z',
  'M12 1.5 20 12l-8 10.5L4 12z',
  'M12 1.8a4.7 4.7 0 0 1 3.9 7.3 4.8 4.8 0 1 1-2.7 8.3c.2 2 .9 3.5 2.3 4.8h-7c1.4-1.3 2.1-2.8 2.3-4.8a4.8 4.8 0 1 1-2.7-8.3A4.7 4.7 0 0 1 12 1.8z',
  'M12 1.5c6 5.3 9.5 8.8 9.5 12.5a4.7 4.7 0 0 1-8.3 3.1c.2 2 .9 3.6 2.3 5.1h-7c1.4-1.5 2.1-3.1 2.3-5.1A4.7 4.7 0 0 1 2.5 14c0-3.7 3.5-7.2 9.5-12.5z',
];
// Simboli delle carte speciali: fiamma per il 10, freccia che ricomincia per il 2.
const POWER = {
  10: 'M12.5 1.5c.8 4-1.3 5.6-3 7.7C7.8 11.2 6 13 6 16a6 6 0 0 0 12 .2c0-2.5-1.1-4.3-2.3-5.9-.3 1.5-.9 2.4-2 3 .6-4.3.1-8.6-1.2-11.8z',
  2: 'M12 4a8 8 0 1 0 7.7 10.2l-2.9-.8A5 5 0 1 1 12 7c1.3 0 2.5.5 3.4 1.4L13 11h8V3l-2.5 2.4A8 8 0 0 0 12 4z',
};
function suitIcon(c, d = PATHS[suit(c)]) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}
const label = (c) => LABEL[rank(c)] || String(rank(c));
export const cardName = (c) => `${NAME[rank(c)]} di ${SUITS[suit(c)]}`;
const isRed = (c) => suit(c) < 2;
const special = (c) => (rank(c) === 10 ? 'special fire' : rank(c) === 2 ? 'special wave' : '');

export function card(c, { cls = '', onclick, disabled, style, pressed } = {}) {
  return h(onclick ? 'button.card' : 'div.card', {
    class: [isRed(c) && 'red', special(c), cls].filter(Boolean).join(' '),
    'aria-label': cardName(c), role: onclick ? undefined : 'img', type: onclick && 'button',
    'aria-pressed': pressed === undefined ? undefined : String(pressed), disabled, onclick, style, 'data-card': c,
  }, h('span.r', {}, label(c)), h('span.s2', {}, suitIcon(c)), h('span.s', {}, suitIcon(c, POWER[rank(c)])));
}
const mini = (c) => h('span.mini', { class: `${isRed(c) ? 'red' : ''} ${special(c)}`, 'data-card': c, role: 'img', 'aria-label': cardName(c) }, label(c), suitIcon(c));

/** Icona di due carte e numero, al posto della scritta "in mano". */
const handCount = (n) => [suitIcon(0, 'M9 2h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-1V7a3 3 0 0 0-3-3H7a2 2 0 0 1 2-2zM5 6h9a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z'), String(n)];

const botIcon = () => suitIcon(0, 'M11 2h2v3h5a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h5zM8.5 9.5a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zm7 0a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM8 15v2h8v-2z');

const ICON = {
  rules: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm0 2.8c-2.2 0-3.8 1.4-3.9 3.4h2.2c.1-.9.7-1.5 1.7-1.5s1.6.6 1.6 1.4c0 .8-.4 1.2-1.3 1.8-1 .7-1.5 1.4-1.5 2.7v.4H13v-.3c0-.7.3-1.1 1.2-1.7 1.1-.7 1.7-1.6 1.7-2.9 0-2-1.6-3.3-3.9-3.3zM11.9 15.8a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
  soundOn: 'M3 9v6h4l5 5V4L7 9zm11-1.2v8.4a4.5 4.5 0 0 0 0-8.4zm0-4.6v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z',
  soundOff: 'M3 9v6h4l5 5V4L7 9zm18.5 1.2-1.4-1.4-2.6 2.6-2.6-2.6-1.4 1.4 2.6 2.6-2.6 2.6 1.4 1.4 2.6-2.6 2.6 2.6 1.4-1.4-2.6-2.6z',
  exit: 'M5 3h8a2 2 0 0 1 2 2v3h-2V5H5v14h8v-3h2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm12.5 4.5L22 12l-4.5 4.5-1.4-1.4 2.1-2.1H9v-2h9.2l-2.1-2.1z',
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const cards = (n) => plural(n, 'carta', 'carte');
const ORD = ['', '1°', '2°', '3°'];

function news(v) {
  const e = v.log[v.log.length - 1];
  if (!e) return 'Si comincia!';
  const mine = e.p === v.me;
  const who = mine ? 'Tu' : v.players[e.p].name;
  const has = mine ? 'hai' : 'ha';
  const takes = mine ? 'prendi' : 'prende';
  if (e.k === 'take') return `${who} ${takes} ${cards(e.count)} dal tavolo`;
  if (e.k === 'riskfail') return `${who} ${has} rischiato: esce ${cardName(e.cards[0])}, ${takes} tutto`;
  if (e.k === 'blindfail') return `${who}: la coperta era ${cardName(e.cards[0])}, ${takes} tutto`;
  const r = rank(e.cards[0]);
  if (e.add) return `${who} ${mine ? 'peschi' : 'pesca'} e ${mine ? 'butti' : 'butta'} un altro ${NAME[r]}`;
  let text = e.from === 'deck' ? `${who} ${has} rischiato: ${cardName(e.cards[0])}, va bene!`
    : e.from === 'down' ? `${who} ${has} scoperto ${cardName(e.cards[0])}`
      : `${who} ${has} giocato ${e.cards.length > 1 ? e.cards.length + ' × ' : ''}${NAME[r]}`;
  if (e.place) return `${text} e finisce ${ORD[e.place]}!`;
  if (r === 10) text += '. Carte eliminate';
  if (r === 2) text += '. Scala azzerata';
  return text;
}

/* ---------- Tavolo ---------- */

let picked = [];       // carte selezionate per giocare
let swapUp = null;     // scoperta scelta nello scambio
let swapHand = null;   // carta in mano scelta nello scambio
let shownSeq = -1;     // ultima giocata già animata
let shownView = null;  // stato già disegnato: se arriva lo stesso è solo una selezione
let handScroll = 0;

export function resetTable() {
  closeQr(); picked = []; swapUp = swapHand = null; shownSeq = -1; shownView = null; handScroll = 0; stopFx(); hideBanner(); }

function seat(v, i, state, act) {
  const p = v.players[i];
  let body;
  if (p.place) body = h('div.note', {}, `Finito ${ORD[p.place]}`);
  else if (!p.online && !p.auto && state.host && v.phase === 'play' && v.turn === i) {
    body = h('button.note.link', { type: 'button', onclick: () => act.auto(i) }, 'Sostituisci');
  } else {
    body = h('div.minis', {}, p.down.map((d, s) => (p.up[s] != null ? mini(p.up[s]) : h('span.mini', { class: d ? 'back' : 'none' }))));
  }
  const status = p.place ? '' : v.phase === 'swap' && p.ready ? '✓' : p.auto ? 'auto' : !p.online ? 'off' : p.hand > 3 ? handCount(p.hand) : String(p.hand);
  return h('section.seat', {
    class: [v.phase === 'play' && v.turn === i && 'turn', !p.online && 'offline'].filter(Boolean).join(' '),
    'data-seat': i, 'aria-label': `${p.name}, ${cards(p.hand)} in mano`,
  }, h('span.who', {}, p.bot && botIcon(), p.name), status && h('span.count', { title: 'Carte in mano' }, status), body);
}

// Avversari attorno al tavolo: quanti su ogni lato, quanti in alto.
const SIDES = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 3];
function board(v, state, act) {
  const n = v.players.length;
  const order = Array.from({ length: n - 1 }, (_, k) => seat(v, (v.me + 1 + k) % n, state, act));
  if (v.phase === 'swap') { // scelta delle scoperte: contano solo i giocatori, il tavolo resta nascosto
    return h('div.board.lineup', {}, h('div.crowd', {}, order), middle(v));
  }
  const side = SIDES[n - 1];
  // Il turno gira in senso orario: sinistra dal basso, in alto, destra verso il basso.
  const west = order.slice(0, side).reverse();
  const north = order.slice(side, order.length - side);
  const east = order.slice(order.length - side);
  return h('div.board', { class: n <= 3 ? 'few' : n <= 5 ? 'some' : 'many' },
    h('div.felt', { 'aria-hidden': 'true' }),
    h('div.north', {}, north), h('div.side.west', {}, west), middle(v), h('div.side.east', {}, east));
}

function middle(v) {
  const last = v.log[v.log.length - 1];
  // A tavolo vuoto restano visibili, sbiadite, le ultime carte girate o eliminate.
  const gone = !v.pile.length;
  const shown = gone ? (last?.cards || []).slice(-4) : v.pile;
  const pile = h('div.pile', { class: gone ? 'gone' : '' },
    shown.length ? shown.map((c, i) => card(c, {
      style: { '--i': i + (4 - shown.length) / 2, '--rot': `${((c * 7) % 9) - 4}deg` },
    })) : h('div.slot'));
  return h('div.middle', {},
    h('div.stacks', {},
      h('div.stackbox', {}, v.deck ? h('div.card.back.deck', { class: v.deck > 12 ? 'thick' : '' }) : h('div.slot.deck'), v.deck ? `Mazzo: ${v.deck}` : 'Mazzo finito'),
      h('div.stackbox', {}, pile, v.pileCount ? `Sul tavolo: ${v.pileCount}` : 'Tavolo vuoto')));
}

function mySide(v, act, redraw, starting) {
  const me = v.players[v.me];
  const swapping = v.phase === 'swap' && !me.ready;
  const legal = v.legal;
  picked = picked.filter((c) => legal.cards.includes(c) || legal.extra.includes(c));
  const ups = me.up.filter((c) => c != null);
  if (!swapping || !me.up.includes(swapUp)) swapUp = null;
  if (!swapping || !v.hand.includes(swapHand)) swapHand = null;

  const toggle = (c) => {
    if (picked.includes(c)) picked = picked.filter((x) => x !== c);
    else picked = picked.length && rank(picked[0]) === rank(c) ? [...picked, c] : [c];
    // Le scoperte si aggiungono solo buttando insieme tutta la mano.
    if (legal.extra.includes(c) && picked.includes(c)) picked = [...new Set([...v.hand, ...picked])];
    else if (!v.hand.every((x) => picked.includes(x))) picked = picked.filter((x) => !legal.extra.includes(x));
    redraw();
  };
  const trySwap = () => {
    if (swapUp !== null && swapHand !== null) {
      const move = { t: 'swap', up: swapUp, hand: swapHand };
      swapUp = swapHand = null;
      redraw(); // prima della mossa: act.play può già disegnare lo stato nuovo
      act.play(move);
    } else redraw();
  };
  const playable = (c, source) => {
    if (legal.source === source && legal.cards.length) {
      const ok = legal.cards.includes(c);
      return { cls: 'pick' + (picked.includes(c) ? ' on' : ok ? '' : ' dim'), onclick: () => toggle(c), disabled: !ok, pressed: picked.includes(c) };
    }
    if (source === 'up' && legal.extra.includes(c)) return { cls: 'pick' + (picked.includes(c) ? ' on' : ' join'), onclick: () => toggle(c), pressed: picked.includes(c) };
    return { cls: legal.source === source ? 'pick dim' : 'pick' };
  };
  const upProps = (c) => {
    if (!swapping) return playable(c, 'up');
    return { cls: 'pick' + (swapUp === c ? ' on' : swapHand !== null ? ' can' : ''), onclick: () => { swapUp = swapUp === c ? null : c; trySwap(); } };
  };
  const handProps = (c) => {
    if (legal.add.includes(c)) return { cls: 'pick join', onclick: () => act.play({ t: 'add' }) };
    if (!swapping) return playable(c, 'hand');
    return { cls: 'pick' + (swapHand === c ? ' on' : swapUp !== null ? ' can' : ''), onclick: () => { swapHand = swapHand === c ? null : c; trySwap(); } };
  };

  const bench = h('div.bench', {}, me.down.map((d, slot) => {
    const c = me.up[slot];
    const blind = legal.slots.includes(slot);
    return h('div.spot', {},
      d ? h(blind ? 'button.card.back' : 'div.card.back', {
        class: blind ? 'can pick' : '', type: blind && 'button', 'aria-label': `Carta coperta ${slot + 1}`, role: blind ? undefined : 'img',
        onclick: blind ? () => act.play({ t: 'blind', slot }) : undefined,
      }) : h('div.slot'),
      c != null && card(c, { ...upProps(c), cls: 'up ' + upProps(c).cls }));
  }));

  const groups = new Map();
  for (const c of [...v.hand].sort((a, b) => rank(a) - rank(b) || a - b)) {
    if (!groups.has(rank(c))) groups.set(rank(c), []);
    groups.get(rank(c)).push(c);
  }
  // Poche carte: a ventaglio, come tenute in mano. Tante: in fila per valore, da scorrere.
  const sorted = [...groups.values()];
  const fan = v.hand.length <= 8;
  const held = (c, k) => {
    const off = k - (v.hand.length - 1) / 2;
    return card(c, { ...handProps(c), style: { '--rot': `${off * 2.4}deg`, '--drop': `${off * off * 1.3}px` } });
  };
  const hand = h('div.hand', { class: fan ? 'fanned' : '', style: { '--gaps': Math.max(1, v.hand.length - 1) }, onscroll: (e) => { handScroll = e.currentTarget.scrollLeft; } },
    me.place > 0 ? h('p.empty-hand', {}, `Hai finito le carte: sei ${ORD[me.place]}!`)
      : fan ? sorted.flat().map(held) : sorted.map((g) => h('div.group', {}, g.map((c) => card(c, handProps(c))))));

  const myTurn = v.phase === 'play' && v.turn === v.me;
  let actions;
  if (swapping) {
    actions = [
      v.swapped && h('button.btn', { type: 'button', onclick: () => act.play({ t: 'unswap' }) }, 'Annulla scambi'),
      h('button.btn.main', { type: 'button', onclick: () => act.play({ t: 'ready' }) }, 'Pronto'),
    ];
  } else if (v.phase === 'swap') {
    const wait = v.players.filter((p) => !p.ready).map((p) => p.name);
    actions = h('p', {}, wait.length > 3 ? `Aspettiamo ${wait.length} giocatori` : `Aspettiamo ${wait.join(', ')}`);
  } else if (legal.add.length) {
    actions = h('button.btn.main', { type: 'button', onclick: () => act.play({ t: 'add' }) }, `Butta anche ${legal.add.length > 1 ? `i ${legal.add.length}` : 'il'} ${NAME[rank(legal.add[0])]} che hai pescato`);
  } else if (!myTurn) actions = h('p.muted', {}, v.phase === 'end' ? 'Partita finita' : `Tocca a ${v.players[v.turn].name}`);
  else if (legal.source === 'down') actions = h('p', {}, 'Tocca una delle tue carte coperte');
  else if (legal.take) {
    actions = [
      h('button.btn', { type: 'button', onclick: () => act.play({ t: 'take' }) }, `Prendi le carte (${v.pileCount})`),
      legal.risk && h('button.btn.main', { type: 'button', onclick: () => act.play({ t: 'risk' }) }, 'Rischia dal mazzo'),
    ];
  } else {
    actions = !picked.length ? h('p.prompt', {}, v.again ? 'Scegli un’altra carta' : 'Scegli una carta') : h('button.btn.main', { type: 'button', onclick: () => { const c = picked; picked = []; act.play({ t: 'play', cards: c }); } },
      `Gioca ${picked.length > 1 ? picked.length + ' × ' : ''}${NAME[rank(picked[0])]}`);
  }
  const hint = swapping ? 'Tocca una carta in mano e una scoperta'
    : legal.add.length ? 'Fai presto: vale finché il prossimo non gioca'
    : myTurn && legal.take ? 'Non hai carte da giocare'
      : myTurn && legal.extra.length ? 'Puoi aggiungere anche le scoperte uguali' : null;

  // Senza carte in mano il banco si ingrandisce: sono quelle le carte da giocare.
  const zoom = !v.hand.length && !me.place;
  const cls = [myTurn && 'turn', starting && 'start', zoom && 'zoom', swapping && 'swapping', me.place && 'over'].filter(Boolean).join(' ');
  return [h('div.mine', { class: cls },
    myTurn && h('strong.your-turn', {}, v.again ? 'Ancora tu!' : 'Tocca a te!'),
    v.hand.length > 3 && h('span.in-hand', { role: 'img', 'aria-label': `${v.hand.length} carte in mano` }, handCount(v.hand.length)),
    hand, h('div.bank', {}, bench),
    hint && h('p.hint', {}, hint), h('div.actions', {}, actions)), hand];
}

/** Avvisa tutti quando qualcuno finisce la mano, le scoperte o tutte le carte. */
let bannerTimer;
function announce(root, v, e) {
  if (!e.stage && !e.place) return;
  const mine = e.p === v.me;
  const who = mine ? 'Hai' : `${v.players[e.p].name} ha`;
  const [title, text] = e.place ? [`${who} finito tutto!`, `${ORD[e.place]} posto`]
    : e.stage === 'up' ? [`${who} finito la mano!`, 'Ora gioca le carte scoperte']
      : [`${who} finito ${e.from === 'up' ? 'le scoperte' : 'la mano'}!`, 'Ora gioca le coperte, alla cieca'];
  const banner = document.getElementById('banner');
  const at = root.querySelector('.news').getBoundingClientRect();
  banner.style.top = `${at.top + at.height / 2}px`;
  banner.replaceChildren(h('span.trio', { class: e.stage === 'down' ? 'blind' : '', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
    h('span', {}, h('b', {}, title), h('span', {}, mine && !e.place ? text.replace('gioca', 'giochi') : text)));
  banner.classList.remove('show');
  void banner.offsetWidth; // riparte anche se l'avviso precedente è ancora visibile
  banner.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideBanner, 2900);
}
export function hideBanner() { document.getElementById('banner').classList.remove('show'); }

/** Suono dell'ultima giocata, quando la carta arriva sul tavolo. */
function playSound(e) {
  if (e.k !== 'play') return;
  const at = calm.matches ? 0 : FLY - 60;
  e.cards.forEach((c, i) => sound('card', at + i * 70));
  if (e.reset) sound('rewind', at + 60);
  else if (rank(e.cards[0]) === 10) sound('fire', at + 60);
}

function soundButton() {
  const button = h('button.icon-btn', { type: 'button', 'aria-label': 'Suoni', onclick: () => { toggleSound(); show(); } });
  const show = () => {
    button.setAttribute('aria-pressed', String(isOn()));
    button.title = isOn() ? 'Spegni i suoni' : 'Accendi i suoni';
    button.replaceChildren(suitIcon(0, isOn() ? ICON.soundOn : ICON.soundOff));
  };
  show();
  return button;
}

export function renderTable(root, state, act) {
  const v = state.view;
  const redraw = () => renderTable(root, state, act);
  const arrived = v !== shownView;
  const before = capture(root);
  const last = v.log[v.log.length - 1];
  const event = last && last.n > shownSeq ? last : null;
  const dealing = arrived && !shownView && v.phase === 'swap' && !v.swapped && v.seq === 0;
  const playing = (x) => x?.phase === 'play' && x.turn === x.me;
  const starting = arrived && playing(v) && !playing(shownView);
  if (arrived) { shownView = v; shownSeq = last ? last.n : shownSeq; }
  const [mine, hand] = mySide(v, act, redraw, starting);
  const rivals = v.players.length - 1;
  const cols = rivals <= 3 ? rivals : rivals === 5 || rivals === 6 ? 3 : 4;
  root.replaceChildren(h('div.table', { class: v.phase === 'swap' ? 'choosing' : '', style: { '--cols': cols, '--rows': Math.ceil(rivals / cols) } },
    h('div.bar', {}, h('strong', {}, 'Nove carte'), h('div', {},
      soundButton(),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Regole', title: 'Regole', onclick: act.rules }, suitIcon(0, ICON.rules)),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Esci', title: 'Esci', onclick: act.leave }, suitIcon(0, ICON.exit)))),
    board(v, state, act),
    h('p.news', { 'aria-live': 'polite' }, v.phase === 'swap' ? 'Scegli le tue carte scoperte' : news(v)), mine));
  hand.scrollLeft = handScroll;
  if (arrived && event) { announce(root, v, event); playSound(event); }
  if (dealing) dealTable(root, card);
  else if (arrived) animateTable(root, before, v, event, card);
  else moveSelection(root, before);
}

/* ---------- Altre schermate ---------- */

/** "Nove carte" ha nove lettere: ognuna è una carta distribuita dal mazzo, che ogni tanto si gira e si conta da 1 a 9. */
function cardTitle() {
  const letters = [...'NOVECARTE'];
  return h('h1.nine', { 'aria-label': 'Nove carte' },
    letters.map((c, i) => {
      const row = i < 4 ? 0 : 1, col = row ? i - 4 : i;
      return h('span.nine-card', { 'aria-hidden': 'true', class: i % 2 ? 'red' : '', style: { '--i': i, '--dx': 4 - col, '--dy': -row, 'grid-area': `${row + 1} / ${col + 1}` } },
        h('span.nine-turn', {}, h('span.nine-face', {}, suitIcon([39, 0, 26, 13][i % 4]), c), h('span.nine-back', {}, i + 1)));
    }), h('span.nine-deck', { 'aria-hidden': 'true' }));
}

function cameraIcon() {
  return suitIcon(0, 'M9 4 7.5 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.5L15 4zm3 4.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z');
}

export function renderHome(root, { name, code, install, act }) {
  const nameInput = h('input', { value: name, maxlength: 14, autocomplete: 'nickname', autocapitalize: 'words', placeholder: 'Come ti chiami?', enterkeyhint: 'done', id: 'name' });
  const codeInput = h('input.code-input', { value: code, maxlength: 5, autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', placeholder: 'Codice', enterkeyhint: 'go', 'aria-label': 'Codice stanza', id: 'code' });
  const join = h('form.stack', { onsubmit: (e) => { e.preventDefault(); act.join(nameInput.value, codeInput.value); } },
    h('div.row', {}, codeInput, h('button.btn', { type: 'submit', class: code ? 'main' : '' }, 'Entra')),
    h('button.btn.scan', { type: 'button', onclick: () => act.scan(nameInput.value) }, cameraIcon(), 'Inquadra il QR'));
  const create = h('div.row', {},
    h('button.btn', { type: 'button', class: code ? '' : 'main', onclick: () => act.create(nameInput.value) }, 'Crea una stanza'),
    h('button.btn', { type: 'button', onclick: () => act.solo(nameInput.value) }, 'Gioca da solo'));
  root.replaceChildren(h('div.page', {},
    h('div.stack', {}, cardTitle(), h('p.muted', {}, 'Da 2 a 12 giocatori, ognuno col proprio telefono.')),
    h('label', {}, 'Il tuo nome', nameInput),
    h('div.stack', {}, code ? [join, create] : [create, join]),
    install && h('div.install.push', {}, h('p', {}, 'Mettilo sul telefono come un’app.'), h('button.btn', { type: 'button', onclick: act.install }, 'Installa')),
    h('div.row.links', { class: install ? '' : 'push' },
      h('button.link', { type: 'button', onclick: act.rules }, 'Come si gioca'),
      h('button.link', { type: 'button', onclick: act.scores }, 'Classifica generale')),
    recolors() && h('button.link', { type: 'button', onclick: act.colors }, 'I colori sembrano sbagliati?')));
}

export function renderWaiting(root, text, serverText, onCancel) {
  root.replaceChildren(h('div.page.waiting', {}, h('div.stack.center', {}, h('h2', {}, text), h('p.muted', { id: 'servers' }, serverText)), h('button.btn', { type: 'button', onclick: onCancel }, 'Annulla')));
}

let bigQr = null;
export function closeQr() { bigQr?.remove(); bigQr = null; }

/** Ingrandisce il QR a tutto schermo; un altro tocco lo riporta dov'era. */
function zoomQr(small) {
  closeQr();
  const big = h('button.qr', { type: 'button', 'aria-label': 'Riduci il codice QR' }, small.firstChild.cloneNode(true));
  const box = bigQr = h('dialog.qr-zoom', { 'aria-label': 'Codice QR ingrandito' }, big);
  document.body.append(box);
  box.showModal();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const move = (back) => {
    // La stanza può essersi ridisegnata nel frattempo: si cerca il QR piccolo attuale.
    const a = (document.querySelector('.invite .qr') || big).getBoundingClientRect();
    const b = big.getBoundingClientRect();
    const from = `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width})`;
    const frames = [{ transform: from }, { transform: 'none' }];
    return big.animate(back ? frames.reverse() : frames, { duration: calm ? 0 : back ? 200 : 280, easing: 'cubic-bezier(.23, 1, .32, 1)', fill: 'both' });
  };
  move(false);
  let closing = false;
  const close = (e) => {
    e.preventDefault();
    if (closing) return;
    closing = true;
    box.classList.add('closing');
    move(true).onfinish = () => { if (bigQr === box) closeQr(); };
  };
  box.addEventListener('click', close);
  box.addEventListener('cancel', close);
}

function stepper(name, note, value, min, max, onchange) {
  const button = (text, label, to) => h('button.step-btn', { type: 'button', 'aria-label': `${label}: ${name}`, 'data-step': `${name}${text}`, disabled: to < min || to > max, onclick: () => onchange(to) }, text);
  return h('div.setting', {}, h('div', {}, h('b', {}, name), h('p.muted', {}, note)),
    h('div.stepper', {}, button('−', 'Diminuisci', value - 1), h('output', {}, value), button('+', 'Aumenta', value + 1)));
}

/** Bot e mazzi: li cambia chi crea la partita, gli altri li vedono soltanto. */
function settings({ members, bots, decks, host, solo }, act) {
  if (!host) return h('p.muted', {}, `${bots ? plural(bots, 'bot', 'bot') : 'Nessun bot'}, ${plural(decks.count, 'mazzo', 'mazzi')}`);
  const people = members.length - bots;
  return h('div.settings', {},
    stepper('Bot', solo ? 'I tuoi avversari' : 'Giocano insieme a voi', bots, solo ? 1 : 0, Math.min(MAX_BOTS, 12 - people), act.bots),
    stepper('Mazzi', `${decks.count * 52} carte. ${decks.count === decks.best ? 'Numero consigliato' : `Consigliati: ${decks.best}`}`, decks.count, decks.min, decks.max, act.decks));
}

function renderSolo(root, state, act) {
  root.replaceChildren(h('div.page', {},
    h('h2', {}, 'Partita contro i bot'),
    h('p.muted', {}, 'Si gioca anche senza internet. Queste partite non contano per la classifica generale.'),
    settings(state, act),
    h('div.stack.push', {},
      h('button.btn.main', { type: 'button', onclick: act.start }, 'Inizia la partita'),
      h('button.link', { type: 'button', onclick: act.leave }, 'Torna indietro'))));
}

export function renderLobby(root, state, { url, serverText, act }) {
  // Dopo un tocco sui pulsanti + e − la tastiera e i lettori di schermo restano sullo stesso pulsante.
  const focused = root.contains(document.activeElement) && document.activeElement.dataset.step;
  const refocus = () => { if (focused) root.querySelector(`[data-step="${focused}"]`)?.focus({ preventScroll: true }); };
  if (state.solo) { renderSolo(root, state, act); refocus(); return; }
  const { members, host, you, code } = state;
  const online = members.filter((m) => m.online).length;
  const qr = h('button.qr', { type: 'button', 'aria-label': 'Ingrandisci il codice QR', onclick: () => zoomQr(qr) });
  try {
    const q = window.qrcode(0, 'M');
    q.addData(url);
    q.make();
    qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); // solo rettangoli generati dalla libreria
  } catch { qr.hidden = true; }
  const scroll = root.querySelector('.page')?.scrollTop || 0;
  root.replaceChildren(h('div.page', {},
    h('div.invite', {}, qr, h('div', {}, h('p.muted', {}, 'Codice stanza'), h('p.room-code', { id: 'room-code' }, code))),
    h('button.btn', { type: 'button', onclick: act.share }, 'Invita gli amici'),
    settings(state, act),
    h('div', {}, h('p.muted', {}, plural(members.length, 'giocatore', 'giocatori') + ' su 12'),
      h('ul.people', {}, members.map((m) => h('li', { class: m.online ? '' : 'off' }, m.bot && botIcon(), m.name,
        h('span.tag', {}, [m.id === you && 'tu', m.id === 0 && 'crea la stanza', m.bot && 'bot', !m.online && 'scollegato'].filter(Boolean).join(', ')),
        host && m.id !== 0 && !m.bot && h('button.link', { type: 'button', onclick: () => act.kick(m.id), 'aria-label': `Togli ${m.name}` }, 'Togli'))))),
    h('div.stack.push', {},
      host ? [
        h('p.muted', {}, online < 2 ? 'Invita qualcuno oppure aggiungi un bot.' : 'Durante la partita tieni l’app aperta: il tuo telefono fa da banco.'),
        h('button.btn.main', { type: 'button', disabled: online < 2, onclick: act.start }, 'Inizia la partita'),
      ] : h('p', {}, 'Aspettiamo che inizi chi ha creato la stanza.'),
      h('button.link', { type: 'button', onclick: act.leave }, host ? 'Chiudi la stanza' : 'Esci dalla stanza'),
      h('p.muted.small', { id: 'servers' }, serverText))));
  root.querySelector('.page').scrollTop = scroll;
  refocus();
}

let celebrated = null; // partita già festeggiata: non si ripete a ogni aggiornamento

/** rows: classifica generale. me: nomi della partita appena finita, con i punti guadagnati. */
export function standingsTable(rows, gained = new Map()) {
  if (!rows.length) return h('p.muted', {}, 'Ancora nessuna partita finita su questo telefono.');
  return h('table.standings', {},
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', 'aria-label': 'Posizione' }), h('th', { scope: 'col' }, 'Nome'), h('th', { scope: 'col' }, 'Partite'), h('th', { scope: 'col' }, 'Vinte'), h('th', { scope: 'col' }, 'Punti'))),
    h('tbody', {}, rows.map((r) => h('tr', { class: gained.has(r.key) ? 'here' : '' },
      h('td', {}, r.pos), h('td', {}, r.name), h('td', {}, r.games), h('td', {}, r.wins),
      h('td', {}, gained.get(r.key) > 0 && h('span.gain', {}, `+${gained.get(r.key)}`), h('b', {}, r.points))))));
}

export function renderEnd(root, state, { rows, act }) {
  const v = state.view;
  const n = v.players.length;
  const by = (place) => v.players.find((p) => p.place === place);
  const others = v.players.filter((p) => !p.place).map((p) => p.name);
  const my = v.players[v.me].place;
  const party = celebrated !== v.id;
  celebrated = v.id;
  const scroll = root.querySelector('.end')?.scrollTop || 0;
  stopFx();
  const step = (place) => {
    const p = by(place);
    return p && h('li.step', { class: `p${place}` + (p === v.players[v.me] ? ' me' : ''), value: place },
      h('span.champ', {}, h('span.medal', { 'aria-hidden': 'true' }, place), h('span.name', {}, p.name)),
      h('span.block', {}, counts(v) && h('span', {}, `+${pointsFor(place, n)}`)));
  };
  const gained = new Map(counts(v) ? v.players.filter((p) => !p.bot).map((p) => [p.name.toLowerCase(), pointsFor(p.place, n)]) : []);
  root.replaceChildren(h('div.page.end', { class: party ? 'party' : '' },
    h('h2', {}, my === 1 ? 'Hai vinto!' : `Vince ${by(1).name}!`),
    my !== 1 && h('p.muted', {}, my ? `Sei arrivato ${ORD[my]}` : 'Stavolta niente podio. Rivincita?'),
    h('ol.steps', {}, [2, 1, 3].map(step)),
    others.length > 0 && h('p.muted', {}, `Fuori dal podio: ${others.join(', ')}`),
    !state.solo && h('section.stack', {}, h('h3', {}, 'Classifica generale'), standingsTable(rows, gained)),
    h('div.stack.push.dock', {},
      state.host ? h('button.btn.main', { type: 'button', onclick: act.again }, 'Nuova partita') : h('p', {}, 'Chi ha creato la stanza può iniziare una nuova partita.'),
      h('button.link', { type: 'button', onclick: act.leave }, 'Esci'))));
  root.querySelector('.end').scrollTop = scroll;
  if (party) {
    const r = root.querySelector('.p1 .medal').getBoundingClientRect();
    confetti({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, 90, 760);
    if (my === 1) sound('win', calm.matches ? 0 : 600);
  }
}

const list = (...items) => h('ul', {}, items.map((t) => h('li', {}, t)));

/** Alcuni browser ricolorano i siti con la modalità scura e possono ignorare la richiesta di non farlo. */
export const colorHelp = () => [
  h('p', {}, 'Con la modalità scura alcuni browser cambiano i colori dei siti: le carte diventano nere e i pulsanti si leggono male.'),
  list('La soluzione più semplice: apri il gioco con Chrome e installalo da lì.', 'Con Samsung Internet: apri Impostazioni, poi Labs, e attiva “Usa tema scuro del sito web”. Il nome può cambiare con la versione.', 'Con altri browser: nelle impostazioni spegni la modalità scura per i siti.'),
];
const recolors = () => /SamsungBrowser/i.test(navigator.userAgent) && matchMedia('(prefers-color-scheme: dark)').matches;

export function rulesContent() {
  return [
    h('h2', {}, 'Come si gioca'),
    h('p', {}, 'Vince chi finisce per primo tutte le carte. Si continua fino al terzo posto.'),
    h('h3', {}, 'All’inizio'),
    list('Ognuno ha 3 carte coperte, 3 scoperte e 3 in mano.', 'Prima di iniziare puoi scambiare le tue scoperte con quelle in mano, come preferisci. Le coperte non si toccano.'),
    h('h3', {}, 'Il tuo turno'),
    list('Gioca una carta di valore uguale o superiore. L’ordine è 3, 4, 5, 6, 7, 8, 9, J, Q, K, A.', 'Puoi giocare insieme più carte dello stesso valore.', 'Finché c’è il mazzo, peschi da solo fino ad avere 3 carte in mano.', 'Se peschi una carta uguale a quella che hai buttato, puoi buttare anche quella finché il prossimo non gioca.'),
    h('h3', {}, 'Se non hai carte da giocare'),
    list('Prendi tutte le carte dal tavolo.', 'Oppure rischia: giri una carta del mazzo. Se va bene è giocata, se no la prendi insieme a tutte le altre.'),
    h('h3', {}, 'Carte speciali, sempre giocabili'),
    list('10: elimina le carte sul tavolo, poi tocca al prossimo.', '2: azzera la scala e giochi subito un’altra carta qualsiasi.'),
    h('h3', {}, 'Il finale'),
    list('Finito il mazzo, finisci le carte in mano, poi le scoperte, infine le coperte, una alla volta e alla cieca.', 'Finché hai carte in mano non puoi giocare le scoperte, anche quando raccogli dal tavolo.', 'Se butti insieme tutte le ultime carte in mano, puoi aggiungere le scoperte dello stesso valore.'),
    h('h3', {}, 'Classifica generale'),
    list('3 punti al primo, 2 al secondo, 1 al terzo. L’ultimo non prende punti.', 'Ogni telefono conta le partite finite a cui ha partecipato, in base ai nomi: usate sempre lo stesso.', 'I bot non entrano in classifica e le partite da soli contro i bot non contano.'),
    h('h3', {}, 'I colori sembrano sbagliati?'), ...colorHelp(),
  ];
}
