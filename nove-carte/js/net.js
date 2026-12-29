// Stanze online. I messaggi passano dai server di relay.js, cifrati per ogni giocatore. Il telefono di chi crea la stanza (Host) fa da arbitro:
// tiene lo stato, controlla le mosse e manda a ciascuno solo ciò che può vedere.
import { createGame, applyMove, autoMove, viewFor, MoveError, MAX_PLAYERS, MIN_PLAYERS, MAX_DECKS, decksFor, minDecks } from './engine.js';
import { botMove, BOT_NAMES } from './bot.js';
import { Relay, SERVERS, makeKeys, sharedKey, seal, unseal, topicFor } from './relay.js';

const VERSION = 5; // da aumentare se cambiano i messaggi o le regole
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

// 'nc.servers' in localStorage serve solo ai test, per usare server locali.
const servers = () => store.get('servers') || SERVERS;

/** Canale cifrato verso un altro telefono. I messaggi sono numerati per scartare i doppioni. */
class Channel {
  constructor(relay, from, to, key) {
    Object.assign(this, { relay, from, to, key, sent: 0, got: new Set(), queue: Promise.resolve() });
  }

  send(msg) {
    const n = ++this.sent;
    this.queue = this.queue.then(async () => {
      this.relay.publish(this.to, JSON.stringify({ k: 'data', f: this.from, d: await seal(this.key, { n, m: msg }) }));
    }).catch(() => { /* si recupera con il prossimo ping */ });
  }

  /** Restituisce il messaggio, oppure null se è un doppione o non è leggibile. */
  async open(d) {
    let box;
    try { box = await unseal(this.key, d); } catch { return null; }
    if (!Number.isInteger(box?.n) || this.got.has(box.n)) return null;
    this.got.add(box.n);
    if (this.got.size > 200) this.got.delete(this.got.values().next().value);
    return box.m && typeof box.m === 'object' ? box.m : null;
  }
}

const parse = (text) => {
  try { const m = JSON.parse(text); return m && typeof m === 'object' ? m : null; } catch { return null; }
};
const ID = /^[0-9a-f]{32}$/;

export class Host {
  /** on.state(snapshot), on.link(ok, info), on.servers(collegati, totale), on.error(testo), on.fatal(testo) */
  constructor(on, { name, saved, solo = false } = {}) {
    this.on = on;
    this.conns = new Map(); // id giocatore -> canale
    this.guests = new Map(); // id telefono -> promessa del canale
    this.rev = 0;
    this.closed = false;
    if (saved) {
      this.code = saved.code;
      this.members = saved.members.map((m) => ({ ...m, online: m.id === 0 || !!m.bot }));
      this.decks = saved.decks || null;
      this.solo = !!saved.solo;
      this.game = saved.game;
      this.seats = saved.seats;
      this.nextId = saved.nextId;
    } else {
      this.solo = solo;   // da soli contro i bot: niente rete
      this.decks = null;  // null: numero consigliato
      this.code = solo ? '' : newCode();
      this.members = [{ id: 0, token: null, name: cleanName(name) || 'Giocatore', online: true, auto: false }];
      this.game = null;
      this.seats = [];
      this.nextId = 1;
    }
    this.since = Date.now();
    if (!this.solo) this.open().catch(() => on.fatal('Questo browser non permette il gioco online. Prova con Chrome o Safari aggiornati.'));
    this.timer = setInterval(() => this.heartbeat(), PING_MS);
    if (!saved && solo) this.addBots(3);
    queueMicrotask(() => this.changed());
  }

  async open() {
    [this.topic, this.keys] = await Promise.all([topicFor(this.code), makeKeys()]);
    if (this.closed) return;
    this.relay = new Relay(servers(), this.topic, {
      onMessage: (text) => this.receive(text),
      onStatus: (n) => { this.on.servers(n, this.relay.total); this.on.link(n > 0); },
    });
    this.slowTimer = setTimeout(() => { if (!this.closed && !this.relay.count) this.on.link(false); }, 6000);
  }

  wake() { this.relay?.wake(); }

  async receive(text) {
    const msg = parse(text);
    if (this.closed || !msg || !ID.test(msg.f)) return;
    const to = `${this.topic}/${msg.f}`;
    if (msg.k === 'knock' && typeof msg.pub === 'string') {
      if (!this.guests.has(msg.f)) {
        if (this.guests.size >= 60) this.forgetOldest();
        const channel = sharedKey(this.keys, msg.pub).then((key) => Object.assign(new Channel(this.relay, 'host', to, key), { seen: Date.now() }));
        this.guests.set(msg.f, channel);
        channel.catch(() => this.guests.delete(msg.f));
      }
      this.relay.publish(to, JSON.stringify({ k: 'welcome', pub: this.keys.public }));
    } else if (msg.k === 'data') {
      const pending = this.guests.get(msg.f);
      // Il banco è stato ricaricato: il telefono deve ripresentarsi.
      if (!pending) { this.relay.publish(to, JSON.stringify({ k: 'reset' })); return; }
      const conn = await pending.catch(() => null);
      const m = conn && await conn.open(msg.d);
      if (!m || this.closed) return;
      conn.seen = Date.now();
      if (m.t === 'hello') this.hello(conn, m);
      else if (m.t === 'move') this.move(conn.member, m.move, m.seq, conn);
      else if (m.t === 'bye') this.leave(conn);
      else if (m.t === 'ping') this.pinged(conn, m);
    }
  }

  forgetOldest() {
    const active = new Set(this.conns.values());
    for (const [id, pending] of this.guests) {
      pending.then((c) => { if (!active.has(c)) this.guests.delete(id); }, () => {});
    }
  }

  pinged(conn, msg) {
    const m = this.member(conn.member);
    if (!m) return;
    if (!this.conns.has(m.id)) { this.conns.set(m.id, conn); m.online = true; m.auto = false; this.changed(); return; }
    if (this.conns.get(m.id) !== conn) return;
    conn.send({ t: 'pong' });
    if (msg.rev !== this.rev) this.sendState(m.id, conn); // un aggiornamento si era perso
  }

  drop(id) {
    this.conns.delete(id);
    const m = this.member(id);
    if (m) { m.online = false; this.changed(); }
  }

  member(id) { return this.members.find((m) => m.id === id); }

  hello(conn, msg) {
    if (conn.member !== undefined) { if (this.conns.get(conn.member) === conn) this.sendState(conn.member, conn); return; }
    const refuse = (text) => conn.send({ t: 'refused', text });
    if (msg.v !== VERSION) return refuse('Versione diversa dal creatore della stanza. Chiudete e riaprite l’app su tutti i telefoni.');
    if (typeof msg.token !== 'string' || msg.token.length !== 32) return refuse('Collegamento non valido.');
    let m = this.members.find((x) => x.token === msg.token);
    if (!m) {
      if (this.game) return refuse('La partita è già iniziata. Potrai entrare alla prossima.');
      if (this.members.length >= MAX_PLAYERS) this.removeBot(); // un amico prende il posto di un bot
      if (this.members.length >= MAX_PLAYERS) return refuse('La stanza è piena: massimo 12 giocatori.');
      m = { id: this.nextId++, token: msg.token, name: this.uniqueName(msg.name), online: true, auto: false };
      this.members.push(m);
    }
    const old = this.conns.get(m.id);
    if (old && old !== conn) { old.member = undefined; old.send({ t: 'refused', text: 'Ti sei collegato da un’altra finestra.' }); }
    conn.member = m.id;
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
    conn.member = undefined;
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
    conn?.send({ t: 'refused', text: 'Chi ha creato la stanza ti ha tolto dal tavolo.' });
    this.changed();
  }

  addBots(count) {
    for (let i = 0; i < count && this.members.length < MAX_PLAYERS; i++) {
      const free = BOT_NAMES.find((n) => !this.members.some((m) => m.name === n));
      this.members.push({ id: this.nextId++, token: null, name: free || this.uniqueName('Bot'), online: true, auto: false, bot: true });
    }
  }

  removeBot() {
    const i = this.members.findLastIndex((m) => m.bot);
    if (i >= 0) this.members.splice(i, 1);
  }

  setBots(count) {
    if (this.game) return;
    const now = this.members.filter((m) => m.bot).length;
    if (count > now) this.addBots(count - now);
    for (let i = now; i > Math.max(0, count); i--) this.removeBot();
    this.changed();
  }

  setDecks(count) {
    if (this.game) return;
    const n = this.members.length;
    const value = Math.min(MAX_DECKS, Math.max(minDecks(n), count));
    this.decks = value === decksFor(n) ? null : value;
    this.changed();
  }

  start() {
    const ready = this.members.filter((m) => m.online);
    if (this.game || ready.length < MIN_PLAYERS) return;
    this.members = ready;
    this.members.forEach((m) => { m.auto = false; });
    this.seats = ready.map((m) => m.id);
    this.game = createGame(ready.map((m) => m.name), { decks: this.decks });
    this.changed();
  }

  backToLobby() {
    if (this.game?.phase !== 'end') return;
    this.game = null;
    this.seats = [];
    this.members = this.members.filter((m) => m.online);
    this.changed();
  }

  /** Sostituisce chi è scollegato, ma solo a partita iniziata: le scoperte le sceglie sempre il giocatore. */
  setAuto(seat) {
    if (this.game?.phase !== 'play') return;
    const m = this.member(this.seats[seat]);
    if (m && !m.online) { m.auto = true; this.changed(); }
  }

  move(id, move, seq, conn) {
    const seat = this.seats.indexOf(id);
    if (!this.game || seat < 0) return;
    // Doppio tocco o vista vecchia. Una carta aggiunta da chi ha appena giocato non annulla la mossa del prossimo.
    if (this.game.phase === 'play' && !(seq <= this.game.seq && seq >= (move?.t === 'add' ? this.game.seq : this.game.turnSeq ?? this.game.seq))) return;
    try {
      applyMove(this.game, seat, move);
    } catch (e) {
      if (!(e instanceof MoveError)) throw e;
      if (conn) conn.send({ t: 'error', text: e.message }); else this.on.error(e.message);
      return;
    }
    this.changed();
  }

  play(move, seq) { this.move(0, move, seq); }

  scheduleAuto() {
    clearTimeout(this.autoTimer);
    const g = this.game;
    if (!g || g.phase === 'end') return;
    const bot = (i) => !!this.member(this.seats[i])?.bot;
    const auto = (i) => bot(i) || !!this.member(this.seats[i])?.auto;
    const adding = !!g.chain && bot(g.chain.p);
    const seat = adding ? g.chain.p : this.seats.findIndex((_, i) => auto(i) && (g.phase === 'swap' ? !g.players[i].ready : g.turn === i));
    if (seat < 0) return;
    // I bot lasciano il tempo di seguire le animazioni; se tutte le persone hanno finito, accelerano.
    const watching = this.seats.some((_, i) => !auto(i) && !g.players[i].place);
    let wait = !bot(seat) ? AUTO_MS : adding ? 900 : g.phase === 'swap' ? 500 : watching ? 1300 + Math.random() * 700 : 750;
    if (g.chain && !adding && !auto(g.chain.p)) wait = AUTO_MS * 3; // tempo per aggiungere una carta uguale
    this.autoTimer = setTimeout(() => {
      if (g !== this.game || !auto(seat)) return;
      const think = () => (bot(seat) ? botMove(viewFor(g, seat)) : autoMove(g, seat));
      let move = think();
      if (!move) return;
      do applyMove(g, seat, move); while (g.phase === 'swap' && (move = think())); // tutti gli scambi in una volta
      this.changed();
    }, wait);
  }

  snapshot(id) {
    const base = { code: this.code, host: id === 0, solo: this.solo };
    if (!this.game) {
      const n = this.members.length;
      return {
        ...base, stage: 'lobby', you: id,
        members: this.members.map(({ id: mid, name, online, bot }) => ({ id: mid, name, online, bot: !!bot })),
        bots: this.members.filter((m) => m.bot).length,
        decks: { count: Math.max(this.decks || decksFor(n), minDecks(n)), min: minDecks(n), max: MAX_DECKS, best: decksFor(n) },
      };
    }
    const view = viewFor(this.game, this.seats.indexOf(id));
    view.players.forEach((p, i) => {
      const m = this.member(this.seats[i]);
      p.online = !!m?.online;
      p.auto = !!m?.auto;
      p.bot = !!m?.bot;
      p.isHost = this.seats[i] === 0;
    });
    return { ...base, stage: 'game', view };
  }

  sendState(id, conn) { conn.send({ t: 'state', rev: this.rev, state: this.snapshot(id) }); }

  changed() {
    if (this.closed) return;
    this.rev++;
    const { code, members, game, seats, nextId, decks, solo } = this;
    store.set('host', { code, members, game, seats, nextId, decks, solo, at: Date.now() });
    for (const [id, conn] of this.conns) this.sendState(id, conn);
    this.on.state(this.snapshot(0));
    this.scheduleAuto();
  }

  heartbeat() {
    const now = Date.now();
    // Dopo una sospensione del telefono i "seen" sono vecchi: si riparte da zero.
    if (now - this.since > PING_MS * 2) for (const c of this.conns.values()) c.seen = now;
    this.since = now;
    for (const [id, conn] of [...this.conns]) if (now - conn.seen > DEAD_MS) this.drop(id);
  }

  close() {
    for (const conn of this.conns.values()) conn.send({ t: 'refused', text: 'Chi ha creato la stanza l’ha chiusa.' });
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.slowTimer);
    clearTimeout(this.autoTimer);
    store.del('host');
    setTimeout(() => this.relay?.close(), 800);
  }
}

export class Guest {
  constructor(on, { code, name }) {
    Object.assign(this, { on, code, name, closed: false, joined: false, linked: false, rev: 0 });
    const saved = store.get('guest');
    this.token = saved?.code === code && saved.token ? saved.token : newToken();
    store.set('guest', { code, token: this.token, name, at: Date.now() });
    this.open().catch(() => { this.stop(); on.fatal('Questo browser non permette il gioco online. Prova con Chrome o Safari aggiornati.'); });
  }

  async open() {
    this.topic = await topicFor(this.code);
    this.id = newToken();
    this.keys = await makeKeys();
    if (this.closed) return;
    this.since = Date.now();
    this.relay = new Relay(servers(), `${this.topic}/${this.id}`, {
      onMessage: (text) => this.receive(text),
      onStatus: (n) => { this.on.servers(n, this.relay.total); if (n && !this.linked) this.knock(); },
    });
    this.timer = setInterval(() => this.heartbeat(), 2000);
  }

  /** Si presenta al banco. Si ripete finché non arriva lo stato della stanza. */
  knock() { this.relay.publish(this.topic, JSON.stringify({ k: 'knock', f: this.id, pub: this.keys.public })); }

  async receive(text) {
    const msg = parse(text);
    if (this.closed || !msg) return;
    if (msg.k === 'welcome' && typeof msg.pub === 'string') {
      if (msg.pub !== this.hostKey) {
        this.hostKey = msg.pub;
        this.rev = 0;
        this.channel = sharedKey(this.keys, msg.pub).then((key) => new Channel(this.relay, this.id, this.topic, key));
      } else if (this.linked) return;
      const channel = await this.channel.catch(() => null);
      const now = Date.now();
      if (channel && !this.linked && !(now - this.greeted < 1000)) { // i "welcome" arrivano da più server
        this.greeted = now;
        channel.send({ t: 'hello', v: VERSION, token: this.token, name: this.name });
      }
    } else if (msg.k === 'reset') {
      if (!this.linked && !this.hostKey) return;
      this.linked = false;
      this.hostKey = null;
      this.greeted = 0;
      this.knock();
    } else if (msg.k === 'data' && this.channel) {
      const channel = await this.channel.catch(() => null);
      const m = channel && await channel.open(msg.d);
      if (m && !this.closed) this.handle(m);
    }
  }

  handle(msg) {
    this.seen = Date.now();
    if (msg.t === 'state') {
      if (msg.rev < this.rev) return; // arrivato in ritardo da un server più lento
      this.rev = msg.rev;
      this.linked = true;
      this.joined = true;
      this.on.link(true);
      this.on.state(msg.state);
    } else if (msg.t === 'error') this.on.error(String(msg.text));
    else if (msg.t === 'refused') { this.stop(); this.on.fatal(String(msg.text)); }
  }

  async tell(msg) { (await this.channel?.catch(() => null))?.send(msg); }

  heartbeat() {
    const now = Date.now();
    if (this.linked && now - this.seen > DEAD_MS) { this.linked = false; this.since = now - 6000; }
    if (this.linked) {
      this.beat = !this.beat;
      if (this.beat) this.tell({ t: 'ping', rev: this.rev });
      return;
    }
    this.knock();
    if (this.joined) this.tell({ t: 'ping', rev: this.rev }); // il banco potrebbe ricordarsi di noi
    if (now - this.since > 5000) this.on.link(false, { why: this.relay.count ? 'missing' : 'server', joined: this.joined });
  }

  wake() {
    this.relay?.wake();
    if (this.linked) this.tell({ t: 'ping', rev: this.rev });
  }

  play(move, seq) {
    if (this.linked && this.relay.count) this.tell({ t: 'move', move, seq });
    else this.on.error('Non sei collegato: sto riprovando.');
  }

  stop() {
    this.closed = true;
    clearInterval(this.timer);
    store.del('guest');
    setTimeout(() => this.relay?.close(), 800);
  }

  close() { if (!this.closed) { this.tell({ t: 'bye' }); this.stop(); } }
}
