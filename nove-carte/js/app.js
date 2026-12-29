import { Host, Guest, store, cleanCode, cleanName, CODE_LENGTH } from './net.js';
import { h, renderHome, renderLobby, renderTable, renderEnd, renderWaiting, resetTable, rulesContent, standingsTable, hideBanner, closeQr, colorHelp } from './ui.js';
import { startScan } from './scan.js';
import { stopFx } from './fx.js';
import { play as sound } from './sound.js';
import { record, standings, clearScores } from './scores.js';

const root = document.getElementById('app');
const dialog = document.getElementById('dialog');
const linkBox = document.getElementById('link-status');
const toastBox = document.getElementById('toast');
const RESUME_MS = 6 * 60 * 60 * 1000;

let session = null; // Host o Guest
let state = null;
let installEvent = null;
let wakeLock = null;
let wasMyTurn = false;
let lastCard = false; // l'ultima giocata è ancora in mostra
let endTimer;
const CONNECTING = 'Mi collego ai server…';
let serverText = CONNECTING; // mostrato in attesa: aiuta a capire cosa non va

/* ---------- Avvisi e finestre ---------- */

let toastTimer;
function toast(text) {
  toastBox.textContent = text;
  toastBox.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('show'), 2600);
}

function openDialog(content, buttons = []) {
  const close = () => dialog.close();
  dialog.replaceChildren(...content, h('div.stack', {},
    buttons.map(([text, cls, fn]) => h('button.btn', { type: 'button', class: cls, onclick: () => { close(); fn?.(); } }, text))));
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

const rules = () => openDialog(rulesContent(), [['Ho capito', 'main']]);

function showLink(ok, info) {
  if (ok) { linkBox.hidden = true; return; }
  let title = 'Collegamento perso, riprovo…';
  let help = '';
  if (!info) help = 'Controlla la connessione a internet.'; // telefono che fa da banco
  else if (info.why === 'missing') {
    title = info.joined ? 'Il telefono che fa da banco non risponde' : 'Stanza non trovata, riprovo…';
    help = info.joined ? 'La partita riprende quando chi ha creato la stanza riapre l’app.' : 'Controlla il codice. Chi ha creato la stanza deve tenere l’app aperta.';
  } else {
    title = 'Nessun server raggiungibile, riprovo…';
    help = 'Controlla internet, oppure passa da Wi-Fi a rete mobile o viceversa.';
  }
  linkBox.replaceChildren(h('p', {}, title), ...(help ? [h('p', {}, help)] : []));
  linkBox.hidden = false;
}

/* ---------- Stanza ---------- */

const events = {
  state(s) {
    const started = s.stage === 'game' && state?.stage !== 'game';
    if (started) resetTable();
    if (s.stage === 'game' && s.view.phase === 'end') {
      record(s.view);
      // Prima si vede l'ultima carta sul tavolo, poi la premiazione.
      if (state?.stage === 'game' && state.view.phase === 'play') { lastCard = true; endTimer = setTimeout(() => { lastCard = false; draw(); }, 1500); }
    } else { clearTimeout(endTimer); lastCard = false; }
    state = s;
    draw();
    const mine = s.stage === 'game' && s.view.phase === 'play' && (s.view.turn === s.view.me || s.view.legal.add.length > 0);
    if (mine && !wasMyTurn) { navigator.vibrate?.(60); sound('turn', 520); } // dopo il suono della carta
    wasMyTurn = mine;
    keepAwake();
  },
  link: showLink,
  servers(n, total) {
    serverText = `Server collegati: ${n} su ${total}`;
    const el = document.getElementById('servers');
    if (el) el.textContent = serverText;
  },
  error: toast,
  fatal(text) { end(); openDialog([h('h2', {}, 'Sei fuori dalla stanza'), h('p', {}, text)], [['Va bene', 'main']]); },
};

function end() {
  session?.close?.();
  session = null;
  state = null;
  clearTimeout(endTimer);
  lastCard = false;
  stopFx();
  hideBanner();
  closeQr();
  serverText = CONNECTING;
  linkBox.hidden = true;
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
  history.replaceState(null, '', location.pathname);
  draw();
}

function saveName(raw) {
  const name = cleanName(raw);
  if (!name) { toast('Scrivi il tuo nome'); document.getElementById('name')?.focus(); return null; }
  store.set('name', name);
  return name;
}

const act = {
  create(rawName) {
    const name = saveName(rawName);
    if (!name) return;
    store.del('guest');
    session = new Host(events, { name });
  },
  solo(rawName) {
    const name = saveName(rawName);
    if (!name) return;
    store.del('guest');
    session = new Host(events, { name, solo: true });
  },
  bots(n) { session.setBots(n); },
  decks(n) { session.setDecks(n); },
  join(rawName, rawCode) {
    const name = saveName(rawName);
    if (!name) return;
    const code = cleanCode(rawCode);
    if (code.length !== CODE_LENGTH) { toast('Il codice ha 5 lettere'); document.getElementById('code')?.focus(); return; }
    session = new Guest(events, { code, name });
    renderWaiting(root, `Entro nella stanza ${code}…`, serverText, end);
  },
  scan(rawName) {
    const video = h('video', { muted: true, playsinline: true, 'aria-label': 'Immagine della fotocamera' });
    video.muted = true; // iPhone avvia il video da solo soltanto se è muto
    const note = h('p', { role: 'status' }, 'Punta il QR sul telefono di chi ha creato la stanza.');
    openDialog([h('h2', {}, 'Inquadra il QR'), h('div.camera', {}, video, h('span.frame', { 'aria-hidden': 'true' })), note], [['Chiudi', '']]);
    const stop = startScan(video, {
      onCode(code) {
        dialog.close();
        navigator.vibrate?.(40);
        if (cleanName(rawName)) { act.join(rawName, code); return; }
        document.getElementById('code').value = code;
        toast('Codice letto! Scrivi il tuo nome e tocca Entra');
        document.getElementById('name').focus();
      },
      onOther() { note.textContent = 'Questo QR non è di una stanza di Nove carte.'; },
      onError(text) { video.parentElement.hidden = true; note.textContent = text; },
    });
    dialog.addEventListener('close', stop, { once: true });
  },
  play(move) { session?.play(move, state.view.seq); },
  auto(seat) { session.setAuto(seat); },
  start() { session.start(); },
  kick(id) { session.kick(id); },
  again() { session.backToLobby(); },
  rules,
  colors() { openDialog([h('h2', {}, 'I colori sembrano sbagliati?'), ...colorHelp()], [['Ho capito', 'main']]); },
  scores() {
    const rows = standings();
    openDialog([h('h2', {}, 'Classifica generale'), standingsTable(rows)], [['Chiudi', 'main'], ...(rows.length ? [['Azzera', '', act.clearScores]] : [])]);
  },
  clearScores() {
    openDialog([h('h2', {}, 'Azzerare la classifica?'), h('p', {}, 'Si cancellano i risultati salvati su questo telefono. Non si può annullare.')], [['Azzera', 'danger', clearScores], ['Annulla', '']]);
  },
  leave() {
    if (state.solo && (state.stage === 'lobby' || state.view.phase === 'end')) { end(); return; }
    const text = state.solo ? 'La partita contro i bot si interrompe.' : state.host ? 'Se esci la stanza si chiude per tutti.' : state.stage === 'game' && state.view.phase !== 'end' ? 'Il telefono giocherà da solo al tuo posto.' : 'Potrai rientrare con lo stesso codice.';
    openDialog([h('h2', {}, 'Vuoi uscire?'), h('p', {}, text)], [['Esci', 'danger', end], ['Resta', '']]);
  },
  async share() {
    const url = roomUrl();
    const data = { title: 'Nove carte', text: `Giochi a Nove carte? Codice stanza: ${state.code}`, url };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(url); toast('Link copiato'); }
    } catch (e) {
      if (e.name !== 'AbortError') openDialog([h('h2', {}, 'Link della stanza'), h('p', { style: { 'overflow-wrap': 'anywhere' } }, url)], [['Chiudi', 'main']]);
    }
  },
  async install() {
    if (installEvent) {
      installEvent.prompt();
      const { outcome } = await installEvent.userChoice;
      installEvent = null;
      if (outcome === 'accepted') draw();
      return;
    }
    const step = (...items) => h('ol', {}, items.map((t) => h('li', {}, t)));
    openDialog([h('h2', {}, 'Installa Nove carte'),
      h('h3', {}, 'iPhone e iPad'), step('Apri questa pagina in Safari.', 'Tocca Condividi (il quadrato con la freccia in su).', 'Scegli “Aggiungi alla schermata Home”.'),
      h('h3', {}, 'Android'), step('Apri questa pagina in Chrome.', 'Tocca i tre puntini in alto.', 'Scegli “Installa app” o “Aggiungi a schermata Home”.')],
    [['Ho capito', 'main']]);
  },
};

const roomUrl = () => `${location.origin}${location.pathname}#${state.code}`;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const hashCode = () => { const c = cleanCode(location.hash); return c.length === CODE_LENGTH ? c : ''; };

function draw() {
  if (!session) renderHome(root, { name: store.get('name') || '', code: hashCode(), install: !installed(), act });
  else if (!state) return;
  else if (state.stage === 'lobby') { stopFx(); renderLobby(root, state, { url: roomUrl(), serverText, act }); }
  else if (state.view.phase === 'end' && !lastCard) { hideBanner(); renderEnd(root, state, { rows: standings(), act }); }
  else renderTable(root, state, act);
}

/* ---------- Telefono ---------- */

async function keepAwake() {
  if (state?.stage !== 'game' || document.hidden || wakeLock || !navigator.wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch { wakeLock = null; }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (dialog.querySelector('video')) dialog.close(); return; } // spegne la fotocamera
  session?.wake();
  keepAwake();
});
window.addEventListener('online', () => session?.wake());
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
window.addEventListener('appinstalled', () => { installEvent = null; if (!session) draw(); });
window.addEventListener('hashchange', () => { if (!session) draw(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- Avvio: riprende la stanza se l'app era stata chiusa o ricaricata ---------- */

const recent = (s) => s && Date.now() - s.at < RESUME_MS && (!hashCode() || hashCode() === s.code);
const savedHost = store.get('host');
const savedGuest = store.get('guest');
if (recent(savedHost)) session = new Host(events, { saved: savedHost });
else if (recent(savedGuest)) act.join(savedGuest.name, savedGuest.code);
else draw();
