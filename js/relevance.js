// Prüft, ob eine vorgeschlagene Karte im Deck überhaupt Sinn ergibt.
// Beispiel: „Zombie Master“ (stärkt andere Zombies) ist nur sinnvoll, wenn das Deck genug Zombies hat.
window.DA = window.DA || {};

DA.relevance = (function () {
  const MIN_TRIBE = 8;      // so viele Karten eines Kreaturentyps braucht das Deck
  const MIN_EQUIPMENT = 4;
  const MIN_VEHICLE = 3;
  const MIN_AURA = 8;       // Auren (bzw. Auren + Ausrüstungen + Fahrzeuge, wenn die Karte alle nennt)

  // unregelmäßige Mehrzahl in englischen Kartentexten
  const PLURALS = { Elf: 'Elves', Dwarf: 'Dwarves', Wolf: 'Wolves', Werewolf: 'Werewolves', Mouse: 'Mice', Fungus: 'Fungi', Ox: 'Oxen' };

  let types = null;     // Liste aller Kreaturentypen (von Scryfall)
  let typeRe = null;

  async function ready() {
    if (types) return;
    const list = await DA.scryfall.catalog('creature-types');
    types = list.filter((t) => /^[A-Z]/.test(t));
    // längere Namen zuerst, damit z. B. „Elf Warrior“ nicht nur als „Elf“ erkannt wird
    const alts = types.slice().sort((a, b) => b.length - a.length).map((t) => {
      const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return PLURALS[t] ? `${esc}|${PLURALS[t]}` : `${esc}(?:e?s)?`;
    });
    typeRe = new RegExp(`\\b(${alts.join('|')})\\b`, 'g');
  }

  function singular(word) {
    for (const [s, p] of Object.entries(PLURALS)) if (word === p) return s;
    if (types.includes(word)) return word;
    if (word.endsWith('es') && types.includes(word.slice(0, -2))) return word.slice(0, -2);
    if (word.endsWith('s') && types.includes(word.slice(0, -1))) return word.slice(0, -1);
    return word;
  }

  const isChangeling = (c) => /\bChangeling\b/.test(c.oracle);

  function subtypes(card) {
    const out = [];
    for (const tl of card.typeLine.split(' // ')) {
      const [left, right] = tl.split(' — ');
      if (right && /Creature|Kindred|Tribal/.test(left)) out.push(...right.split(' '));
    }
    return out;
  }

  // Kreaturentypen, auf die sich ein Kartentext bezieht – ohne Erinnerungstext,
  // ohne eigenen Namen und ohne Sätze, in denen nur Spielsteine (Tokens) erzeugt werden
  function referencedTypes(card) {
    if (!typeRe) return [];
    let text = card.oracle.replace(/\([^)]*\)/g, ' ');
    for (const n of card.name.split(' // ')) text = text.split(n).join(' ');
    const found = new Set();
    for (const sentence of text.split(/[.\n]/)) {
      if (/\btoken/i.test(sentence)) continue;                      // erzeugt nur Spielsteine
      if (/\bbecomes?\b|\bbase power\b|\bis an? [^,]*\bcreature\b/i.test(sentence)) continue; // macht etwas ZU diesem Typ
      for (const m of sentence.matchAll(typeRe)) {
        if (sentence.slice(Math.max(0, m.index - 4), m.index).toLowerCase() === 'non-') continue; // „non-Horror“
        found.add(singular(m[1]));
      }
    }
    return [...found];
  }

  // Karten, die Kreaturen zu allen (oder einem frei gewählten) Kreaturtypen machen:
  // Omo („is every creature type“), Maskwood Nexus, Arcane Adaptation, Conspiracy, Mirror Entity …
  const ALL_TYPES_RE = /\b(?:is|are) every creature type\b|\ball creature types\b|\bare the chosen (?:creature )?type\b/i;
  const grantsAllTypes = (c) => ALL_TYPES_RE.test(c.oracle.replace(/\([^)]*\)/g, ' '));

  // Bedingungen im Kartentext: Die Karte funktioniert nur, wenn das Deck genug davon hat.
  // need: Muster in der vorgeschlagenen Karte · have: zählt passende Karten im Deck · min: Mindestanzahl
  const DEPENDENCIES = [
    {
      key: 'tokens', reason: 'braucht Spielstein-Erzeuger (Tokens)', min: 6,
      need: /created a token this turn|for each token|\btokens? you control\b|whenever (one or more |a )?tokens?\b|if you control (a|an|\w+ or more) tokens?/i,
      // „Amass“ zählt nicht: erzeugt nur beim ersten Mal ein Army-Token, danach nur +1/+1-Marken darauf
      // (z. B. Saruman, the White Hand) – für „created a token this turn“ also kein verlässlicher Erzeuger
      have: (c, t) => /\bcreate[sd]?\b[^.]*\btokens?\b/i.test(t) || /\bincubate\b|\binvestigate\b/i.test(t),
    },
    {
      key: 'artifacts', reason: 'braucht viele Artefakte', min: 12,
      need: /\bmetalcraft\b|\baffinity for artifacts\b|for each artifact you control|if you control (an?|two|three|\w+ or more) artifacts?|\bartifacts you control\b|whenever (an|another) artifact (you control )?enters/i,
      have: (c) => /Artifact/.test(c.typeLine),
    },
    {
      key: 'enchantments', reason: 'braucht viele Verzauberungen', min: 10,
      need: /\bconstellation\b|for each enchantment you control|if you control (an?|two|three|\w+ or more) enchantments?|\benchantments you control\b|whenever (an|another) enchantment (you control )?enters/i,
      have: (c) => /Enchantment/.test(c.typeLine),
    },
    {
      key: 'spells', reason: 'braucht viele Spontanzauber/Hexereien', min: 15,
      need: /\bmagecraft\b|whenever you cast (an|your first) instant or sorcery|instant and sorcery spells you (cast|control)|\bprowess\b/i,
      have: (c) => /Instant|Sorcery/.test(c.typeLine.split(' // ')[0]),
    },
    {
      key: 'counters', reason: 'braucht +1/+1-Marken', min: 8,
      need: /with (a|one or more) \+1\/\+1 counters? on (it|them)|for each \+1\/\+1 counter|whenever one or more \+1\/\+1 counters/i,
      have: (c, t) => /\+1\/\+1 counters?/i.test(t),
    },
    {
      key: 'lifegain', reason: 'braucht Lebensgewinn', min: 6,
      need: /whenever you gain life|if you gained life this turn|for each 1 life you gained/i,
      have: (c, t) => /\bgains? \d+ life|\bgain (X|that much) life|\blifelink\b/i.test(t),
    },
  ];

  // Deck einmal auswerten
  function context(rows, cmdNames) {
    const tribe = new Map();
    const add = (t, n) => tribe.set(t, (tribe.get(t) || 0) + n);
    const deps = {};
    for (const d of DEPENDENCIES) deps[d.key] = 0;
    for (const r of rows) {
      const text = r.card.oracle.replace(/\([^)]*\)/g, ' ');
      const isCmd = cmdNames.includes(r.card.name);
      for (const d of DEPENDENCIES) if (d.have(r.card, text)) deps[d.key] += isCmd ? 100 : r.qty; // Commander zählt voll
    }
    let equipment = 0, vehicles = 0, changelings = 0, auras = 0;
    let allTypes = null;          // Begründung, warum Stammeskarten immer passen
    const enablers = [];
    for (const r of rows) {
      const c = r.card;
      const isCmd = cmdNames.includes(c.name);
      if (/Equipment/.test(c.typeLine)) equipment += r.qty;
      if (/Vehicle/.test(c.typeLine)) vehicles += r.qty;
      if (/\bAura\b/.test(c.typeLine)) auras += r.qty;
      if (grantsAllTypes(c)) {
        if (isCmd) allTypes = `${c.name} macht Kreaturen zu allen Kreaturtypen`;
        else enablers.push(c.name);
      }
      if (isChangeling(c)) {
        if (isCmd && !allTypes) allTypes = `${c.name} ist Changeling-Commander`;
        changelings += r.qty;
        continue;                                       // Changelings allein zählen nicht als Stammes-Basis
      }
      for (const t of subtypes(c)) add(t, isCmd ? 100 : r.qty);
      for (const t of referencedTypes(c)) add(t, isCmd ? 100 : 1); // z. B. Karten, die Zombies erzeugen oder stärken
    }
    // ohne passenden Commander: mehrere solcher Karten im Deck, oder eine plus einige Changelings
    if (!allTypes && (enablers.length >= 2 || (enablers.length >= 1 && changelings >= 4))) {
      allTypes = `${enablers.join(', ')} im Deck` + (enablers.length < 2 ? ` (+ ${changelings} Changelings)` : '');
    }
    return { tribe, equipment, vehicles, auras, allTypes, deps };
  }

  // { ok: true } oder { ok: false, reason: 'braucht Zombies' }
  function check(card, ctx) {
    if (!ctx) return { ok: true };
    if (!ctx.allTypes) for (const t of referencedTypes(card)) {
      if ((ctx.tribe.get(t) || 0) < MIN_TRIBE) return { ok: false, reason: `braucht ${PLURALS[t] || t + 's'}` };
    }
    // nur echte Abhängigkeiten („equipped creature“, „Equipment you control“, „for each Equipment“ …),
    // nicht bloße Erwähnungen wie „Auras, Equipment, and creatures you control gain hexproof“
    const text = card.oracle.replace(/\([^)]*\)/g, ' ');
    const needsEquipment = /\bequipped creature\b|\bEquipment you control\b|\b(?:for each|target|an?) Equipment\b|\bEquipment spells?\b/i.test(text);
    const needsVehicle = /\bVehicles? you control\b|\b(?:for each|target|an?) Vehicle\b|\bcrews?\b/i.test(text);
    if (!/Equipment/.test(card.typeLine) && needsEquipment && ctx.equipment < MIN_EQUIPMENT) {
      return { ok: false, reason: 'braucht Ausrüstungen' };
    }
    if (!/Vehicle/.test(card.typeLine) && needsVehicle && ctx.vehicles < MIN_VEHICLE) {
      return { ok: false, reason: 'braucht Fahrzeuge' };
    }
    // Auren (z. B. Sram: „Whenever you cast an Aura, Equipment, or Vehicle spell …“).
    // Nur Sätze, die eine Abhängigkeit ausdrücken; der eigene Text einer Aura („Enchanted creature gets …“) zählt nicht.
    if (!/\bAura\b/.test(card.typeLine)) {
      for (const s of text.split(/[.\n]/)) {
        // echte Abhängigkeit: „cast an Aura …“, „Aura(s) you control“, „Aura spells“, „Auras attached“, „for each Aura“
        if (!/\bcast an? Aura\b|\bAuras? (you control|spells?|attached)\b|\bfor each Aura\b|\benchanted creatures? you control\b/i.test(s)) continue;
        const kinds = ['Aura', 'Equipment', 'Vehicle'].filter((k) => new RegExp('\\b' + k).test(s));
        const have = (kinds.includes('Aura') ? ctx.auras || 0 : 0)
          + (kinds.includes('Equipment') ? ctx.equipment : 0)
          + (kinds.includes('Vehicle') ? ctx.vehicles : 0);
        if (have < MIN_AURA) return { ok: false, reason: kinds.length > 1 ? 'braucht Auren/Ausrüstungen' : 'braucht Auren' };
      }
    }
    if (ctx.deps) {
      for (const d of DEPENDENCIES) {
        if (d.need.test(text) && ctx.deps[d.key] < d.min) return { ok: false, reason: d.reason };
      }
    }
    return { ok: true };
  }

  return { ready, context, check };
})();
