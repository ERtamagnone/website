// Classifica generale: ogni telefono ricorda le partite finite a cui ha partecipato.
import { store } from './net.js';

const MAX_GAMES = 1000;
const list = () => { const v = store.get('scores'); return Array.isArray(v) ? v : []; };

/** 3 punti al primo, 2 al secondo, 1 al terzo. Chi arriva ultimo non prende punti. */
export const pointsFor = (place, players) => (!place || place >= players ? 0 : 4 - place);

/** Contano solo le partite con almeno due persone: quelle da soli contro i bot no. */
export const counts = (view) => view.players.filter((p) => !p.bot).length > 1;

export function record(view) {
  if (!view.id || view.phase !== 'end' || !counts(view)) return;
  const games = list();
  if (games.some((g) => g.id === view.id)) return;
  games.push({ id: view.id, at: Date.now(), players: view.players.map((p) => [p.name, p.place, !!p.bot]) });
  store.set('scores', games.slice(-MAX_GAMES));
}

export function standings() {
  const rows = new Map();
  for (const g of list()) {
    for (const [name, place, bot] of g.players) {
      if (bot) continue;
      const key = name.toLowerCase();
      const row = rows.get(key) || { key, games: 0, wins: 0, points: 0 };
      row.name = name;
      row.games++;
      if (place === 1) row.wins++;
      row.points += pointsFor(place, g.players.length);
      rows.set(key, row);
    }
  }
  const sorted = [...rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.games - b.games || a.name.localeCompare(b.name));
  sorted.forEach((r, i) => {
    const prev = sorted[i - 1];
    r.pos = prev && prev.points === r.points && prev.wins === r.wins && prev.games === r.games ? prev.pos : i + 1;
  });
  return sorted;
}

export const clearScores = () => store.del('scores');
