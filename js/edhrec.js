// EDHREC-Anbindung (inoffizielle JSON-Seiten, die edhrec.com selbst nutzt – kann sich ändern).
// Liefert pro Commander (optional Thema) die meistgespielten Karten mit Spielrate und Synergie.
window.DA = window.DA || {};

DA.edhrec = (function () {
  const BASE = 'https://json.edhrec.com/pages/commanders/';
  const CACHE_PREFIX = 'da.edhrec.v2.';
  const TTL = 3 * 24 * 60 * 60 * 1000;

  // EDHREC-Kartenlisten -> deutsche Kategorien
  const LISTS = {
    creatures: 'Kreaturen',
    instants: 'Spontanzauber',
    sorceries: 'Hexereien',
    utilityartifacts: 'Artefakte',
    manaartifacts: 'Mana-Artefakte',
    enchantments: 'Verzauberungen',
    planeswalkers: 'Planeswalker',
    battles: 'Schlachten',
    utilitylands: 'Spezial-Länder',
    lands: 'Länder',
  };

  function slug(name) {
    return String(name).split(' // ')[0].toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/['’,.!?:"]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function commanderSlug(commander, partner) {
    return partner ? slug(commander) + '-' + slug(partner) : slug(commander);
  }

  function pageUrl(cmdSlug, theme) {
    return 'https://edhrec.com/commanders/' + cmdSlug + (theme ? '/' + theme : '');
  }

  async function fetchJson(path) {
    let res;
    try { res = await fetch(BASE + path + '.json', { headers: { Accept: 'application/json' } }); }
    catch (e) { throw new Error('EDHREC ist nicht erreichbar.'); }
    if (res.status === 403 || res.status === 404) return null;
    if (!res.ok) throw new Error('EDHREC-Fehler ' + res.status);
    return res.json();
  }

  // Nur das Nötige behalten
  function slim(j, cmdSlug) {
    const dict = (j.container && j.container.json_dict) || {};
    const cards = new Map();
    for (const list of dict.cardlists || []) {
      const category = LISTS[list.tag] || null;
      for (const v of list.cardviews || []) {
        const prev = cards.get(v.name);
        if (prev) { if (!prev.category && category) prev.category = category; continue; }
        cards.set(v.name, {
          name: v.name,
          synergy: typeof v.synergy === 'number' ? v.synergy : 0,
          inclusion: v.potential_decks ? v.num_decks / v.potential_decks : 0,
          decks: v.num_decks || 0,
          category,
        });
      }
    }
    return {
      slug: cmdSlug,
      numDecks: (dict.card && dict.card.num_decks) || 0,
      brackets: j.bracket_counts || null,   // { "1": Anzahl, … "5": Anzahl }
      themes: (j.tag_counts || []).slice(0, 25).map((t) => ({ slug: t.slug, name: t.value, count: t.count })),
      avgTypes: {
        creature: j.creature, instant: j.instant, sorcery: j.sorcery, artifact: j.artifact,
        enchantment: j.enchantment, planeswalker: j.planeswalker, battle: j.battle,
        land: j.land, basic: j.basic, nonbasic: j.nonbasic,
      },
      cards: [...cards.values()],
    };
  }

  // Lädt die Commander-Seite (bei Partnern beide Reihenfolgen, Weiterleitungen werden verfolgt).
  // Rückgabe: Daten oder null, wenn EDHREC den Commander nicht kennt.
  async function load(commander, partner, theme) {
    const candidates = partner
      ? [commanderSlug(commander, partner), commanderSlug(partner, commander)]
      : [commanderSlug(commander)];

    for (const base of candidates) {
      const path = base + (theme ? '/' + theme : '');
      const key = CACHE_PREFIX + path;
      try {
        const hit = JSON.parse(localStorage.getItem(key) || 'null');
        if (hit && Date.now() - hit.t < TTL) return hit.d;
      } catch (e) { /* ignorieren */ }

      let j = await fetchJson(path);
      let finalSlug = base;
      if (j && j.redirect) {
        const target = j.redirect.replace(/^\/commanders\//, '');
        finalSlug = target.split('/')[0];
        j = await fetchJson(target);
      }
      if (!j || !j.container) continue;

      const d = slim(j, finalSlug);
      try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); }
      catch (e) { clearOld(); }
      return d;
    }
    return null;
  }

  function clearOld() {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CACHE_PREFIX)) localStorage.removeItem(k);
      }
    } catch (e) { /* ignorieren */ }
  }

  // beliebige EDHREC-Seite (z. B. 'combos/simic'), Weiterleitungen werden verfolgt; null wenn unbekannt
  async function page(path) {
    const get = async (p) => {
      let res;
      try { res = await fetch('https://json.edhrec.com/pages/' + p + '.json', { headers: { Accept: 'application/json' } }); }
      catch (e) { throw new Error('EDHREC ist nicht erreichbar.'); }
      if (res.status === 403 || res.status === 404) return null;
      if (!res.ok) throw new Error('EDHREC-Fehler ' + res.status);
      return res.json();
    };
    let j = await get(path);
    if (j && j.redirect) j = await get(j.redirect.replace(/^\//, ''));
    return j && j.container ? j : null;
  }

  return { load, slug, pageUrl, page, commanderSlug };
})();
