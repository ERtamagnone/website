// Trasporto dei messaggi: si collega a più server MQTT pubblici insieme (MQTT 3.1.1 su WebSocket).
// Ogni messaggio parte su tutti i server collegati; chi riceve scarta i doppioni.
// Basta un server in comune perché due telefoni si parlino.

export const SERVERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

const enc = new TextEncoder();
const dec = new TextDecoder();
const PING_MS = 10000;
const SILENT_MS = 16000;
const OPEN_MS = 10000;

const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, ...parts) {
  const size = parts.reduce((n, p) => n + p.length, 0);
  const head = [type];
  let left = size;
  do { const digit = left % 128; left = Math.floor(left / 128); head.push(left ? digit | 128 : digit); } while (left);
  const out = new Uint8Array(head.length + size);
  out.set(head);
  let at = head.length;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

class Link {
  constructor(url, topic, onMessage, onStatus) {
    Object.assign(this, { url, topic, onMessage, onStatus, ready: false, closed: false, failures: 0 });
    this.open();
  }

  open() {
    if (this.closed) return;
    clearTimeout(this.retryTimer);
    this.buffer = new Uint8Array(0);
    this.started = this.heard = Date.now();
    let ws;
    try { ws = new WebSocket(this.url, 'mqtt'); } catch { this.again(); return; }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    const id = 'nc' + Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join('');
    ws.onopen = () => { if (this.ws === ws) ws.send(packet(0x10, str('MQTT'), [4, 2, 0, 60], str(id))); };
    ws.onmessage = (e) => { if (this.ws === ws) this.receive(new Uint8Array(e.data)); };
    ws.onclose = () => { if (this.ws === ws) this.again(); };
  }

  /** Chiude il collegamento attuale e riprova dopo un'attesa crescente. */
  again(delay) {
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* già chiuso */ }
    if (this.ready) { this.ready = false; this.onStatus(); }
    if (this.closed) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.open(), delay ?? Math.min(1000 * 2 ** this.failures++, 6000));
  }

  receive(chunk) {
    this.heard = Date.now();
    const data = new Uint8Array(this.buffer.length + chunk.length);
    data.set(this.buffer);
    data.set(chunk, this.buffer.length);
    let at = 0;
    while (data.length - at >= 2) {
      let size = 0, i = at + 1, shift = 0, complete = false;
      while (i < data.length && shift < 28) {
        const b = data[i++];
        size += (b & 127) * 2 ** shift;
        shift += 7;
        if (b < 128) { complete = true; break; }
      }
      if (!complete) { if (shift >= 28) { this.again(); return; } break; }
      if (size > 200000) { this.again(); return; }
      if (data.length < i + size) break;
      this.handle(data[at], data.subarray(i, i + size));
      if (!this.ws) return;
      at = i + size;
    }
    this.buffer = data.slice(at);
  }

  handle(first, body) {
    const type = first >> 4;
    if (type === 2) { // CONNACK
      if (body[1] !== 0) { this.again(); return; }
      this.send(packet(0x82, [0, 1], str(this.topic), [0]));
    } else if (type === 9) { // SUBACK
      if (body[2] === 128) { this.again(); return; }
      this.ready = true;
      this.failures = 0;
      this.onStatus();
    } else if (type === 3) { // PUBLISH
      const start = 2 + (body[0] << 8 | body[1]) + (first & 6 ? 2 : 0);
      this.onMessage(dec.decode(body.subarray(start)));
    }
  }

  send(bytes) {
    try { if (this.ws?.readyState === 1) this.ws.send(bytes); } catch { this.again(); }
  }

  publish(topic, text) { if (this.ready) this.send(packet(0x30, str(topic), enc.encode(text))); }

  check(now) {
    if (this.closed || !this.ws) return;
    if (!this.ready) { if (now - this.started > OPEN_MS) this.again(); return; }
    if (now - this.heard > SILENT_MS) this.again(0);
    else if (now - (this.pinged || 0) >= PING_MS) this.ping(now);
  }

  ping(now) { this.pinged = now; this.send(packet(0xc0)); }

  close() {
    this.closed = true;
    clearTimeout(this.retryTimer);
    this.send(packet(0xe0));
    this.again();
  }
}

export class Relay {
  /** onMessage(testo), onStatus(server collegati) */
  constructor(servers, topic, { onMessage, onStatus }) {
    this.total = servers.length;
    this.links = servers.map((url) => new Link(url, topic, onMessage, () => { if (!this.closed) onStatus(this.count); }));
    this.last = Date.now();
    this.timer = setInterval(() => {
      const now = Date.now();
      if (now - this.last > 8000) this.wake(); // il telefono era sospeso
      else for (const l of this.links) l.check(now);
      this.last = now;
    }, 2000);
  }

  get count() { return this.links.filter((l) => l.ready).length; }

  publish(topic, text) { for (const l of this.links) l.publish(topic, text); }

  /** Al ritorno in primo piano un collegamento può sembrare aperto ma essere morto: si verifica subito. */
  wake() {
    for (const l of this.links) {
      if (!l.ready) { l.failures = 0; l.again(0); continue; }
      const now = Date.now();
      l.ping(now);
      setTimeout(() => { if (l.ready && l.heard < now) l.again(0); }, 2500);
    }
    this.last = Date.now();
  }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    for (const l of this.links) l.close();
  }
}

/* ---------- Cifratura: una chiave diversa tra il banco e ogni giocatore ---------- */

const b64 = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

export async function makeKeys() {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveKey']);
  return { private: pair.privateKey, public: b64(await crypto.subtle.exportKey('raw', pair.publicKey)) };
}
export async function sharedKey(mine, theirs) {
  const pub = await crypto.subtle.importKey('raw', unb64(theirs), CURVE, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, mine.private, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64(iv) + '.' + b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value))));
}
export async function unseal(key, text) {
  const [iv, data] = String(text).split('.');
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(data))));
}
export async function topicFor(code) {
  const hash = await crypto.subtle.digest('SHA-256', enc.encode('nove-carte|' + code));
  return 'nove-carte/' + Array.from(new Uint8Array(hash).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}
