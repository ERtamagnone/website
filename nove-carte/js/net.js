// Stanze online via PeerJS. Il telefono di chi crea la stanza (Host) fa da arbitro:
// tiene lo stato, controlla le mosse e manda a ciascuno solo ciò che può vedere.
import { createGame, applyMove, autoMove, viewFor, MoveError, MAX_PLAYERS, MIN_PLAYERS } from './engine.js';

const VERSION = 1; // da aumentare se cambiano i messaggi o le regole
const PREFIX = 'nove-carte-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // senza I e O, facili da confondere
const PING_MS = 4000;
const DEAD_MS = 13000;
const AUTO_MS = 1100;

export const CODE_LENGTH = 5;
export const cleanCode = (s) => String(s).toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH);
export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);

const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
const newCode = () => [...randomBytes(CODE_LENGTH)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
const newToken = () => [...randomBytes(16)].map((b) => b.toString(16).padStart(2, '0')).join('');

export const store = {
  get(key) { try { return JSON.parse(localStorage.getItem('nc.' + key)); } catch { return null; } },
  set(key, v) { try { localStorage.setItem('nc.' + key, JSON.stringify(v)); } catch { /* memoria piena o bloccata */ } },
  del(key) { try { localStorage.removeItem('nc.' + key); } catch { /* idem */ } },
};

// 'nc.peer' in localStorage serve solo ai test, per usare un server PeerJS locale.
const makePeer = (id) => {
  const options = { debug: 0, ...(store.get('peer') || {}) };
  return id ? new window.Peer(id, options) : new window.Peer(options);
};

const send = (conn, msg) => { try { if (conn?.open) conn.send(msg); } catch { /* si riconnetterà */ } };

export class Host {
  /** on.state(snapshot), on.link(ok), on.error(testo), on.fatal(testo) */
  constructor(on, { name, saved } = {}) {
    this.on = on;
    this.conns = new Map(); // id giocatore -> connessione
    this.closed = false;
    if (saved) {
      this.code = saved.code;
      this.members = saved.members.map((m) => ({ ...m, online: m.id === 0 }));
      this.game = saved.game;
      this.seats = saved.seats;
      this.nextId = saved.nextId;
    } else {
      this.code = newCode();
      this.members = [{ id: 0, token: null, name: cleanName(name) || 'Giocatore', online: true, auto: false }];
      this.game = null;
      this.seats = [];
      this.nextId = 1;
    }
    this.resuming = !!saved;
    this.since = Date.now();
    this.open();
    this.timer = setInterval(() => this.heartbeat(), PING_MS);
    queueMicrotask(() => this.changed());
  }

  open() {
    if (this.closed) return;
    const peer = this.peer = makePeer(PREFIX + this.code);
    const current = () => this.peer === peer && !this.closed;
    peer.on('open', () => { if (current()) { this.resuming = true; this.on.link(true); } });
    peer.on('connection', (conn) => this.accept(conn));
    peer.on('disconnected', () => { if (current()) { this.on.link(false); this.retry(); } });
    peer.on('error', (e) => {
      if (!current()) return;
      if (e.type === 'browser-incompatible') return this.on.fatal('Questo browser non permette il gioco online. Prova con Chrome o Safari aggiornati.');
      if (e.type === 'unavailable-id' && !this.resuming) { // codice già usato da altri
        this.code = newCode();
        this.changed();
      }
      if (['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        this.on.link(false);
        this.retry();
      }
    });
  }

  retry(delay = 2500) {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (this.closed || (this.peer.open && !this.peer.disconnected)) return;
      // Con peer ancora vivo le connessioni già aperte restano in piedi.
      if (!this.peer.destroyed && this.peer.disconnected) {
        try { this.peer.reconnect(); this.retry(8000); return; } catch { /* ricrea sotto */ }
      }
      const old = this.peer;
      this.open();
      old.destroy();
      this.retry(12000);
    }, delay);
  }

  wake() { if (this.peer.disconnected || this.peer.destroyed) this.retry(0); }

  accept(conn) {
    conn.on('data', (msg) => {
      conn.seen = Date.now();
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'hello') this.hello(conn, msg);
      else if (msg.t === 'move') this.move(conn.member, msg.move, msg.seq, conn);
      else if (msg.t === 'bye') this.leave(conn);
    });
    const drop = () => {
      const m = conn.member;
      if (m === undefined || this.conns.get(m) !== conn) return;
      this.conns.delete(m);
      const member = this.member(m);
      if (member) { member.online = false; this.changed(); }
    };
    conn.drop = drop;
    conn.on('close', drop);
    conn.on('error', drop);
  }

  member(id) { return this.members.find((m) => m.id === id); }

  hello(conn, msg) {
    if (this.closed || conn.member !== undefined) return;
    const refuse = (text) => { send(conn, { t: 'refused', text }); setTimeout(() => conn.close(), 800); };
    if (msg.v !== VERSION) return refuse('Versione diversa dal creatore della stanza. Chiudete e riaprite l’app su tutti i telefoni.');
    if (typeof msg.token !== 'string' || msg.token.length !== 32) return refuse('Collegamento non valido.');
    let m = this.members.find((x) => x.token === msg.token);
    if (!m) {
      if (this.game) return refuse('La partita è già iniziata. Potrai entrare alla prossima.');
      if (this.members.length >= MAX_PLAYERS) return refuse('La stanza è piena: massimo 12 giocatori.');
      m = { id: this.nextId++, token: msg.token, name: this.uniqueName(msg.name), online: true, auto: false };
      this.members.push(m);
    }
    const old = this.conns.get(m.id);
    if (old && old !== conn) { send(old, { t: 'refused', text: 'Ti sei collegato da un’altra finestra.' }); setTimeout(() => old.close(), 800); }
    conn.member = m.id;
    conn.seen = Date.now();
    this.conns.set(m.id, conn);
    m.online = true;
    m.auto = false;
    this.changed();
  }

  uniqueName(raw) {
    const base = cleanName(raw) || 'Giocatore';
    let name = base;
    for (let i = 2; this.members.some((m) => m.name.toLowerCase() === name.toLowerCase()); i++) name = `${base.slice(0, 11)} ${i}`;
    return name;
  }

  leave(conn) {
    const id = conn.member;
    if (id === undefined || this.conns.get(id) !== conn) return;
    this.conns.delete(id);
    const m = this.member(id);
    if (!m) return;
    if (this.game) { m.online = false; m.auto = true; } else this.members = this.members.filter((x) => x !== m);
    this.changed();
  }

  /** Toglie dalla stanza d'attesa. */
  kick(id) {
    if (this.game || id === 0) return;
    const conn = this.conns.get(id);
    this.conns.delete(id);
    this.members = this.members.filter((m) => m.id !== id);
    if (conn) { send(conn, { t: 'refused', text: 'Chi ha creato la stanza ti ha tolto dal tavolo.' }); setTimeout(() => conn.close(), 800); }
    this.changed();
  }

  start() {
    const ready = this.members.filter((m) => m.online);
    if (this.game || ready.length < MIN_PLAYERS) return;
    this.members = ready;
    this.members.forEach((m) => { m.auto = false; });
    this.seats = ready.map((m) => m.id);
    this.game = createGame(ready.map((m) => m.name));
    this.changed();
  }

  backToLobby() {
    if (this.game?.phase !== 'end') return;
    this.game = null;
    this.seats = [];
    this.members = this.members.filter((m) => m.online);
    this.changed();
  }

  setAuto(seat) {
    const m = this.member(this.seats[seat]);
    if (m && !m.online) { m.auto = true; this.changed(); }
  }

  move(id, move, seq, conn) {
    const seat = this.seats.indexOf(id);
    if (!this.game || seat < 0) return;
    if (this.game.phase === 'play' && seq !== this.game.seq) return; // doppio tocco o vista vecchia
    try {
      applyMove(this.game, seat, move);
    } catch (e) {
      if (!(e instanceof MoveError)) throw e;
      if (conn) send(conn, { t: 'error', text: e.message }); else this.on.error(e.message);
      return;
    }
    this.changed();
  }

  play(move, seq) { this.move(0, move, seq); }

  scheduleAuto() {
    clearTimeout(this.autoTimer);
    const g = this.game;
    if (!g || g.phase === 'end') return;
    const seat = this.seats.findIndex((id, i) => this.member(id)?.auto && (g.phase === 'swap' ? !g.players[i].ready : g.turn === i));
    if (seat < 0) return;
    this.autoTimer = setTimeout(() => {
      const move = this.member(this.seats[seat])?.auto && autoMove(g, seat);
      if (move && g === this.game) { applyMove(g, seat, move); this.changed(); }
    }, AUTO_MS);
  }

  snapshot(id) {
    const base = { code: this.code, host: id === 0 };
    if (!this.game) {
      return { ...base, stage: 'lobby', you: id, members: this.members.map(({ id: mid, name, online }) => ({ id: mid, name, online })) };
    }
    const view = viewFor(this.game, this.seats.indexOf(id));
    view.players.forEach((p, i) => {
      const m = this.member(this.seats[i]);
      p.online = !!m?.online;
      p.auto = !!m?.auto;
      p.isHost = this.seats[i] === 0;
    });
    return { ...base, stage: 'game', view };
  }

  changed() {
    if (this.closed) return;
    const { code, members, game, seats, nextId } = this;
    store.set('host', { code, members, game, seats, nextId, at: Date.now() });
    for (const [id, conn] of this.conns) send(conn, { t: 'state', state: this.snapshot(id) });
    this.on.state(this.snapshot(0));
    this.scheduleAuto();
  }

  heartbeat() {
    const now = Date.now();
    // Dopo una sospensione del telefono i "seen" sono vecchi: si riparte da zero.
    if (now - this.since > PING_MS * 2) for (const c of this.conns.values()) c.seen = now;
    this.since = now;
    for (const conn of [...this.conns.values()]) {
      if (now - conn.seen > DEAD_MS) { conn.drop(); conn.close(); } else send(conn, { t: 'ping' });
    }
  }

  close() {
    for (const conn of this.conns.values()) send(conn, { t: 'refused', text: 'Chi ha creato la stanza l’ha chiusa.' });
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.retryTimer);
    clearTimeout(this.autoTimer);
    store.del('host');
    const peer = this.peer;
    setTimeout(() => peer.destroy(), 600);
  }
}

export class Guest {
  constructor(on, { code, name }) {
    this.on = on;
    this.code = code;
    this.name = name;
    this.closed = false;
    this.joined = false;
    this.failures = 0;
    const saved = store.get('guest');
    this.token = saved?.code === code && saved.token ? saved.token : newToken();
    store.set('guest', { code, token: this.token, name, at: Date.now() });
    this.connect();
    this.timer = setInterval(() => this.heartbeat(), PING_MS);
  }

  connect() {
    if (this.closed) return;
    clearTimeout(this.retryTimer);
    this.peer?.destroy();
    this.started = Date.now();
    this.conn = null;
    const peer = this.peer = makePeer();
    const current = () => this.peer === peer && !this.closed;
    peer.on('open', () => {
      if (!current()) return;
      const conn = this.conn = peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
      conn.on('open', () => {
        if (!current()) return;
        this.seen = Date.now();
        send(conn, { t: 'hello', v: VERSION, token: this.token, name: this.name });
      });
      conn.on('data', (msg) => { if (current()) this.receive(msg); });
      conn.on('close', () => { if (current()) this.lost('closed'); });
      conn.on('error', () => { if (current()) this.lost('blocked'); });
    });
    peer.on('error', (e) => {
      if (!current()) return;
      if (e.type === 'browser-incompatible') { this.stop(); this.on.fatal('Questo browser non permette il gioco online. Prova con Chrome o Safari aggiornati.'); return; }
      if (this.linked && e.type !== 'peer-unavailable') return; // la connessione diretta regge anche senza server
      this.lost(e.type === 'peer-unavailable' ? 'missing' : e.type === 'webrtc' ? 'blocked' : 'server');
    });
  }

  receive(msg) {
    this.seen = Date.now();
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'state') {
      this.linked = true;
      this.joined = true;
      this.failures = 0;
      this.on.link(true);
      this.on.state(msg.state);
    } else if (msg.t === 'error') this.on.error(String(msg.text));
    else if (msg.t === 'refused') { this.stop(); this.on.fatal(String(msg.text)); }
  }

  /** why: missing (stanza non trovata), blocked (rete), server, closed */
  lost(why) {
    this.linked = false;
    this.failures++;
    this.on.link(false, { why, failures: this.failures, joined: this.joined });
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.connect(), this.failures < 3 ? 1500 : 3500);
  }

  heartbeat() {
    if (this.linked) {
      send(this.conn, { t: 'ping' });
      if (Date.now() - this.seen > DEAD_MS) this.lost('closed');
    } else if (Date.now() - this.started > 16000) this.lost('blocked');
  }

  wake() { if (!this.linked || Date.now() - this.seen > PING_MS * 2) this.connect(); }

  play(move, seq) {
    if (this.linked) send(this.conn, { t: 'move', move, seq });
    else this.on.error('Non sei collegato: sto riprovando.');
  }

  stop() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.retryTimer);
    store.del('guest');
    const peer = this.peer;
    setTimeout(() => peer?.destroy(), 600);
  }

  close() { send(this.conn, { t: 'bye' }); this.stop(); }
}
