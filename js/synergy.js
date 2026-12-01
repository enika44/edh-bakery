// Vergleicht ein Deck mit den EDHREC-Daten des Commanders.
//   cuts: Karten im Deck, die bei diesem Commander selten gespielt werden (Streich-Kandidaten)
//   adds: oft gespielte Karten, die im Deck fehlen (Ergänzungs-Kandidaten)
window.DA = window.DA || {};

DA.synergy = (function () {
  const norm = (s) => DA.scryfall.norm(s);

  function indexEdh(edh) {
    const map = new Map();
    for (const c of edh.cards) {
      map.set(norm(c.name), c);
      map.set(norm(c.name.split(' // ')[0]), c);
    }
    return map;
  }

  function lookup(index, name) {
    return index.get(norm(name)) || index.get(norm(name.split(' // ')[0])) || null;
  }

  // rows: Deckzeilen ({ card, qty, ... }); cmdNames: Namen der Commander
  // keep (optional): Kartennamen, die nie Streich-Kandidat sein sollen (z. B. Teile erkannter Kombos)
  function analyze(rows, cmdNames, edh, keep) {
    const keepSet = new Set((keep || []).map(norm));
    const index = indexEdh(edh);
    const deckNames = new Set();
    for (const r of rows) {
      deckNames.add(norm(r.card.name));
      deckNames.add(norm(r.card.name.split(' // ')[0]));
    }
    const cmdSet = new Set(cmdNames.map(norm));

    // --- Streich-Kandidaten ---
    const seen = new Set();
    const relevant = rows.filter((r) => {
      if (cmdSet.has(norm(r.card.name)) || /Basic/.test(r.card.typeLine)) return false;
      if (seen.has(r.card.name)) return false;
      seen.add(r.card.name);
      return true;
    });
    let matched = 0;
    const scored = relevant.map((r) => {
      const e = lookup(index, r.card.name);
      if (e) matched++;
      // unbekannte Karten: nach allgemeiner Beliebtheit (EDHREC-Rang) einordnen
      const score = e ? e.inclusion + e.synergy : -1 + 1 / Math.max(1, Math.log10((r.card.edhrecRank || 100000) + 10));
      return { row: r, edh: e, score };
    });
    // allgemein starke Karten (Top 300 in Commander oder Game Changer) sind keine Streich-Kandidaten,
    // auch wenn sie bei diesem Commander selten sind (meist wegen Preis/Powerlevel) – gleiche Regel wie „Starke Karte“ in app.js
    const strong = (c) => c.gameChanger || (c.edhrecRank != null && c.edhrecRank <= 300);
    const cuts = scored
      .filter((x) => (!x.edh || x.edh.inclusion < 0.2) && !strong(x.row.card) && !keepSet.has(norm(x.row.card.name)))
      .sort((a, b) => a.score - b.score)
      .slice(0, 15);

    // --- Ergänzungs-Kandidaten ---
    const adds = edh.cards
      .filter((c) => !deckNames.has(norm(c.name)) && !deckNames.has(norm(c.name.split(' // ')[0])))
      .filter((c) => !cmdSet.has(norm(c.name)))
      .map((c) => ({ edh: c, score: c.inclusion + c.synergy }))
      .sort((a, b) => b.score - a.score);

    return {
      cuts,
      adds,
      coverage: relevant.length ? matched / relevant.length : 0,
      lookup: (name) => lookup(index, name),
    };
  }

  return { analyze };
})();
