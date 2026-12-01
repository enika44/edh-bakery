// Kombos: EDHREC-Kombolisten (Daten von Commander Spellbook) für den Commander und seine Farbkombination
// laden und mit dem Deck abgleichen – komplett enthalten oder nur eine Karte fehlt.
// (Commander Spellbook selbst erlaubt Browser-Zugriffe nur von localhost, EDHREC von überall.)
window.DA = window.DA || {};

DA.combos = (function () {
  const CACHE_PREFIX = 'da.combos.v1.';
  const TTL = 3 * 24 * 60 * 60 * 1000;
  const norm = (s) => DA.scryfall.norm(s);

  const COLOR_SLUGS = {
    '': 'colorless', W: 'mono-white', U: 'mono-blue', B: 'mono-black', R: 'mono-red', G: 'mono-green',
    WU: 'azorius', UB: 'dimir', BR: 'rakdos', RG: 'gruul', WG: 'selesnya', WB: 'orzhov', UR: 'izzet', BG: 'golgari', WR: 'boros', UG: 'simic',
    WUB: 'esper', UBR: 'grixis', BRG: 'jund', WRG: 'naya', WUG: 'bant', WBG: 'abzan', WUR: 'jeskai', UBG: 'sultai', WBR: 'mardu', URG: 'temur',
    WUBR: 'yore-tiller', UBRG: 'glint-eye', WBRG: 'dune-brood', WURG: 'ink-treader', WUBG: 'witch-maw', WUBRG: 'five-color',
  };

  async function loadPage(path) {
    const key = CACHE_PREFIX + path;
    try {
      const hit = JSON.parse(localStorage.getItem(key) || 'null');
      if (hit && Date.now() - hit.t < TTL) return hit.d;
    } catch (e) { /* ignorieren */ }
    const j = await DA.edhrec.page(path);
    if (!j) return [];
    const list = [];
    for (const l of j.container.json_dict.cardlists || []) {
      const c = l.combo;
      if (!c || !l.cardviews) continue;
      list.push({
        id: c.comboId,
        cards: l.cardviews.map((v) => v.name),
        results: c.results || [],
        decks: c.count || 0,
        bracket: c.comboVote && c.comboVote.bracket ? String(c.comboVote.bracket) : null,
        prereq: c.nonCardPrerequisiteCount || 0,
      });
    }
    try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d: list })); } catch (e) { /* ignorieren */ }
    return list;
  }

  // Lädt Kombos für Commander (bzw. Partner-Paar) und Farbidentität, ohne Doppelte
  async function load(commander, partner, identity) {
    const pages = [];
    if (commander) {
      const slugs = partner
        ? [DA.edhrec.commanderSlug(commander, partner), DA.edhrec.commanderSlug(partner, commander)]
        : [DA.edhrec.commanderSlug(commander)];
      for (const s of slugs) {
        const l = await loadPage('combos/' + s);
        if (l.length) { pages.push(l); break; }
      }
    }
    const colorSlug = COLOR_SLUGS[['W', 'U', 'B', 'R', 'G'].filter((c) => identity.includes(c)).join('')];
    if (colorSlug) pages.push(await loadPage('combos/' + colorSlug));
    const byId = new Map();
    for (const l of pages) for (const c of l) if (!byId.has(c.id)) byId.set(c.id, c);
    return [...byId.values()];
  }

  // Commander Spellbook direkt (vollständig, mit Voraussetzungen). Klappt im Browser nur,
  // wenn die App über http://localhost läuft (Start-EDH-Brewery.bat) – sonst null.
  // Einstufungs-Kürzel von Spellbook. Angezeigt wird der Name; für das Powerlevel zählen nur
  // Ruthless/Spicy als „stark“ (Bracket 4+). Die übrigen Zahlen sind nur grobe Orientierung.
  const SB_TAGS = { R: ['Ruthless', '4-5'], S: ['Spicy', '4'], P: ['Powerful', '3'], O: ['Oddball', '3'], PA: ['Precon Appropriate', '2'], C: ['Casual', '2'], E: ['Exhibition', '1'] };

  async function spellbook(rows, cmdNames) {
    if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(location.origin)) return null;
    const commanders = cmdNames.map((n) => ({ card: n }));
    const main = rows.filter((r) => !cmdNames.includes(r.card.name)).map((r) => ({ card: r.card.name, quantity: r.qty }));
    let res;
    try {
      res = await fetch('https://backend.commanderspellbook.com/find-my-combos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ commanders, main }),
      });
    } catch (e) { return null; }
    if (!res.ok) return null;
    const j = await res.json();
    const r = j.results || {};
    const convert = (v) => {
      const tag = SB_TAGS[v.bracketTag];
      return {
        id: v.id,
        cards: (v.uses || []).map((u) => u.card.name),
        results: (v.produces || []).map((p) => p.feature && p.feature.name).filter(Boolean),
        decks: v.popularity || 0,
        bracket: tag ? tag[1] : null,
        tagName: tag ? tag[0] : null,
        prereq: [v.easyPrerequisites, v.notablePrerequisites].filter(Boolean).join('\n'),
      };
    };
    return { included: (r.included || []).map(convert), almostRaw: (r.almostIncluded || []).map(convert) };
  }

  // gleiche Kartenkombination nur einmal (Varianten mit anderen Voraussetzungen zusammenfassen)
  function dedupe(list) {
    const seen = new Map();
    for (const c of list) {
      const key = c.cards.map(norm).sort().join('+') + (c.missing ? '|' + norm(c.missing) : '');
      const prev = seen.get(key);
      if (!prev || c.decks > prev.decks) seen.set(key, c);
    }
    return [...seen.values()];
  }

  // Abgleich mit dem Deck
  function match(combos, rows) {
    const inDeck = new Set();
    for (const r of rows) {
      inDeck.add(norm(r.card.name));
      inDeck.add(norm(r.card.name.split(' // ')[0]));
    }
    const has = (n) => inDeck.has(norm(n)) || inDeck.has(norm(n.split(' // ')[0]));
    const included = [];
    const almost = [];
    for (const c of combos) {
      const missing = c.cards.filter((n) => !has(n));
      if (missing.length === 0) included.push(c);
      else if (missing.length === 1 && c.cards.length > 1) almost.push({ ...c, missing: missing[0] });
    }
    const byPopularity = (a, b) => b.decks - a.decks;
    return { included: dedupe(included).sort(byPopularity), almost: dedupe(almost).sort(byPopularity), source: 'edhrec' };
  }

  // Spellbook-Ergebnis in dasselbe Format bringen
  function fromSpellbook(sb, rows) {
    const inDeck = new Set(rows.map((r) => norm(r.card.name)));
    const almost = sb.almostRaw.map((c) => {
      const missing = c.cards.filter((n) => !inDeck.has(norm(n)));
      return missing.length === 1 ? { ...c, missing: missing[0] } : null;
    }).filter(Boolean);
    const byPopularity = (a, b) => b.decks - a.decks;
    return { included: dedupe(sb.included).sort(byPopularity), almost: dedupe(almost).sort(byPopularity), source: 'spellbook' };
  }

  const linkFor = (c) => 'https://commanderspellbook.com/combo/' + encodeURIComponent(c.id) + '/';

  return { load, match, spellbook, fromSpellbook, linkFor };
})();
