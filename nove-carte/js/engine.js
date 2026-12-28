// Regole di "Nove carte". Nessuna dipendenza da interfaccia o rete.
// Una carta è un intero: mazzo * 52 + seme * 13 + (valore - 2).
// Valori: 2..10, J = 11, Q = 12, K = 13, A = 14.

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 12;

export const rank = (c) => (c % 13) + 2;
export const suit = (c) => Math.floor((c % 52) / 13); // 0 cuori, 1 quadri, 2 fiori, 3 picche
export const decksFor = (n) => (n <= 4 ? 1 : n <= 8 ? 2 : 3);

// Nello scambio iniziale 2 e 10 valgono più di tutte le altre.
const swapValue = (c) => (rank(c) === 2 || rank(c) === 10 ? 15 : rank(c));
export const canSwap = (upCard, handCard) => swapValue(handCard) > swapValue(upCard);

export class MoveError extends Error {}
const fail = (msg) => { throw new MoveError(msg); };

function randomInt(n) {
  const buf = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / n) * n;
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

export function createGame(names, rnd = randomInt) {
  const n = names.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) fail('Servono da 2 a 12 giocatori.');
  const deck = Array.from({ length: 52 * decksFor(n) }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const players = names.map((name) => {
    const down = deck.splice(-3);
    const up = deck.splice(-3);
    const hand = deck.splice(-3);
    return { name, down, up, hand, dealt: { up: [...up], hand: [...hand] }, ready: false, place: 0 };
  });
  return {
    id: Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join(''),
    phase: 'swap', players, deck, pile: [], burned: [],
    turn: rnd(n), again: false, placed: 0, seq: 0, log: [],
  };
}

const topRank = (g) => (g.pile.length ? rank(g.pile[g.pile.length - 1]) : 0);

export function fits(g, card) {
  const r = rank(card);
  return r === 2 || r === 10 || r >= topRank(g);
}

/** Da dove deve giocare il giocatore: mano, poi scoperte, poi coperte. */
export function sourceOf(p) {
  if (p.hand.length) return 'hand';
  if (p.up.length) return 'up';
  return 'down';
}

export function legalMoves(g, i) {
  const none = { source: null, cards: [], extra: [], take: false, risk: false, slots: [] };
  if (g.phase !== 'play' || g.turn !== i) return none;
  const p = g.players[i];
  const source = sourceOf(p);
  if (source === 'down') {
    return { ...none, source, slots: p.down.flatMap((c, s) => (c === null ? [] : [s])) };
  }
  const cards = p[source].filter((c) => fits(g, c));
  const stuck = cards.length === 0;
  // Finito il mazzo, le scoperte uguali a una carta giocabile della mano si possono aggiungere.
  const extra = source === 'hand' && !g.deck.length ? p.up.filter((u) => cards.some((c) => rank(c) === rank(u))) : [];
  return { source, cards, extra, take: stuck, risk: stuck && g.deck.length > 0, slots: [] };
}

function addLog(g, entry) {
  g.log.push({ n: g.seq, ...entry });
  if (g.log.length > 12) g.log.shift();
}

function refill(g, p) {
  const before = p.hand.length;
  while (p.hand.length < 3 && g.deck.length) p.hand.push(g.deck.pop());
  return p.hand.length - before;
}

function nextTurn(g) {
  g.again = false;
  do g.turn = (g.turn + 1) % g.players.length; while (g.players[g.turn].place);
}

/** Mette sul tavolo carte già tolte al giocatore e applica gli effetti. */
function putDown(g, i, cards, from, slot) {
  const p = g.players[i];
  const r = rank(cards[0]);
  g.pile.push(...cards);
  if (r === 10) g.burned.push(...g.pile.splice(0));
  const drew = refill(g, p);
  const done = !p.hand.length && !p.up.length && p.down.every((c) => c === null);
  if (done) p.place = ++g.placed;
  addLog(g, { k: 'play', p: i, cards, from, slot, drew, reset: r === 2, place: p.place });

  const n = g.players.length;
  if (done && g.placed >= Math.min(3, n - 1)) {
    if (n <= 3) g.players.find((x) => !x.place).place = ++g.placed;
    g.phase = 'end';
    return;
  }
  if (r === 2 && !done) g.again = true; // rigioca lo stesso
  else nextTurn(g);
}

function takePile(g, i, extra, kind, slot) {
  const count = g.pile.length;
  g.players[i].hand.push(...g.pile.splice(0), ...extra);
  addLog(g, { k: kind, p: i, cards: extra, count, slot });
  nextTurn(g);
}

/** Applica una mossa allo stato (lo modifica). Lancia MoveError se non è valida. */
export function applyMove(g, i, move) {
  const p = g.players[i];
  if (!p || !move || typeof move !== 'object') fail('Mossa non valida.');

  if (['swap', 'unswap', 'ready'].includes(move.t)) {
    if (g.phase !== 'swap') fail('Lo scambio è già finito.');
    if (p.ready) fail('Hai già confermato.');
    if (move.t === 'swap') {
      const u = p.up.indexOf(move.up);
      const h = p.hand.indexOf(move.hand);
      if (u < 0 || h < 0) fail('Carta non trovata.');
      if (!canSwap(move.up, move.hand)) fail('Puoi mettere solo una carta migliore.');
      p.up[u] = move.hand;
      p.hand[h] = move.up;
    } else if (move.t === 'unswap') {
      p.up = [...p.dealt.up];
      p.hand = [...p.dealt.hand];
    } else {
      p.ready = true;
      if (g.players.every((x) => x.ready)) {
        g.phase = 'play';
        g.players.forEach((x) => { delete x.dealt; });
      }
    }
    g.seq++;
    return g;
  }

  if (g.phase !== 'play') fail('La partita non è in corso.');
  if (g.turn !== i) fail('Non è il tuo turno.');
  const legal = legalMoves(g, i);

  if (move.t === 'play') {
    const cards = move.cards;
    if (!Array.isArray(cards) || !cards.length || new Set(cards).size !== cards.length) fail('Scegli almeno una carta.');
    if (!cards.every((c) => legal.cards.includes(c) || legal.extra.includes(c))) fail('Non puoi giocare questa carta.');
    if (!cards.every((c) => rank(c) === rank(cards[0]))) fail('Le carte devono avere lo stesso valore.');
    if (!cards.some((c) => legal.cards.includes(c))) fail('Aggiungi almeno una carta della mano.');
    g.seq++;
    p[legal.source] = p[legal.source].filter((c) => !cards.includes(c));
    if (legal.extra.length) p.up = p.up.filter((c) => !cards.includes(c));
    putDown(g, i, [...cards], legal.source);
  } else if (move.t === 'blind') {
    if (!legal.slots.includes(move.slot)) fail('Scegli una delle tue carte coperte.');
    g.seq++;
    const card = p.down[move.slot];
    p.down[move.slot] = null;
    if (fits(g, card)) putDown(g, i, [card], 'down', move.slot);
    else takePile(g, i, [card], 'blindfail', move.slot);
  } else if (move.t === 'take') {
    if (!legal.take) fail('Hai una carta da giocare.');
    g.seq++;
    takePile(g, i, [], 'take');
  } else if (move.t === 'risk') {
    if (!legal.risk) fail('Non puoi rischiare adesso.');
    g.seq++;
    const card = g.deck.pop();
    if (fits(g, card)) putDown(g, i, [card], 'deck');
    else takePile(g, i, [card], 'riskfail');
  } else fail('Mossa non valida.');
  return g;
}

/** Mossa automatica per chi è scollegato: carta valida più bassa, 2 e 10 per ultimi. */
export function autoMove(g, i) {
  if (g.phase === 'swap') return g.players[i].ready ? null : { t: 'ready' };
  const legal = legalMoves(g, i);
  if (!legal.source) return null;
  if (legal.source === 'down') return { t: 'blind', slot: legal.slots[0] };
  if (legal.take) return { t: 'take' };
  const low = legal.cards.reduce((a, b) => (swapValue(b) < swapValue(a) ? b : a));
  return { t: 'play', cards: [...legal.cards, ...legal.extra].filter((c) => rank(c) === rank(low)) };
}

/** Ciò che il giocatore i può vedere: mai le mani altrui, le coperte o il mazzo. */
export function viewFor(g, i) {
  const me = g.players[i];
  return {
    id: g.id, me: i, phase: g.phase, seq: g.seq, turn: g.turn, again: g.again,
    deck: g.deck.length, pileCount: g.pile.length, pile: g.pile.slice(-4),
    hand: [...me.hand], swapped: !!me.dealt && me.dealt.up.some((c) => !me.up.includes(c)),
    legal: legalMoves(g, i), log: g.log.slice(-4),
    players: g.players.map((p) => ({
      name: p.name, hand: p.hand.length, up: [...p.up],
      down: p.down.map((c) => c !== null), ready: p.ready, place: p.place,
    })),
  };
}
