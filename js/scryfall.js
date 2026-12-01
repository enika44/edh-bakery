// Scryfall-Anbindung: Kartennamen auflösen, Ergebnisse 24 h im Browser zwischenspeichern.
// API-Regeln: max. ~10 Anfragen/Sekunde, /cards/collection nimmt bis zu 75 Karten pro Anfrage.
window.DA = window.DA || {};

DA.scryfall = (function () {
  const API = 'https://api.scryfall.com';
  const CACHE_KEY = 'da.cardcache.v3';
  const TTL = 24 * 60 * 60 * 1000;
  const MIN_GAP_MS = 120;

  let cache = loadCache();
  let lastRequest = 0;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[’`´]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  function loadCache() {
    try {
      const data = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
      const now = Date.now();
      for (const k of Object.keys(data)) if (now - data[k].t > TTL) delete data[k];
      return data;
    } catch (e) { return {}; }
  }

  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); }
    catch (e) {
      try { localStorage.removeItem(CACHE_KEY); } catch (e2) { /* Speicher nicht verfügbar */ }
    }
  }

  // Scryfall-Limits: /cards/search, /cards/named, /cards/collection max. 2 pro Sekunde, alles andere 10 pro Sekunde.
  // Bei Überschreitung (HTTP 429) sperrt Scryfall 30 Sekunden.
  const SLOW_GAP_MS = 550;
  let lastSlow = 0;
  let blockedUntil = 0;

  async function request(url, opts = {}, attempt = 0) {
    if (Date.now() < blockedUntil) {
      throw new Error('Scryfall-Abfragelimit erreicht – bitte ca. 30 Sekunden warten und dann neu laden.');
    }
    // Startzeitpunkte vergeben – auch bei parallelen Aufrufen
    const slow = /\/cards\/(search|named|collection)/.test(url);
    let slot;
    if (slow) { slot = Math.max(Date.now(), lastSlow + SLOW_GAP_MS); lastSlow = slot; }
    else { slot = Math.max(Date.now(), lastRequest + MIN_GAP_MS); lastRequest = slot; }
    if (slot > Date.now()) await sleep(slot - Date.now());

    const headers = { Accept: 'application/json' };
    if (opts.body) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(url, { ...opts, headers });
    } catch (e) {
      // Eine 429-Antwort kommt im Browser oft als Netzwerkfehler an (ohne CORS-Header)
      blockedUntil = Date.now() + 31000;
      throw new Error('Scryfall ist gerade nicht erreichbar (keine Internetverbindung oder zu viele Abfragen). Bitte ca. 30 Sekunden warten und neu laden.');
    }
    if (res.status === 429) {
      blockedUntil = Date.now() + 31000;
      throw new Error('Scryfall-Abfragelimit erreicht – bitte ca. 30 Sekunden warten und dann neu laden.');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok && res.status !== 404) {
      throw new Error((data && data.details) || ('Scryfall-Fehler ' + res.status));
    }
    return { status: res.status, data };
  }

  function num(v) { return v == null ? null : parseFloat(v); }

  // Nur die Felder behalten, die die App braucht (spart Speicher im Cache).
  function slim(c) {
    const faces = c.card_faces || [];
    const img = c.image_uris || (faces[0] && faces[0].image_uris) || {};
    const back = !c.image_uris && faces[1] && faces[1].image_uris ? faces[1].image_uris : null;
    const eur = num(c.prices && c.prices.eur);
    const eurFoil = num(c.prices && c.prices.eur_foil);
    const eurEtched = num(c.prices && c.prices.eur_etched);
    return {
      id: c.id,
      name: c.name,
      setName: c.set_name || null,
      cn: c.collector_number || null,
      eurEtched,
      layout: c.layout || null,
      faces: faces.length > 1
        ? faces.map((f) => ({ name: f.name, manaCost: f.mana_cost || '', typeLine: f.type_line || '', oracle: f.oracle_text || '' }))
        : null,
      manaCost: c.mana_cost != null ? c.mana_cost : faces.map((f) => f.mana_cost).filter(Boolean).join(' // '),
      cmc: c.cmc || 0,
      typeLine: c.type_line || faces.map((f) => f.type_line).join(' // '),
      oracle: c.oracle_text != null ? c.oracle_text : faces.map((f) => f.oracle_text || '').join('\n—\n'),
      colorIdentity: c.color_identity || [],
      legal: c.legalities ? c.legalities.commander : null,
      eur, eurFoil,
      price: eur != null ? eur : eurFoil,
      img: img.normal || null,
      imgSmall: img.small || null,
      imgBack: back ? back.normal : null,
      scryfall: c.scryfall_uri || null,
      cardmarket: (c.purchase_uris && c.purchase_uris.cardmarket) || null,
      edhrecRank: c.edhrec_rank != null ? c.edhrec_rank : null,
      gameChanger: !!c.game_changer,
      rarity: c.rarity || null,
      set: c.set || null,
    };
  }

  function keysOf(c) {
    const keys = [c.name];
    for (const f of c.card_faces || []) keys.push(f.name);
    return keys.map(norm);
  }

  function frontName(n) { return n.split(/\s+\/\/?\s+/)[0]; }

  const printKey = (set, cn) => 'p:' + String(set).toLowerCase() + '/' + String(cn).toLowerCase();
  const nameKey = (n) => 'n:' + norm(n);

  // Eine Runde /cards/collection-Abfragen (je 75 Karten).
  // items: [{ id, ident, match(byKey) -> Karte|undefined }]
  async function collection(items, onChunk) {
    const hits = new Map();
    for (let i = 0; i < items.length; i += 75) {
      const chunk = items.slice(i, i + 75);
      const { data } = await request(API + '/cards/collection', {
        method: 'POST',
        body: JSON.stringify({ identifiers: chunk.map((it) => it.ident) }),
      });
      const byKey = new Map();
      for (const c of (data && data.data) || []) {
        const s = slim(c);
        byKey.set(printKey(c.set, c.collector_number), s);
        for (const k of keysOf(c)) {
          byKey.set('n:' + k, s);
          byKey.set('ns:' + k + '|' + c.set, s);
        }
      }
      for (const it of chunk) {
        const s = it.match(byKey);
        if (s) hits.set(it.id, s);
      }
      onChunk && onChunk(chunk.length);
    }
    return hits;
  }

  // entries: [{ key, name, set, cn }] aus dem Parser.
  // Wenn Edition + Nummer angegeben sind, wird genau diese Druckversion geladen,
  // sonst (oder wenn die Version unbekannt ist) die Standardversion der Karte.
  // Rückgabe: { found: Map(entry.key -> { card, exact }), notFound: [Kartennamen] }
  async function resolveEntries(entries, onProgress) {
    const found = new Map();
    const now = Date.now();
    const fresh = (k) => { const h = cache[k]; return h && now - h.t < TTL ? h.c : null; };
    const put = (k, c) => { cache[k] = { t: now, c }; };
    let done = 0;
    const report = (n) => { done += n || 0; onProgress && onProgress(Math.min(done, entries.length), entries.length); };

    // 1) genaue Versionen
    const wantPrint = [];
    const wantName = [];
    for (const e of entries) {
      if (e.set && e.cn) {
        const c = fresh(printKey(e.set, e.cn));
        if (c) { found.set(e.key, { card: c, exact: true }); report(1); } else wantPrint.push(e);
      } else {
        wantName.push(e);
      }
    }
    const printHits = await collection(wantPrint.map((e) => ({
      id: e.key,
      ident: { set: e.set, collector_number: e.cn },
      match: (m) => m.get(printKey(e.set, e.cn)),
    })), report);
    for (const e of wantPrint) {
      const c = printHits.get(e.key);
      // Sicherheitscheck: Name muss passen (falls Edition/Nummer falsch exportiert wurde)
      if (c && keysOfSlim(c).some((k) => k === norm(e.name) || k === norm(frontName(e.name)))) {
        found.set(e.key, { card: c, exact: true });
        put(printKey(e.set, e.cn), c);
      } else {
        wantName.push(e);
        done--;
      }
    }

    // 2) nach Namen (Standardversion)
    const byName = [];
    for (const e of wantName) {
      const c = fresh(nameKey(e.name));
      if (c) { found.set(e.key, { card: c, exact: !e.set }); report(1); } else byName.push(e);
    }
    const nameHits = await collection(byName.map((e) => ({
      id: e.key,
      ident: { name: e.name },
      match: (m) => m.get('n:' + norm(e.name)) || m.get('n:' + norm(frontName(e.name))),
    })), report);

    // 3) Tippfehler / andere Schreibweisen: unscharfe Suche einzeln
    const notFound = [];
    for (const e of byName) {
      let c = nameHits.get(e.key);
      if (!c) {
        const { status, data } = await request(API + '/cards/named?fuzzy=' + encodeURIComponent(frontName(e.name)));
        if (status === 200 && data && data.object === 'card') c = slim(data);
      }
      if (c) { found.set(e.key, { card: c, exact: !e.set }); put(nameKey(e.name), c); }
      else notFound.push(e.name);
    }

    saveCache();
    return { found, notFound };
  }

  function keysOfSlim(c) {
    return [c.name, ...c.name.split(' // ')].map(norm);
  }

  // Scryfall-Suche. Standard: nur erste Ergebnisseite (bis 175 Karten). Keine Treffer -> []
  // maxPages > 1: weitere Seiten laden, solange stop(bisherigeKarten) nicht true liefert
  async function search(q, params = {}, maxPages = 1, stop) {
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
      const qs = new URLSearchParams({ q, ...params, page: String(page) });
      const { status, data } = await request(API + '/cards/search?' + qs.toString());
      if (status !== 200 || !data || !data.data) break;
      all.push(...data.data.map(slim));
      if (!data.has_more || (stop && stop(all))) break;
    }
    return all;
  }

  // Scryfall-Kataloge (z. B. 'creature-types'), 30 Tage im Browser gespeichert
  async function catalog(name) {
    const key = 'da.catalog.' + name;
    try {
      const hit = JSON.parse(localStorage.getItem(key) || 'null');
      if (hit && Date.now() - hit.t < 30 * TTL) return hit.d;
    } catch (e) { /* ignorieren */ }
    const { status, data } = await request(API + '/catalog/' + name);
    const d = status === 200 && data && data.data ? data.data : [];
    try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); } catch (e) { /* ignorieren */ }
    return d;
  }

  return { resolveEntries, search, catalog, norm };
})();
