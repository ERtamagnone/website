import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyMove, legalMoves, viewFor, autoMove, rank, decksFor, minDecks } from '../js/engine.js';
import { botMove } from '../js/bot.js';

const C = (r, s = 0, d = 0) => d * 52 + s * 13 + r - 2;
const ranks = (a) => a.map(rank);

/** Partita in corso con carte scelte; tocca al giocatore 0. */
function table(players, { pile = [], deck = [] } = {}) {
  return {
    phase: 'play', deck, pile, burned: [], turn: 0, again: false, placed: 0, seq: 0, log: [],
    players: players.map((p, i) => ({ name: 'P' + i, hand: [], up: [], down: [C(3, 3), null, null], ready: true, place: 0, ...p })),
  };
}

test('distribuzione e numero di mazzi', () => {
  assert.deepEqual([2, 4, 5, 8, 9, 12].map(decksFor), [1, 1, 2, 2, 3, 3]);
  for (let n = 2; n <= 12; n++) {
    const g = createGame(Array(n).fill('x'));
    for (const p of g.players) assert.deepEqual([p.hand.length, p.up.length, p.down.length], [3, 3, 3]);
    assert.equal(g.deck.length, decksFor(n) * 52 - n * 9);
    assert.ok(g.deck.length > 0);
  }
  assert.throws(() => createGame(['solo']));
  assert.throws(() => createGame(Array(13).fill('x')));
});

test('scambio iniziale: qualsiasi carta, stesso posto, annullabile, bloccato dopo Pronto', () => {
  const g = createGame(['a', 'b']);
  const p = g.players[0];
  p.up = [C(3), C(4), C(5)]; p.hand = [C(13), C(14), C(3, 1)];
  p.dealt = { up: [...p.up], hand: [...p.hand] };
  applyMove(g, 0, { t: 'swap', up: C(3), hand: C(13) });
  assert.deepEqual(ranks(p.up), [13, 4, 5]);
  applyMove(g, 0, { t: 'swap', up: C(4), hand: C(3, 1) }); // anche una più bassa
  assert.deepEqual(ranks(p.up), [13, 3, 5]);
  assert.throws(() => applyMove(g, 0, { t: 'swap', up: p.down[0], hand: C(14) }));
  applyMove(g, 0, { t: 'unswap' });
  assert.deepEqual(ranks(p.up), [3, 4, 5]);
  applyMove(g, 0, { t: 'ready' });
  assert.throws(() => applyMove(g, 0, { t: 'swap', up: C(3), hand: C(13) }));
  assert.equal(g.phase, 'swap');
  applyMove(g, 1, { t: 'ready' });
  assert.equal(g.phase, 'play');
});

test('uguale o superiore, asso sopra il re', () => {
  const g = table([{ hand: [C(12), C(13, 1), C(14)] }, {}], { pile: [C(13)] });
  assert.deepEqual(ranks(legalMoves(g, 0).cards), [13, 14]);
  assert.throws(() => applyMove(g, 0, { t: 'play', cards: [C(12)] }));
  assert.throws(() => applyMove(g, 0, { t: 'play', cards: [C(13, 1), C(14)] }), /stesso valore/);
  assert.throws(() => applyMove(g, 0, { t: 'take' }));
  assert.throws(() => applyMove(g, 0, { t: 'risk' }));
  assert.throws(() => applyMove(g, 1, { t: 'take' }), /turno/);
});

test('più carte uguali insieme, poi si pesca fino a 3', () => {
  const g = table([{ hand: [C(5), C(5, 1), C(9)] }, {}], { deck: [C(3), C(4), C(6)] });
  applyMove(g, 0, { t: 'play', cards: [C(5), C(5, 1)] });
  assert.equal(g.players[0].hand.length, 3);
  assert.equal(g.pile.length, 2);
  assert.equal(g.turn, 1);
});

test('con più di 3 carte in mano non si pesca', () => {
  const g = table([{ hand: [C(5), C(6), C(7), C(8)] }, {}], { deck: [C(3)] });
  applyMove(g, 0, { t: 'play', cards: [C(5)] });
  assert.equal(g.players[0].hand.length, 3);
  assert.equal(g.deck.length, 1);
});

test('10 elimina le carte e passa il turno', () => {
  const g = table([{ hand: [C(10), C(4)] }, {}], { pile: [C(13), C(14)] });
  applyMove(g, 0, { t: 'play', cards: [C(10)] });
  assert.equal(g.pile.length, 0);
  assert.equal(g.burned.length, 3);
  assert.equal(g.turn, 1);
});

test('2 azzera e rigioca lo stesso con qualsiasi carta', () => {
  const g = table([{ hand: [C(2), C(3), C(4)] }, {}], { pile: [C(13)], deck: [C(7)] });
  applyMove(g, 0, { t: 'play', cards: [C(2)] });
  assert.equal(g.turn, 0);
  assert.equal(g.again, true);
  assert.equal(g.players[0].hand.length, 3);
  assert.equal(legalMoves(g, 0).cards.length, 3);
  applyMove(g, 0, { t: 'play', cards: [C(3)] });
  assert.equal(g.turn, 1);
  assert.equal(g.again, false);
});

test('chi non può giocare prende tutto e tocca al successivo', () => {
  const g = table([{ hand: [C(3), C(4), C(5)] }, {}], { pile: [C(12), C(13)] });
  assert.deepEqual([legalMoves(g, 0).take, legalMoves(g, 0).risk], [true, false]);
  assert.throws(() => applyMove(g, 0, { t: 'risk' }));
  applyMove(g, 0, { t: 'take' });
  assert.equal(g.players[0].hand.length, 5);
  assert.equal(g.pile.length, 0);
  assert.equal(g.turn, 1);
});

test('rischio dal mazzo: riuscito, fallito, 2 e 10', () => {
  const mk = (c) => table([{ hand: [C(3), C(4), C(5)] }, {}], { pile: [C(12)], deck: [C(6), c] });
  let g = mk(C(12, 1)); applyMove(g, 0, { t: 'risk' });
  assert.deepEqual([g.pile.length, g.turn, g.players[0].hand.length], [2, 1, 3]);
  g = mk(C(9)); applyMove(g, 0, { t: 'risk' });
  assert.deepEqual([g.pile.length, g.turn, g.players[0].hand.length], [0, 1, 5]);
  g = mk(C(2)); applyMove(g, 0, { t: 'risk' });
  assert.deepEqual([g.pile.length, g.turn, g.again], [2, 0, true]);
  g = mk(C(10)); applyMove(g, 0, { t: 'risk' });
  assert.deepEqual([g.pile.length, g.turn], [0, 1]);
});

test('ordine mano, scoperte, coperte', () => {
  const g = table([{ hand: [C(5)], up: [null, C(6), null], down: [C(3), C(14), null] }, { hand: [C(14, 1), C(2)] }]);
  assert.equal(legalMoves(g, 0).source, 'hand');
  assert.throws(() => applyMove(g, 0, { t: 'play', cards: [C(6)] }));
  assert.throws(() => applyMove(g, 0, { t: 'blind', slot: 0 }));
  applyMove(g, 0, { t: 'play', cards: [C(5)] });
  g.turn = 0;
  assert.equal(legalMoves(g, 0).source, 'up');
  applyMove(g, 0, { t: 'play', cards: [C(6)] });
  g.turn = 0;
  assert.equal(legalMoves(g, 0).source, 'down');
  assert.throws(() => applyMove(g, 0, { t: 'blind', slot: 2 }));
  applyMove(g, 0, { t: 'blind', slot: 0 }); // un 3 sopra il 6: fallisce
  assert.deepEqual(ranks(g.players[0].hand), [5, 6, 3]);
  assert.equal(legalMoves({ ...g, turn: 0 }, 0).source, 'hand');
});

test('scoperte solo a mano finita; le uguali si uniscono alle ultime carte in mano', () => {
  const mk = (hand, deck = []) => table([{ hand, up: [C(5, 1), C(13), C(5, 2)] }, {}], { pile: [C(4)], deck });
  let g = mk([C(5), C(9)]); // resta il 9: niente scoperte
  assert.deepEqual(legalMoves(g, 0).extra, []);
  assert.throws(() => applyMove(g, 0, { t: 'play', cards: [C(5), C(5, 1)] }));
  g = mk([C(5), C(5, 3)]);
  assert.deepEqual(legalMoves(g, 0).extra, [C(5, 1), C(5, 2)]);
  assert.throws(() => applyMove(g, 0, { t: 'play', cards: [C(5, 1)] }), /mano/);
  assert.throws(() => applyMove(g, 0, { t: 'play', cards: [C(5), C(5, 1)] }), /mano/);
  applyMove(g, 0, { t: 'play', cards: [C(5), C(5, 3), C(5, 1), C(5, 2)] });
  assert.deepEqual(g.players[0].up, [null, C(13), null]); // il re resta al suo posto
  assert.deepEqual([g.players[0].hand.length, g.pile.length, g.log.at(-1).stage], [0, 5, 'up']);
  g = mk([C(5)], [C(8)]); // con il mazzo ancora presente non si può
  assert.deepEqual(legalMoves(g, 0).extra, []);
});

test('avviso quando finiscono mano e scoperte, anche dopo aver raccolto', () => {
  const g = table([{ hand: [C(5)], up: [null, C(6), null] }, {}]);
  applyMove(g, 0, { t: 'play', cards: [C(5)] });
  assert.equal(g.log.at(-1).stage, 'up');
  g.turn = 0;
  applyMove(g, 0, { t: 'play', cards: [C(6)] });
  assert.equal(g.log.at(-1).stage, 'down');
  const h = table([{ hand: [C(3)], up: [C(6), null, null] }, {}], { pile: [C(9), C(13)] });
  applyMove(h, 0, { t: 'take' });
  h.turn = 0;
  assert.throws(() => applyMove(h, 0, { t: 'play', cards: [C(6)] }));
  applyMove(h, 0, { t: 'play', cards: [C(3)] });
  assert.equal(h.log.at(-1).stage, undefined);
});

test('carta uguale appena pescata: si aggiunge finché il prossimo non gioca', () => {
  const mk = () => table([{ hand: [C(5), C(8), C(9)] }, { hand: [C(6), C(7), C(12)] }, {}], { deck: [C(4), C(11), C(5, 2), C(5, 1)] });
  let g = mk();
  applyMove(g, 0, { t: 'play', cards: [C(5)] });
  assert.deepEqual([legalMoves(g, 0).add, legalMoves(g, 1).add, g.turn], [[C(5, 1)], [], 1]);
  const turnSeq = g.turnSeq;
  applyMove(g, 0, { t: 'add' }); // pesca un altro 5 e può continuare
  assert.deepEqual(legalMoves(g, 0).add, [C(5, 2)]);
  applyMove(g, 0, { t: 'add' });
  assert.deepEqual([g.pile.length, g.turn, g.turnSeq, legalMoves(g, 0).add.length, g.players[0].hand.length], [3, 1, turnSeq, 0, 3]);
  assert.throws(() => applyMove(g, 0, { t: 'add' }));
  g = mk();
  applyMove(g, 0, { t: 'play', cards: [C(5)] });
  assert.throws(() => applyMove(g, 1, { t: 'add' }));
  applyMove(g, 1, { t: 'play', cards: [C(6)] });
  assert.throws(() => applyMove(g, 0, { t: 'add' }), /tardi/);
});

test('chi chiude con un 2 passa il turno; classifica', () => {
  const g = table([{ hand: [C(2)], down: [null, null, null] }, {}, {}, {}, {}]);
  applyMove(g, 0, { t: 'play', cards: [C(2)] });
  assert.deepEqual([g.players[0].place, g.turn, g.phase], [1, 1, 'play']);
  const h = table([{ hand: [C(5)], down: [null, null, null] }, {}]);
  applyMove(h, 0, { t: 'play', cards: [C(5)] });
  assert.deepEqual([h.phase, h.players[1].place], ['end', 2]);
});

test('mosse malformate rifiutate senza cambiare lo stato', () => {
  const g = table([{ hand: [C(5), C(6), C(7)] }, {}], { deck: [C(8)] });
  const before = JSON.stringify(g);
  for (const m of [null, 1, {}, { t: 'play' }, { t: 'play', cards: [] }, { t: 'play', cards: [C(5), C(5)] }, { t: 'play', cards: ['x'] }, { t: 'blind', slot: 0 }, { t: 'constructor' }]) {
    assert.throws(() => applyMove(g, 0, m));
  }
  assert.throws(() => applyMove(g, 99, { t: 'take' }));
  assert.equal(JSON.stringify(g), before);
});

test('la vista non contiene carte nascoste', () => {
  const g = createGame(['a', 'b', 'c']);
  const v = viewFor(g, 0);
  const seen = new Set();
  JSON.stringify(v, (k, x) => { if (k === 'up' || k === 'hand' || k === 'pile' || k === 'cards') [].concat(x).forEach((c) => seen.add(c)); return x; });
  assert.equal(v.players[1].hand, 3); // solo il numero
  assert.deepEqual(v.players[1].down, [true, true, true]);
  assert.deepEqual(Object.keys(v.players[1]).sort(), ['down', 'hand', 'name', 'place', 'ready', 'up']);
  assert.equal(v.deck, g.deck.length);
  assert.ok(!('dealt' in v));
});

test('numero di mazzi scelto, mai meno del necessario', () => {
  const cards = (n, decks) => { const g = createGame(Array(n).fill('x'), { decks }); return g.deck.length + n * 9; };
  assert.deepEqual([cards(2, 3), cards(5, 1), cards(6, 1), cards(12, 1), cards(3), cards(2, 99)], [156, 52, 104, 156, 52, 312]);
  assert.equal(minDecks(5), 1);
});

test('i bot fanno solo mosse valide, tengono scoperte le carte migliori e finiscono la partita', () => {
  for (let n = 2; n <= 12; n++) {
    for (let k = 0; k < 60; k++) {
      const g = createGame(Array(n).fill('x'), { decks: 1 + (k % 4) });
      for (let i = 0; i < n; i++) {
        for (let m; (m = botMove(viewFor(g, i)));) { applyMove(g, i, m); if (g.phase !== 'swap') break; }
      }
      assert.equal(g.phase, 'play');
      let moves = 0;
      while (g.phase === 'play') {
        assert.ok(++moves < 20000);
        const i = g.chain ? g.chain.p : g.turn;
        applyMove(g, i, botMove(viewFor(g, i)));
      }
    }
  }
});

test('partite casuali da 2 a 12 giocatori', () => {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  let longest = 0;
  for (let n = 2; n <= 12; n++) {
    for (let k = 0; k < 300; k++) {
      const g = createGame(Array.from({ length: n }, (_, i) => 'P' + i));
      const total = decksFor(n) * 52;
      g.players.forEach((_, i) => applyMove(g, i, { t: 'ready' }));
      let moves = 0;
      while (g.phase === 'play') {
        assert.ok(++moves < 50000, 'partita senza fine');
        const i = g.turn;
        const l = legalMoves(g, i);
        let m;
        if (k % 2) m = autoMove(g, i);
        else if (l.source === 'down') m = { t: 'blind', slot: pick(l.slots) };
        else if (l.take) m = { t: l.risk && Math.random() < 0.5 ? 'risk' : 'take' };
        else {
          const r = rank(pick(l.cards));
          const same = [...l.cards, ...l.extra].filter((c) => rank(c) === r);
          m = { t: 'play', cards: Math.random() < 0.5 ? same : [same[0]] };
        }
        applyMove(g, i, m);
        if (g.chain && Math.random() < 0.5) applyMove(g, g.chain.p, { t: 'add' });
        const all = [...g.deck, ...g.pile, ...g.burned, ...g.players.flatMap((p) => [...p.hand, ...[...p.up, ...p.down].filter((c) => c !== null)])];
        assert.equal(all.length, total);
        if (moves % 25 === 0) assert.equal(new Set(all).size, total);
      }
      longest = Math.max(longest, moves);
      const places = g.players.map((p) => p.place).filter(Boolean).sort();
      assert.deepEqual(places, n === 2 ? [1, 2] : [1, 2, 3]);
    }
  }
  console.log('partita più lunga:', longest, 'mosse');
});
