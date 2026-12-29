// Giocatore automatico. Riceve solo la sua vista (viewFor), quindi non può sbirciare le carte altrui.
import { rank, MAX_PLAYERS } from './engine.js';

export const BOT_NAMES = ['Settebello', 'Fante', 'Regina', 'Briscola', 'Matta', 'Primiera', 'Mazziere', 'Scopa', 'Tressette', 'Picche', 'Bazza'];
export const MAX_BOTS = MAX_PLAYERS - 1;

const power = (r) => r === 2 || r === 10;
const worth = (c) => (power(rank(c)) ? 15 : rank(c));

export function botMove(v, random = Math.random) {
  const me = v.players[v.me];
  if (v.phase === 'swap') {
    if (me.ready) return null;
    // Tiene scoperte le carte migliori, che servono nel finale.
    const up = me.up.reduce((a, b) => (worth(b) < worth(a) ? b : a));
    const hand = v.hand.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    return worth(hand) > worth(up) ? { t: 'swap', up, hand } : { t: 'ready' };
  }
  const { legal } = v;
  if (legal.add.length) return { t: 'add' };
  if (!legal.source) return null;
  if (legal.source === 'down') return { t: 'blind', slot: legal.slots[Math.floor(random() * legal.slots.length)] };
  if (legal.take) {
    const top = rank(v.pile[v.pile.length - 1]);
    let good = 2; // il 2 e il 10 vanno sempre bene
    for (let r = Math.max(3, top); r <= 14; r++) if (r !== 10) good++;
    return { t: legal.risk && good / 13 > 0.3 ? 'risk' : 'take' };
  }
  const ranks = [...new Set(legal.cards.map(rank))].sort((a, b) => a - b);
  const plain = ranks.filter((r) => !power(r));
  let r = plain[0];
  if (ranks.includes(10) && (v.pileCount >= 8 || !plain.length)) r = 10;
  else if (!plain.length) r = 2;
  const same = legal.cards.filter((c) => rank(c) === r);
  // Finché c'è il mazzo conviene non sprecare insieme le carte forti.
  const cards = v.deck && (power(r) || r >= 13) ? same.slice(0, 1) : same;
  return { t: 'play', cards: cards.length === v.hand.length ? [...cards, ...legal.extra] : cards };
}
