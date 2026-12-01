// Sammlung: Import (Moxfield-CSV oder Textliste), Commander-Finder und Deck-Entwurf.
// Alles bleibt im Browser (localStorage). Die Deck-Analyse wird davon (noch) nicht beeinflusst.
window.DA = window.DA || {};

DA.collection = (function () {
  const KEY = 'da.collection.v1';
  const FINDER_KEY = 'da.finder.v1';
  const CARDPAGE_PREFIX = 'da.edhcard.v1.';
  const CARDPAGE_TTL = 7 * 24 * 60 * 60 * 1000;
  const FINDER_TTL = 3 * 24 * 60 * 60 * 1000;

  const SEEDS = 60;          // so viele Karten der Sammlung werden bei EDHREC nachgeschlagen
  const CANDIDATES = 25;     // so viele Commander werden genau mit der Sammlung verglichen
  const OWN_CMDS = 12;       // plus bis zu so viele eigene legendäre Kreaturen
  const STAPLE_RANK = 300;   // Allerweltskarten (Sol Ring …) sagen nichts über den Commander aus

  const keyName = (n) => String(n).split(' // ')[0].toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function load(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }

  // ---------- Import ----------
  // CSV mit Anführungszeichen (Moxfield: "Count","Tradelist Count","Name","Edition",…,"Foil",…,"Collector Number",…;
  // ManaBox: Binder Name,Binder Type,Name,Set code,Set name,Collector number,Foil,…,Quantity,…,Scryfall ID,…)
  function parseCsvLine(line) {
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }

  // Ergebnis: [{ qty, name, set, cn, finish, proxy }]
  function parse(text) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) return [];
    const head = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
    const col = (n) => head.indexOf(n);
    if (col('name') >= 0 && (col('count') >= 0 || col('quantity') >= 0)) {
      const iQty = col('count') >= 0 ? col('count') : col('quantity');
      // Moxfield: „Edition“, Foil = foil/etched/leer · ManaBox: „Set code“, Foil = normal/foil/etched
      const iName = col('name'), iCn = col('collector number'), iFoil = col('foil'), iProxy = col('proxy');
      const iSet = col('edition') >= 0 ? col('edition') : col('set code');
      const out = [];
      for (const l of lines.slice(1)) {
        const f = parseCsvLine(l);
        const name = (f[iName] || '').trim();
        if (!name) continue;
        const foil = iFoil >= 0 ? (f[iFoil] || '').toLowerCase() : '';
        out.push({
          qty: parseInt(f[iQty], 10) || 1,
          name,
          set: iSet >= 0 && f[iSet] ? f[iSet].trim().toLowerCase() : null,
          cn: iCn >= 0 && f[iCn] ? f[iCn].trim() : null,
          finish: foil === 'etched' ? 'etched' : foil === 'foil' || foil === 'true' ? 'foil' : 'nonfoil',
          proxy: iProxy >= 0 && /true/i.test(f[iProxy] || ''),
        });
      }
      return out;
    }
    // sonst: einfache Liste im Moxfield-Textformat
    return DA.parseDeckList(text).entries.map((e) => ({ qty: e.qty, name: e.name, set: e.set, cn: e.cn, finish: e.finish, proxy: false }));
  }

  function save(entries, fileName) {
    const data = { name: fileName || 'Sammlung', importedAt: Date.now(), entries };
    if (!store(KEY, data)) throw new Error('Die Sammlung ist zu groß für den Browser-Speicher.');
    try { localStorage.removeItem(FINDER_KEY); } catch (e) { /* ignorieren */ }
    return data;
  }
  const get = () => load(KEY, null);
  function clear() {
    try { localStorage.removeItem(KEY); localStorage.removeItem(FINDER_KEY); } catch (e) { /* ignorieren */ }
  }

  // Karten von Scryfall laden. Ergebnis: [{ qty, finish, proxy, set, card, exact }] + notFound
  async function resolve(data, onProgress) {
    const entries = data.entries.map((e, i) => ({ ...e, section: 'main', block: 0, key: [e.name.toLowerCase(), e.set, e.cn, e.finish, i].join('|') }));
    const { found, notFound } = await DA.scryfall.resolveEntries(entries, onProgress);
    // Im Commander-Deck darf jede Karte nur einmal vorkommen: Duplikate (auch andere Versionen) zählen nicht.
    // Behalten wird die wertvollste Version. Ausnahme: Karten wie Relentless Rats. Standardländer werden ganz ignoriert.
    const byName = new Map();
    let dupes = 0;
    for (const e of entries) {
      const hit = found.get(e.key);
      if (!hit) continue;
      if (/\bBasic\b/.test(hit.card.typeLine)) continue;   // Standardländer zählen nicht (hat jeder, kosten fast nichts)
      const r = { qty: e.qty, finish: e.finish, proxy: e.proxy, set: e.set, card: hit.card, exact: hit.exact };
      const k = keyName(hit.card.name);
      const prev = byName.get(k);
      if (anyNumber(hit.card)) {            // jede Version einzeln behalten (Preis passt zur Version)
        const vk = [k, hit.card.id, e.finish].join('|');
        const pv = byName.get(vk);
        if (pv) pv.qty += r.qty; else byName.set(vk, r);
        continue;
      }
      dupes += r.qty - 1;
      r.qty = 1;
      if (!prev) { byName.set(k, r); continue; }
      dupes++;
      if ((DA.app.priceOf(r) || 0) > (DA.app.priceOf(prev) || 0)) byName.set(k, r);
    }
    const rows = [...byName.values()].map((r, i) => ({ id: 'c' + i, ...r }));
    return { rows, notFound, dupes };
  }

  // Karten, von denen beliebig viele im Deck sein dürfen
  const anyNumber = (c) => /\bA deck can have any number of cards named\b/i.test(c.oracle || '');

  // Name -> { qty, rows } (alle Versionen einer Karte zusammen; vorhanden = beliebige Version)
  function index(rows) {
    const map = new Map();
    for (const r of rows) {
      const k = keyName(r.card.name);
      const v = map.get(k) || { qty: 0, rows: [], card: r.card };
      v.qty += r.qty;
      v.rows.push(r);
      map.set(k, v);
    }
    return map;
  }

  // ---------- Hilfen ----------
  async function pool(items, n, fn) {
    let i = 0;
    const worker = async () => { while (i < items.length) { const idx = i++; await fn(items[idx], idx); } };
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  }

  const frontType = (c) => c.typeLine.split(' // ')[0];
  const isLand = (c) => /\bLand\b/.test(frontType(c));
  const isBasic = (c) => /\bBasic\b/.test(c.typeLine);
  const subset = (a, b) => a.every((x) => b.includes(x));

  // EDHREC-Kartenseite: in welchen Commander-Decks wird die Karte am meisten gespielt?
  async function topCommanders(name) {
    const slug = DA.edhrec.slug(name);
    const key = CARDPAGE_PREFIX + slug;
    const hit = load(key, null);
    if (hit && Date.now() - hit.t < CARDPAGE_TTL) return hit.d;
    let d = [];
    try {
      const j = await DA.edhrec.page('cards/' + slug);
      const lists = (j && j.container && j.container.json_dict && j.container.json_dict.cardlists) || [];
      const top = lists.find((l) => l.tag === 'topcommanders');
      d = top ? top.cardviews.map((v) => ({ name: v.name, incl: v.potential_decks ? v.num_decks / v.potential_decks : 0 })) : [];
    } catch (e) { return []; }
    store(key, { t: Date.now(), d });
    return d;
  }

  // Wie gut passt die Sammlung zu einem Commander? (EDHREC-Liste mit der Sammlung abgleichen)
  function fit(edh, owned, cmdName) {
    const cmdKey = keyName(cmdName);
    const cards = edh.cards.filter((e) => keyName(e.name) !== cmdKey);
    const w = (e) => e.inclusion + Math.max(0, e.synergy);
    // Bezugsgröße: die 100 wichtigsten Karten dieses Commanders
    const top = cards.slice().sort((a, b) => w(b) - w(a)).slice(0, 100);
    const has = (e) => owned.has(keyName(e.name));
    const sumAll = top.reduce((s, e) => s + w(e), 0);
    const sumOwned = top.filter(has).reduce((s, e) => s + w(e), 0);
    const core = cards.filter((e) => e.inclusion >= 0.4 && e.synergy >= 0.2);
    const typical = cards.filter((e) => e.inclusion >= 0.2);
    const ownedList = cards.filter(has);
    return {
      score: sumAll ? sumOwned / sumAll : 0,
      core: core.length, coreOwned: core.filter(has).length,
      typical: typical.length, typicalOwned: typical.filter(has).length,
      owned: ownedList.length,
      ownedNonland: ownedList.filter((e) => !/Länder/.test(e.category || '')).length,
    };
  }

  // ---------- Bracket ----------
  // EDHREC hat eigene Seiten je Bracket: /commanders/<slug>/core usw.
  const BRACKETS = {
    1: { slug: 'exhibition', label: '1 – Exhibition', gc: 0 },
    2: { slug: 'core', label: '2 – Core', gc: 0 },
    3: { slug: 'upgraded', label: '3 – Upgraded', gc: 3 },
    4: { slug: 'optimized', label: '4 – Optimized', gc: Infinity },
    5: { slug: 'cedh', label: '5 – cEDH', gc: Infinity },
  };
  const MIN_BRACKET_DECKS = 20;   // darunter ist die Bracket-Liste zu dünn -> allgemeine Liste

  // EDHREC-Daten für einen Commander, auf Wunsch für ein Bracket. Ergebnis: { edh, bracketUsed }
  async function loadEdh(name, bracket) {
    const b = BRACKETS[bracket];
    if (b) {
      let edh = null;
      try { edh = await DA.edhrec.load(name, null, b.slug); } catch (e) { edh = null; }
      if (edh && edh.numDecks >= MIN_BRACKET_DECKS && edh.cards.length) return { edh, bracketUsed: bracket };
    }
    return { edh: await DA.edhrec.load(name), bracketUsed: null };
  }

  // ---------- Commander-Finder ----------
  // onProgress(text, done, total)
  async function findCommanders(rows, onProgress, stopRef, bracket) {
    const owned = index(rows);
    const ownedCards = [...owned.values()].map((v) => v.card).filter((c) => c.legal === 'legal');

    // 1) Startkarten: besondere Karten der Sammlung (keine Länder, keine Allerweltskarten)
    const seeds = ownedCards
      .filter((c) => !isLand(c) && c.edhrecRank != null && c.edhrecRank > STAPLE_RANK)
      .sort((a, b) => a.edhrecRank - b.edhrecRank)
      .slice(0, SEEDS);

    const tally = new Map();
    let done = 0;
    await pool(seeds, 4, async (c) => {
      if (stopRef && stopRef.stop) return;
      const tops = await topCommanders(c.name);
      for (const t of tops) {
        const v = tally.get(t.name) || { name: t.name, score: 0, hits: 0 };
        v.score += t.incl;
        v.hits++;
        tally.set(t.name, v);
      }
      onProgress && onProgress('Suche Commander zu deinen Karten', ++done, seeds.length);
    });

    // 2) Kandidaten: häufigste Treffer + eigene legendäre Kreaturen
    const cands = [...tally.values()].sort((a, b) => b.score - a.score).slice(0, CANDIDATES).map((v) => v.name);
    const ownCmds = ownedCards
      .filter((c) => DA.app.canBeCommander(c) && !/Background/.test(frontType(c)))
      .sort((a, b) => (a.edhrecRank || 1e6) - (b.edhrecRank || 1e6))
      .slice(0, OWN_CMDS)
      .map((c) => c.name);
    const names = [...new Set([...ownCmds, ...cands].map((n) => n))]
      .filter((n, i, arr) => arr.findIndex((m) => keyName(m) === keyName(n)) === i);

    // 3) jeden Kandidaten genau mit der Sammlung vergleichen
    const results = [];
    done = 0;
    await pool(names, 3, async (name) => {
      if (stopRef && stopRef.stop) return;
      let edh = null, bracketUsed = null;
      try { ({ edh, bracketUsed } = await loadEdh(name, bracket)); } catch (e) { edh = null; }
      onProgress && onProgress('Vergleiche Commander mit deiner Sammlung', ++done, names.length);
      if (!edh || !edh.cards.length) return;
      const t = tally.get(name);
      results.push({
        name, slug: edh.slug, decks: edh.numDecks, bracketUsed,
        path: edh.slug + (bracketUsed ? '/' + BRACKETS[bracketUsed].slug : ''),
        ownsCommander: owned.has(keyName(name)),
        seedHits: t ? t.hits : 0,
        ...fit(edh, owned, name),
      });
    });
    results.sort((a, b) => b.score - a.score);
    store(FINDER_KEY, { t: Date.now(), stamp: (get() || {}).importedAt, bracket: bracket || null, results });
    return results;
  }

  function cachedFinder(bracket) {
    const f = load(FINDER_KEY, null);
    const c = get();
    if (!f || !c || f.stamp !== c.importedAt || (f.bracket || null) !== (bracket || null) || Date.now() - f.t > FINDER_TTL) return null;
    return f.results;
  }

  // ---------- Deck-Entwurf ----------
  const BASICS = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' };

  // mode: 'own' = nur eigene Karten · 'fill' = Lücken mit den wichtigsten EDHREC-Karten füllen und
  //       eigene „Passt kaum“-Karten durch bessere, noch fehlende Karten ersetzen (Feld replaces)
  // bracket: 1–5 oder leer. Nutzt die EDHREC-Liste dieses Brackets und hält die Game-Changer-Grenze ein
  //          (Bracket 1–2: keine, Bracket 3: höchstens 3).
  async function draft(cmdName, rows, mode, onProgress, bracket) {
    const owned = index(rows);
    const { edh, bracketUsed } = await loadEdh(cmdName, bracket);
    if (!edh) throw new Error('EDHREC kennt diesen Commander nicht.');
    const gcLimit = BRACKETS[bracket] ? BRACKETS[bracket].gc : Infinity;
    let gcUsed = 0;
    const gcSkipped = [];
    const allowGC = (card) => {
      if (!card.gameChanger) return true;
      if (gcUsed < gcLimit) { gcUsed++; return true; }
      if (!gcSkipped.includes(card.name)) gcSkipped.push(card.name);
      return false;
    };

    // Commander-Karte (eigene Version, sonst Standardversion)
    let cmdRow = owned.get(keyName(cmdName));
    let cmdCard = cmdRow ? cmdRow.card : null;
    if (!cmdCard) {
      const r = await DA.scryfall.resolveEntries([{ qty: 1, name: cmdName, set: null, cn: null, finish: 'nonfoil', key: 'cmd' }]);
      const hit = r.found.get('cmd');
      if (!hit) throw new Error('Commander nicht bei Scryfall gefunden.');
      cmdCard = hit.card;
    }
    const identity = cmdCard.colorIdentity || [];
    const cmdKey = keyName(cmdCard.name);

    const w = (e) => e.inclusion + Math.max(0, e.synergy);
    const list = edh.cards.filter((e) => keyName(e.name) !== cmdKey).sort((a, b) => w(b) - w(a));
    const byKey = new Map(list.map((e) => [keyName(e.name), e]));

    const landTarget = Math.round((edh.avgTypes && edh.avgTypes.land) || 37);
    const spellTarget = 99 - landTarget;

    // eigene Karten in Commander-Farben, legal; EDHREC-Karten zuerst (nach Spielrate+Synergie), dann der Rest nach EDHREC-Rang
    const pickOwned = (wantLand) => [...owned.values()]
      .filter((v) => keyName(v.card.name) !== cmdKey && v.card.legal === 'legal' && !isBasic(v.card)
        && subset(v.card.colorIdentity || [], identity) && isLand(v.card) === wantLand)
      .map((v) => ({ v, e: byKey.get(keyName(v.card.name)) || null }))
      .sort((a, b) => (b.e ? 10 + w(b.e) : -(b.v.card.edhrecRank || 1e6) / 1e6) - (a.e ? 10 + w(a.e) : -(a.v.card.edhrecRank || 1e6) / 1e6));

    // Länder ohne EDHREC-Bezug nur, wenn sie Mana in den Farben erzeugen (keine fremden Fetchländer o. Ä.)
    const ownSpells = pickOwned(false);
    const ownLands = pickOwned(true).filter((x) => x.e);

    const isWeak = (e, card) => DA.app.roleOf(e, card).label === 'Passt kaum';

    // Kandidaten: eigene Karten (+ bei „Mit Verbesserungen“ die wichtigsten fehlenden EDHREC-Karten)
    //   Bewertung: Spielrate + Synergie. Eigene Karten bekommen einen kleinen Vorsprung;
    //   bei „Mit Verbesserungen“ rutschen eigene „Passt kaum“-Karten nach hinten (werden ersetzt).
    //   Eigene Karten, die nicht „Passt kaum“ sind, bleiben immer vor fehlenden Karten (+5).
    const pool = ownSpells.map((x) => {
      const weak = isWeak(x.e, x.v.card);
      const base = x.e ? w(x.e) : -(x.v.card.edhrecRank || 1e6) / 1e7;
      const score = !weak ? 5 + base : mode === 'fill' ? -1 + base : (x.e ? base : -1 + base);
      return { v: x.v, e: x.e, card: x.v.card, own: true, weak, score };
    });
    if (mode === 'fill') {
      const cands = [];
      for (const e of list) {
        if (cands.length >= 90) break;
        if (owned.has(keyName(e.name)) || /Länder/.test(e.category || '') || isWeak(e, null)) continue;
        cands.push({ e });
      }
      // bei Scryfall nachschlagen (Preis, Typ, Text für die Funktionen)
      if (cands.length) {
        onProgress && onProgress('Lade fehlende Karten');
        const ents = cands.map((m, i) => ({ qty: 1, name: m.e.name, set: null, cn: null, finish: 'nonfoil', key: 'm' + i }));
        const r = await DA.scryfall.resolveEntries(ents);
        cands.forEach((m, i) => { const h = r.found.get('m' + i); m.card = h ? h.card : null; });
      }
      for (const m of cands) {
        if (m.card && !isLand(m.card) && m.card.legal === 'legal' && !isWeak(m.e, m.card)) {
          pool.push({ e: m.e, card: m.card, own: false, weak: false, score: w(m.e) });
        }
      }
    }
    for (const p of pool) p.cats = DA.stats ? DA.stats.categorize(p.card) : [];
    pool.sort((a, b) => b.score - a.score);

    // 1) Grundfunktionen sichern (Richtwerte wie in der Statistik der Analyse):
    //    Ramp, Kartenziehen, gezieltes Removal, Boardwipes, Interaktion gesamt (Removal + Counterspells)
    const picked = new Set();
    const has = (cat) => [...picked].filter((p) => (cat === 'interaction'
      ? p.cats.includes('removal') || p.cats.includes('counters') : p.cats.includes(cat))).length;
    const T = (DA.stats && DA.stats.TARGETS) || {};
    const QUOTAS = [
      ['ramp', (T.ramp && T.ramp.min) || 10],
      ['draw', (T.draw && T.draw.min) || 10],
      ['removal', (T.removal && T.removal.min) || 5],
      ['wipes', (T.wipes && T.wipes.min) || 2],
      ['interaction', (T.interaction && T.interaction.min) || 10],
    ];
    const take = (p) => { if (picked.size >= spellTarget || !allowGC(p.card)) return false; picked.add(p); return true; };
    for (const [cat, min] of QUOTAS) {
      for (const p of pool) {
        if (has(cat) >= min || picked.size >= spellTarget) break;
        if (picked.has(p)) continue;
        const fits = cat === 'interaction' ? p.cats.includes('removal') || p.cats.includes('counters') : p.cats.includes(cat);
        if (fits && p.score > -2) take(p);   // keine ersetzten „Passt kaum“-Karten nur für die Quote
      }
    }
    // 2) restliche Plätze nach Bewertung – zuerst ohne die Obergrenzen zu überschreiten (zu viel Ramp o. Ä.),
    //    erst wenn dann noch Plätze frei sind, auch darüber
    const MAX = { ramp: (T.ramp && T.ramp.max) || 14, draw: (T.draw && T.draw.max) || 15, wipes: (T.wipes && T.wipes.max) || 4 };
    const overMax = (p) => Object.keys(MAX).some((cat) => p.cats.includes(cat) && has(cat) >= MAX[cat]);
    for (const p of pool) {
      if (picked.size >= spellTarget) break;
      if (!picked.has(p) && !overMax(p)) take(p);
    }
    for (const p of pool) {
      if (picked.size >= spellTarget) break;
      if (!picked.has(p)) take(p);
    }

    const chosen = [...picked];
    let spells = chosen.filter((p) => p.own).map((p) => ({ v: p.v, e: p.e }));
    const missingOk = chosen.filter((p) => !p.own).sort((a, b) => b.score - a.score).map((p) => ({ e: p.e, card: p.card }));
    // „statt …“: eigene „Passt kaum“-Karten, die nicht mehr drin sind, den fehlenden Karten zuordnen
    if (mode === 'fill') {
      const dropped = pool.filter((p) => p.own && p.weak && p.e && !picked.has(p)).sort((a, b) => (b.e ? w(b.e) : 0) - (a.e ? w(a.e) : 0));
      missingOk.slice().reverse().forEach((m, i) => { if (dropped[i]) m.replaces = { v: dropped[i].v, e: dropped[i].e }; });
    }

    const nonbasic = ownLands.filter((x) => allowGC(x.v.card)).slice(0, Math.max(0, landTarget - 8)).map((x) => ({ v: x.v, e: x.e }));
    const basicsNeeded = Math.max(0, landTarget - nonbasic.length);

    // Standardländer nach Manasymbolen der Zauber verteilen
    const pips = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    const cost = (c) => (c.faces && c.layout !== 'split' ? c.faces[0].manaCost : c.manaCost) || '';
    for (const c of [cmdCard, ...spells.map((s) => s.v.card), ...missingOk.map((m) => m.card)]) {
      for (const m of cost(c).matchAll(/\{([^}]+)\}/g)) {
        const parts = m[1].split('/').filter((p) => pips[p] != null);
        for (const p of parts) pips[p] += 1 / parts.length;
      }
    }
    const cols = identity.filter((c) => BASICS[c]);
    const basics = [];
    if (!cols.length) basics.push({ name: 'Wastes', qty: basicsNeeded });
    else {
      const sum = cols.reduce((s, c) => s + (pips[c] || 0.5), 0);
      let left = basicsNeeded;
      cols.forEach((c, i) => {
        const n = i === cols.length - 1 ? left : Math.round(basicsNeeded * (pips[c] || 0.5) / sum);
        left -= n;
        if (n > 0) basics.push({ name: BASICS[c], qty: n });
      });
    }

    const total = 1 + spells.length + missingOk.length + nonbasic.length + basics.reduce((s, b) => s + b.qty, 0);
    return { commander: cmdCard, cmdOwnedRow: cmdRow ? cmdRow.rows[0] : null, edh, identity, spells, missing: missingOk, lands: nonbasic, basics, landTarget, spellTarget, total, mode, bracket: bracket || null, bracketUsed, gcSkipped, gcUsed };
  }

  // Entwurf als Moxfield-Text (eigene Karten mit ihrer Version, damit die Preise stimmen)
  function draftText(d) {
    const line = (qty, r, name) => {
      if (!r) return `${qty} ${name}`;
      const c = r.card;
      const fin = r.finish === 'foil' ? ' *F*' : r.finish === 'etched' ? ' *E*' : '';
      return `${qty} ${c.name} (${(c.set || '').toUpperCase()}) ${c.cn || ''}`.trim() + fin;
    };
    const L = ['Commander', line(1, d.cmdOwnedRow, d.commander.name), '', 'Deck'];
    for (const s of d.spells) L.push(line(1, s.v.rows[0]));
    for (const m of d.missing) L.push(`1 ${m.card.name}`);
    for (const l of d.lands) L.push(line(1, l.v.rows[0]));
    for (const b of d.basics) L.push(`${b.qty} ${b.name}`);
    return L.join('\n');
  }

  return { parse, save, get, clear, resolve, index, findCommanders, cachedFinder, draft, draftText, keyName, BRACKETS };
})();
