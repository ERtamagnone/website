// Lettura del QR della stanza con la fotocamera. Le immagini restano sul telefono.
import { cleanCode, CODE_LENGTH } from './net.js';

let library;
/** Il lettore si carica solo quando serve. */
function loadReader() {
  library ??= new Promise((done, fail) => {
    const s = document.createElement('script');
    s.src = 'vendor/jsqr.js';
    s.onload = () => done(window.jsQR);
    s.onerror = () => { library = null; s.remove(); fail(new Error('reader')); };
    document.head.append(s);
  });
  return library;
}

/** Codice stanza contenuto nel QR (link con #CODICE, o solo il codice), oppure ''. */
export function codeFrom(text) {
  const part = text.includes('#') ? text.slice(text.lastIndexOf('#') + 1) : text;
  return /^[A-Za-z]+$/.test(part) && part.length === CODE_LENGTH ? cleanCode(part) : '';
}

export function cameraError(e) {
  if (e?.name === 'NotAllowedError') return 'La fotocamera è bloccata. Permetti l’accesso nelle impostazioni del browser, oppure scrivi il codice a mano.';
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return 'Non trovo una fotocamera. Scrivi il codice a mano.';
  if (e?.name === 'NotReadableError') return 'La fotocamera è usata da un’altra app. Chiudila e riprova.';
  return 'Non riesco ad aprire la fotocamera. Scrivi il codice a mano.';
}

/** Avvia la fotocamera nel <video>. Restituisce la funzione che la spegne. */
export function startScan(video, { onCode, onOther, onError }) {
  let stream;
  let timer;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  (async () => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    const reader = loadReader();
    reader.catch(() => {});
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } } });
    if (stopped) { stop(); return; }
    video.srcObject = stream;
    await video.play();
    const jsQR = await reader;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const look = () => {
      if (stopped) return;
      const side = Math.min(video.videoWidth, video.videoHeight); // il quadrato visibile al centro
      if (side) {
        const size = canvas.width = canvas.height = Math.min(side, 480);
        ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
        const found = jsQR(ctx.getImageData(0, 0, size, size).data, size, size, { inversionAttempts: 'dontInvert' });
        if (found?.data) {
          const code = codeFrom(found.data);
          if (code) { stop(); onCode(code); return; }
          onOther();
        }
      }
      timer = setTimeout(look, 140);
    };
    look();
  })().catch((e) => { if (!stopped) { stop(); onError(cameraError(e)); } });
  return stop;
}
