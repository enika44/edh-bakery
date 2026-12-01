// Budget-Analyse (Preise immer von der Version im Deck – die Version ist bewusst gewählt):
//   - Funktion teurer Karten erkennen (Scryfall-Tags) und günstigere Karten mit derselben Funktion suchen
window.DA = window.DA || {};

DA.budget = (function () {
  const CACHE_KEY = 'da.budget.v3';   // bei Änderung der TAGS-Liste erhöhen (gespeicherte Funktionen sind Indizes)
  const TTL = 24 * 60 * 60 * 1000;
  const norm = (s) => DA.scryfall.norm(s);

  // Reihenfolge = Priorität: spezielle Funktionen zuerst, allgemeine zuletzt.
  // typed: Alternativen müssen denselben Kartentyp haben; ramp: gehört zur Ramp-Familie
  const TAGS = [
    { key: 'fetchland', label: 'Fetchland', ramp: true },
    { key: 'dual-land', label: 'Duales Land', ramp: true },
    { key: 'mana-rock', label: 'Mana-Artefakt', ramp: true },
    { key: 'mana-dork', label: 'Mana-Kreatur', ramp: true },
    { key: 'extra-land', label: 'Zusätzliche Länder', ramp: true },
    { key: 'land-ramp', label: 'Länder-Ramp', ramp: true, typed: true },
    { key: 'tutor', label: 'Tutor' },
    { key: 'counterspell', label: 'Counterspell' },
    { key: 'board-wipe', label: 'Boardwipe' },
    { key: 'creature-removal', label: 'Kreaturen-Removal', typed: true },
    { key: 'removal', label: 'Removal', typed: true },
    { key: 'draw-engine', label: 'Kartenzieh-Engine', typed: 'permanent' },   // zieht wiederholt (The One Ring, Phyrexian Arena …)
    { key: 'draw', label: 'Kartenziehen', typed: true },
    { key: 'card-advantage', label: 'Kartenvorteil', typed: true },
    { key: 'protection', label: 'Schutz', typed: true },
    { key: 'recursion', label: 'Rückholung', typed: true },
    { key: 'ramp', label: 'Ramp', ramp: true, typed: true },
  ];
  // Hinweis: Scryfall erlaubt nur 2 Suchen pro Sekunde – jeder Eintrag kostet beim ersten Mal eine Abfrage.

  let cache = loadCache();

  function loadCache() {
    try {
      const d = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
      const now = Date.now();
      // Kartenfunktionen ändern sich kaum (30 Tage), Preise täglich (24 h)
      for (const k of Object.keys(d)) if (now - d[k].t > (k.startsWith('f:') ? 30 * TTL : TTL)) delete d[k];
      return d;
    } catch (e) { return {}; }
  }
  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); }
    catch (e) { cache = {}; try { localStorage.removeItem(CACHE_KEY); } catch (e2) { /* ignorieren */ } }
  }
  function getC(k) { return Object.prototype.hasOwnProperty.call(cache, k) ? cache[k].v : undefined; }
  function setC(k, v) { cache[k] = { t: Date.now(), v }; }

  const exact = (name) => '!"' + name.replace(/"/g, '') + '"';
  const frontType = (c) => c.typeLine.split(' // ')[0];

  function typeFilter(c) {
    const t = frontType(c);
    if (/Land/.test(t)) return 't:land';
    if (/Creature/.test(t)) return 't:creature';
    if (/Instant|Sorcery/.test(t)) return '(t:instant or t:sorcery)';
    if (/Planeswalker/.test(t)) return 't:planeswalker';
    if (/Artifact/.test(t)) return 't:artifact';
    if (/Enchantment/.test(t)) return 't:enchantment';
    return '';
  }

  // Funktion (Index in TAGS) für mehrere Karten auf einmal bestimmen
  async function detectFunctions(cards, onStep) {
    const result = new Map();
    let open = [];
    for (const c of cards) {
      const hit = getC('f:' + norm(c.name));
      if (hit !== undefined) result.set(c.name, hit); else open.push(c);
    }
    if (open.length) {
      // alle Tags parallel abfragen, danach pro Karte den Tag mit höchster Priorität nehmen
      const chunks = [];
      for (let j = 0; j < open.length; j += 12) chunks.push(open.slice(j, j + 12));
      const hits = await Promise.all(TAGS.map(async (tag) => {
        const names = new Set();
        for (const chunk of chunks) {
          const res = await DA.scryfall.search(`otag:${tag.key} (${chunk.map((c) => exact(c.name)).join(' or ')})`);
          for (const c of res) names.add(norm(c.name));
        }
        onStep && onStep();
        return names;
      }));
      for (const c of open) {
        const i = hits.findIndex((set) => set.has(norm(c.name)));
        result.set(c.name, i);
        setC('f:' + norm(c.name), i);
      }
    }
    return result;
  }

  // Kandidaten mit gleicher Funktion, günstiger, in den Farben des Commanders
  async function alternatives(card, tagIdx, identity, maxEur) {
    const tag = TAGS[tagIdx];
    const parts = [
      `otag:${tag.key}`,
      `id<=${identity.length ? identity.join('') : 'C'}`,
      'legal:commander',
      `eur<${maxEur.toFixed(2)}`,
      `-${exact(card.name)}`,
    ];
    if (!/Land/.test(frontType(card))) parts.push(`mv<=${Math.ceil(card.cmc) + 1}`);
    if (tag.typed === 'permanent') parts.push('-t:instant -t:sorcery');   // gleiche Art (bleibt liegen), Typ egal
    else if (tag.typed) { const tf = typeFilter(card); if (tf) parts.push(tf); }
    if (!tag.ramp) parts.push('-otag:ramp');   // z. B. Mana-Steine nicht als „Kartenziehen“ vorschlagen
    const q = parts.join(' ');
    const k = 'a:' + q;
    let list = getC(k);
    if (list === undefined) {
      list = (await DA.scryfall.search(q, { order: 'edhrec' })).slice(0, 25);
      setC(k, list);
    }
    return list;
  }

  // Hauptfunktion
  //   rows: Deckzeilen, priceOf: Preis-Funktion, cmdNames, identity: ['U','G']
  //   opts: { maxPrice, top }
  async function analyze(rows, priceOf, cmdNames, identity, opts, onProgress) {
    const cmd = new Set(cmdNames.map(norm));
    const unique = new Map();
    for (const r of rows) {
      if (/Basic/.test(r.card.typeLine)) continue;
      const prev = unique.get(r.card.name);
      if (!prev || (priceOf(r) || 0) > (priceOf(prev) || 0)) unique.set(r.card.name, r);
    }
    const list = [...unique.values()];

    let n = 0;
    // teuerste Karten (ohne Commander) -> Funktion -> Alternativen
    const top = list
      .filter((r) => !cmd.has(norm(r.card.name)) && (priceOf(r) || 0) >= 2)
      .sort((a, b) => priceOf(b) - priceOf(a))
      .slice(0, opts.top || 10);

    let step = 0;
    const funcs = await detectFunctions(top.map((r) => r.card), () =>
      onProgress && onProgress(`Erkenne Kartenfunktionen … ${Math.round((++step / TAGS.length) * 100)} %`));

    n = 0;
    const items = await Promise.all(top.map(async (r) => {
      const price = priceOf(r);
      const tagIdx = funcs.get(r.card.name);
      let alts = [];
      if (tagIdx >= 0) {
        let maxEur = Math.max(0.5, price / 3);
        if (opts.maxPrice != null) maxEur = Math.min(maxEur, opts.maxPrice);
        alts = await alternatives(r.card, tagIdx, identity, maxEur);
      }
      onProgress && onProgress(`Suche Alternativen … ${++n}/${top.length}`);
      return { row: r, price, tag: tagIdx >= 0 ? TAGS[tagIdx] : null, alts };
    }));

    saveCache();
    return { items };
  }

  return { analyze };
})();
