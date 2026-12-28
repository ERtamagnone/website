# Massone Impianti – Sito Web

Sito vetrina professionale per **Massone Impianti** – Elettricista a Rapallo.

🔗 **Anteprima live:** [ertamagnone.github.io/massone-impianti](https://ertamagnone.github.io/MASSONE-IMPIANTI/massone-impianti.html)

---

## Nove carte

Gioco di carte online da 2 a 12 giocatori, installabile dal browser su Android e iPhone. Si trova in [`nove-carte/`](nove-carte/).

- **Senza server proprio**: il telefono di chi crea la stanza fa da banco. I messaggi passano, cifrati, da tre server MQTT pubblici usati insieme (elenco in `js/relay.js`).
- **Prova in locale**: `python3 -m http.server` dalla cartella principale, poi `http://localhost:8000/nove-carte/`.
- **Test delle regole**: `cd nove-carte && npm test`.
- Se cambiano regole o messaggi di rete, aumentare `VERSION` in `js/net.js`.

---

Realizzato da **ErTama** · 2026
