// Powerlevel: Einschätzung des Commander-Brackets (offizielles System von Wizards of the Coast, 1–5)
// anhand von Game Changern, Massen-Landzerstörung, Extrazügen, Tutoren und schnellem Mana.
// 2-Karten-Kombos fehlen noch (kommen mit Commander Spellbook).
window.DA = window.DA || {};

DA.power = (function () {
  const CACHE_KEY = 'da.power.v1';
  const TTL = 30 * 24 * 60 * 60 * 1000;
  const norm = (s) => DA.scryfall.norm(s);

  const BRACKETS = {
    1: { name: 'Exhibition', text: 'Thema und Spaß stehen im Vordergrund, sehr niedrige Stärke.' },
    2: { name: 'Core', text: 'Wie ein gut gebautes Precon: keine Game Changer, keine frühen Kombos.' },
    3: { name: 'Upgraded', text: 'Deutlich verbessert: bis zu 3 Game Changer, keine frühen 2-Karten-Kombos.' },
    4: { name: 'Optimized', text: 'Hohe Stärke ohne Einschränkungen – nur die Bannliste gilt.' },
    5: { name: 'cEDH', text: 'Kompetitiv: auf Turnier-Meta und maximale Effizienz ausgelegt.' },
  };

  // Listen von Scryfall (Oracle-Tags), 30 Tage gespeichert
  async function list(tag) {
    try {
      const hit = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')[tag];
      if (hit && Date.now() - hit.t < TTL) return new Set(hit.d);
    } catch (e) { /* ignorieren */ }
    const cards = await DA.scryfall.search(`otag:${tag}`, {}, 3);
    const names = cards.map((c) => norm(c.name));
    try {
      const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
      all[tag] = { t: Date.now(), d: names };
      localStorage.setItem(CACHE_KEY, JSON.stringify(all));
    } catch (e) { /* ignorieren */ }
    return new Set(names);
  }

  let lists = null;
  async function ready() {
    if (lists) return;
    const [mld, extra] = await Promise.all([list('mass-land-denial'), list('extra-turn')]);
    lists = { mld, extra };
  }

  const strip = (t) => t.replace(/\([^)]*\)/g, ' ');

  // Tutor = sucht eine beliebige / nicht-Land-Karte aus der Bibliothek (Länder-Suche zählt als Ramp)
  function isTutor(c) {
    const text = strip(c.oracle);
    const re = /search your library for ([^.]*)/gi;
    let m;
    while ((m = re.exec(text))) {
      const what = m[1];
      if (/\bcard/.test(what) && !/\bland|\b(Plains|Island|Swamp|Mountain|Forest|Gate)\b/i.test(what)) return true;
    }
    return false;
  }

  // Schnelles Mana: Mana für 0–1 Mana (Sol Ring, Mana Crypt, Mox …, Rituale) und ein paar Sonderfälle
  const FAST_EXTRA = new Set(['ancient tomb', 'gemstone caverns', 'simian spirit guide', 'elvish spirit guide', 'mana vault', 'grim monolith']);
  function isFastMana(c) {
    if (FAST_EXTRA.has(norm(c.name))) return true;
    const t = c.typeLine.split(' // ')[0];
    if (/Land|Creature/.test(t)) return false;
    const text = strip(c.oracle);
    if (!(c.cmc <= 1 && /\bAdd (\{|one|two|three|X\b)/.test(text) && !/charge counter/.test(text))) return false;
    // Fähigkeit, die selbst Mana kostet (z. B. Chromatic Star „{1}, {T}, Sacrifice: Add one mana …“), filtert nur – kein Mana-Gewinn
    const m = text.match(/([^\n.]*?):\s*Add\b/);
    if (m && /\{(\d+|[WUBRGC])\}/.test(m[1])) return false;
    return true;
  }

  // comboMatch (optional): { included: [...] } aus DA.combos.match
  function analyze(rows, cmdNames, comboMatch) {
    const seen = new Set();
    const cards = [];
    for (const r of rows) if (!seen.has(r.card.name)) { seen.add(r.card.name); cards.push(r); }
    const has = (set, c) => set.has(norm(c.name)) || set.has(norm(c.name.split(' // ')[0]));

    const gc = cards.filter((r) => r.card.gameChanger);
    const mld = lists ? cards.filter((r) => has(lists.mld, r.card)) : [];
    const extra = lists ? cards.filter((r) => has(lists.extra, r.card)) : [];
    const tutors = cards.filter((r) => isTutor(r.card));
    const fast = cards.filter((r) => isFastMana(r.card));
    const nonland = rows.filter((r) => !/Land/.test(r.card.typeLine.split(' // ')[0]) && !cmdNames.includes(r.card.name));
    const nonlandCount = nonland.reduce((s, r) => s + r.qty, 0);
    const avgMv = nonlandCount ? nonland.reduce((s, r) => s + r.card.cmc * r.qty, 0) / nonlandCount : 0;

    // Einstufung mit Begründung
    let bracket = 2;
    const reasons = [];
    if (gc.length === 0) reasons.push('Keine Game Changer – passt zu Bracket 1–2.');
    else if (gc.length <= 3) { bracket = 3; reasons.push(`${gc.length} Game Changer – Bracket 3 erlaubt bis zu 3.`); }
    else { bracket = 4; reasons.push(`${gc.length} Game Changer – mehr als 3 bedeutet mindestens Bracket 4.`); }
    if (mld.length) { bracket = Math.max(bracket, 4); reasons.push(`Massen-Landzerstörung (${mld.length}) ist erst ab Bracket 4 vorgesehen.`); }
    if (extra.length >= 3) { bracket = Math.max(bracket, 4); reasons.push(`${extra.length} Extrazug-Karten – Gefahr von Extrazug-Ketten, eher Bracket 4.`); }
    else if (extra.length) reasons.push(`${extra.length} Extrazug-Karte(n) – in Bracket 1–3 erlaubt, solange sie nicht hintereinander gespielt werden.`);
    if (bracket === 2 && tutors.length >= 4) { bracket = 3; reasons.push(`${tutors.length} Tutoren – für Bracket 2 eher viele, daher eher Bracket 3.`); }
    if (bracket === 2 && fast.length >= 3) { bracket = 3; reasons.push(`${fast.length}× schnelles Mana – eher Bracket 3.`); }
    // Kombos: 2-Karten-Kombos gibt es in Bracket 1–2 nicht; als stark bewertete (4–5) eher ab Bracket 4
    const combos = comboMatch ? comboMatch.included : [];
    const twoCard = combos.filter((c) => c.cards.length === 2);
    const strong = combos.filter((c) => c.bracket && /^[45]/.test(c.bracket));
    if (strong.length) {
      bracket = Math.max(bracket, 4);
      reasons.push(`${strong.length} Kombo(s), die die Community als Bracket 4–5 einstuft (z. B. ${strong[0].cards.join(' + ')}).`);
    } else if (twoCard.length) {
      bracket = Math.max(bracket, 3);
      reasons.push(`${twoCard.length} 2-Karten-Kombo(s) im Deck – in Bracket 1–2 nicht vorgesehen, in 3 nur wenn sie nicht früh im Spiel kommen.`);
    } else if (combos.length) {
      reasons.push(`${combos.length} Kombo(s) aus 3 oder mehr Karten im Deck.`);
    }
    let cedhHint = false;
    if (bracket >= 4 && gc.length >= 6 && fast.length >= 4 && tutors.length >= 5) {
      cedhHint = true;
      reasons.push('Viele Game Changer, Tutoren und schnelles Mana – Richtung cEDH (Bracket 5) möglich.');
    }

    return { bracket, info: BRACKETS[bracket], reasons, cedhHint, gc, mld, extra, tutors, fast, avgMv, combos };
  }

  return { ready, analyze, BRACKETS };
})();
