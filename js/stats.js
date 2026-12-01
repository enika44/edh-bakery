// Basisstatistik: Manakurve, Kategorien (Ramp, Kartenziehen, Removal …), Länder, Farben vs. Manaquellen.
// Alles wird aus Kartentext und Typzeile berechnet – ohne zusätzliche Abfragen.
window.DA = window.DA || {};

DA.stats = (function () {
  const COLORS = ['W', 'U', 'B', 'R', 'G'];
  const BASIC = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };

  // Richtwerte für ein typisches Commander-Deck (gängige Deckbau-Faustregeln)
  // Interaktion = gezieltes Removal + Counterspells; davon sollten einige liegende Karten beantworten können.
  const TARGETS = {
    ramp: { label: 'Ramp', min: 10, max: 14 },
    draw: { label: 'Kartenziehen', min: 10, max: 15 },
    interaction: { label: 'Interaktion gesamt', min: 10, max: 15 },
    removal: { label: 'davon gezieltes Removal', min: 5, max: 99, sub: true, hint: 'Antworten auf bereits liegende Karten' },
    counters: { label: 'davon Counterspells', min: 0, max: 99, sub: true, noStatus: true },
    wipes: { label: 'Boardwipes', min: 2, max: 4 },
  };

  const strip = (t) => t.replace(/\([^)]*\)/g, ' ');
  const front = (c) => c.typeLine.split(' // ')[0];
  const isLandFront = (c) => /Land/.test(front(c));
  const backIsLand = (c) => !isLandFront(c) && c.faces && c.faces.length > 1 && /Land/.test(c.faces[1].typeLine);

  const RE = {
    ramp: [
      /\bAdd (\{|one mana|two mana|three mana|X mana|an amount of)/i,
      /search your library for [^.]*\blands?\b[^.]*onto the battlefield/i,
      /put (a|an|up to \w+|that) [^.]*\bland cards? [^.]*onto the battlefield/i,
      /play an additional land|play two additional lands|additional lands?\b/i,
      /create [^.]*\bTreasure tokens?/i,
    ],
    draw: [
      /(^|[.,:\n]|then|you|and|may)\s*draws? (a|an|one|two|three|four|five|six|seven|X|that many|cards equal|\w+ additional) cards?\b/i,
      /exile the top [^.]*cards? of your library[^.]*you may (play|cast)/i,
      /\bdraws? cards equal to\b/i,
    ],
    removal: [
      /(destroy|exile) (up to (one|two|three|\w+) )?(other )?target (\w+ )?(creature|artifact|enchantment|planeswalker|permanent|nonland|battle)/i,
      /return (up to \w+ )?(other )?target (nonland )?(creature|permanent|artifact|enchantment|planeswalker)[^.]* to (its|their) owner'?s'? hands?/i,
      /deals? (\d+|X|damage equal[^.]*) (damage )?to (any target|target creature|target planeswalker|target creature or planeswalker|up to)/i,
      /\bfights? (target|another target|up to)/i,
      /target creature (an opponent controls )?gets -\d|target creature gets -X/i,
      // „Edikte“: Gegner opfert eine Kreatur (z. B. Rise of the Witch-king) – gezielt, kein Boardwipe
      /(each opponent|each other player|each player|target player|target opponent) sacrifices (a|an|one|two|three|that many|\w+ (other )?)\s*(creature|nonland permanent|artifact|enchantment|planeswalker|attacking)/i,
    ],
    wipes: [
      // ohne Einschränkung auf einzelne Kampfgegner: „exile all creatures blocked by Wall of Nets“ ist kein Boardwipe
      /(destroy|exile) (all|each) (other )?(creatures?|nonland permanents?|artifacts?|enchantments?|permanents|planeswalkers|nonland|attacking)(?![^.]*\b(blocked by|blocking (it|this|him|her)|it blocked|blocked this turn|dealt damage (to|by) (it|this)|this creature (blocked|dealt damage)))/i,
      /return (all|each) [^.]*to (their|its) owners?'? hands?/i,
      /all (other )?creatures get -/i,
      /deals? (\d+|X) damage to each (creature|other creature|creature and)/i,
      /each (player|opponent) sacrifices all\b/i,   // nur „opfert alle …“ ist ein Boardwipe
    ],
    counters: [/\bcounter target\b/i],
  };

  function categorize(c) {
    // doppelseitige Karten mit Land-Rückseite: nur die Vorderseite zählt (die Rückseite ist „nur“ ein Land)
    const text = strip(backIsLand(c) ? c.faces[0].oracle : c.oracle);
    const out = [];
    for (const key of Object.keys(RE)) {
      if (key === 'ramp' && isLandFront(c)) continue;          // Länder selbst sind kein Ramp
      if (RE[key].some((re) => re.test(text))) out.push(key);
    }
    // Wipes sind kein gezieltes Removal
    if (out.includes('wipes') && out.includes('removal') && ![RE.removal[0], RE.removal[1], RE.removal[5]].some((re) => re.test(text))) {
      out.splice(out.indexOf('removal'), 1);
    }
    // Überladen (z. B. Cyclonic Rift): gezielt ODER für alle – zählt als beides
    if (/\bOverload\b/.test(text) && out.includes('removal') && !out.includes('wipes')) out.push('wipes');
    return out;
  }

  // Farbanforderung: Manasymbole in den Kosten (Hybrid zählt halb für jede Farbe)
  function pips(cost) {
    const res = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    for (const m of (cost || '').matchAll(/\{([^}]+)\}/g)) {
      const parts = m[1].split('/').filter((p) => COLORS.includes(p));
      for (const p of parts) res[p] += 1 / parts.length;
    }
    return res;
  }

  // Welche Farben kann ein Land erzeugen?
  function landColors(c, identity) {
    const set = new Set();
    const text = strip(c.oracle);
    const tl = c.faces && backIsLand(c) ? c.faces[1].typeLine + ' ' + c.faces[1].oracle : c.typeLine + ' ' + text;
    for (const [t, col] of Object.entries(BASIC)) if (new RegExp(`\\b${t}\\b`).test(tl)) set.add(col);
    for (const m of tl.matchAll(/\{([WUBRG])\}/g)) set.add(m[1]);
    if (/any colou?r|any one colou?r|commander's color identity|mana of any type|search your library for a basic land/i.test(tl)) identity.forEach((x) => set.add(x));
    return [...set].filter((x) => identity.includes(x));
  }

  function analyze(rows, cmdNames, identity) {
    const curve = new Array(8).fill(0);           // 0 … 6, 7+
    const cats = { ramp: [], draw: [], removal: [], wipes: [], counters: [] };
    const types = { creature: 0, instant: 0, sorcery: 0, artifact: 0, enchantment: 0, planeswalker: 0, battle: 0, land: 0 };
    const pipSum = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    const sources = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    let lands = 0, mdfcLands = 0, nonland = 0, mvSum = 0;

    for (const r of rows) {
      const c = r.card;
      const isCmd = cmdNames.includes(c.name);
      const ft = front(c);
      // eine Hauptkategorie pro Karte (wie bei EDHREC): Kreatur vor Artefakt usw.
      if (!isCmd) {
        const main = ['Creature', 'Planeswalker', 'Battle', 'Land', 'Instant', 'Sorcery', 'Artifact', 'Enchantment'].find((t) => ft.includes(t));
        if (main) types[main.toLowerCase()] += r.qty;
      }

      if (isLandFront(c)) {
        lands += r.qty;
        for (const col of landColors(c, identity)) sources[col] += r.qty;
      } else {
        if (backIsLand(c)) {
          mdfcLands += r.qty;
          for (const col of landColors(c, identity)) sources[col] += r.qty;
        }
        if (!isCmd) {
          nonland += r.qty;
          mvSum += c.cmc * r.qty;
          curve[Math.min(7, Math.round(c.cmc))] += r.qty;
        }
        const cost = c.faces && c.layout !== 'split' ? c.faces[0].manaCost : c.manaCost;
        const p = pips(cost);
        for (const col of COLORS) pipSum[col] += p[col] * r.qty;
      }
      if (!isCmd) for (const k of categorize(c)) cats[k].push(r);
    }

    // Interaktion gesamt: jede Karte nur einmal, auch wenn sie Removal und Counterspell ist
    const seen = new Set();
    cats.interaction = [...cats.removal, ...cats.counters].filter((r) => (seen.has(r.card.name) ? false : seen.add(r.card.name)));

    return { curve, avgMv: nonland ? mvSum / nonland : 0, cats, types, lands, mdfcLands, pipSum, sources };
  }

  return { analyze, categorize, TARGETS, COLORS };
})();
