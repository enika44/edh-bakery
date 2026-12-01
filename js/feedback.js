// Bereich „Fazit“: baut aus allen Analyse-Ergebnissen einen kurzen Bewertungstext –
// regelbasiert, ohne KI. Ergebnis: Abschnitte (Titel + Text) und eine Fassung zum Kopieren (als Nachricht verschickbar).
window.DA = window.DA || {};

DA.feedback = (function () {
  const list = (arr, max = 3) => {
    const a = arr.slice(0, max);
    if (a.length <= 1) return a.join('');
    return a.slice(0, -1).join(', ') + ' und ' + a[a.length - 1];
  };
  const num = (v) => (Math.round(v * 100) / 100).toLocaleString('de-AT');

  // d: siehe renderFeedback() in app.js
  function build(d) {
    const { eur, pct } = d;
    const sections = [];
    const issues = [];        // Baustellen fürs Fazit
    const p = d.power, s = d.stats, T = d.targets;

    // ---------- Grundcharakter ----------
    const adj = [];
    if (s.avgMv <= 2.6) adj.push('schnelles');
    else if (s.avgMv >= 3.6) adj.push('eher langsames');
    if (d.combos && d.combos.included.length >= 3) adj.push('kombolastiges');
    const avg = d.avgTypes;
    if (avg && s.types.artifact >= (avg.artifact || 0) + 6) adj.push('artefaktlastiges');
    else if (avg && s.types.creature >= (avg.creature || 0) + 6) adj.push('kreaturenlastiges');
    else if (avg && s.types.instant + s.types.sorcery >= (avg.instant || 0) + (avg.sorcery || 0) + 6) adj.push('spruchlastiges');
    if (s.cats.interaction.length >= T.interaction.max) adj.push('interaktives');
    const character = adj.length ? `Ein ${adj.slice(0, 3).join(', ')} Deck` : 'Ein Deck';

    // ---------- Kurz gesagt ----------
    let compare = '';
    const b = d.edhBrackets;
    if (b) {
      const total = [1, 2, 3, 4, 5].reduce((x, k) => x + (b[k] || 0), 0);
      if (total) {
        const lower = [1, 2, 3, 4, 5].filter((k) => k < p.bracket).reduce((x, k) => x + (b[k] || 0), 0) / total;
        const higher = [1, 2, 3, 4, 5].filter((k) => k > p.bracket).reduce((x, k) => x + (b[k] || 0), 0) / total;
        if (lower >= 0.6) compare = `stärker als die meisten ${d.cmdShort}-Decks (${pct(lower)} liegen auf EDHREC darunter)`;
        else if (higher >= 0.6) compare = `gemütlicher als die meisten ${d.cmdShort}-Decks (${pct(higher)} liegen auf EDHREC darüber)`;
        else compare = `im typischen Bereich für ${d.cmdShort}`;
      }
    }
    let coverage = '';
    if (d.syn) {
      const c = d.syn.coverage;
      coverage = c >= 0.85 ? 'sehr nah an der typischen Strategie des Commanders'
        : c >= 0.65 ? 'deutlich an der typischen Strategie orientiert'
          : 'mit vielen eigenen Ideen abseits der üblichen Listen';
    }
    let short = `${character} auf Bracket ${p.bracket} (${p.info.name})`;
    if (compare) short += ` – ${compare}`;
    if (coverage) short += `, ${coverage}`;
    short += '.';
    if (d.warnings.length) {
      short += ` Achtung: ${d.warnings.length === 1 ? d.warnings[0] : d.warnings.length + ' Regelprobleme (siehe Übersicht)'}`;
      issues.push('Regelprobleme beheben');
    }
    sections.push({ title: 'Kurz gesagt', text: short });

    // ---------- Powerlevel ----------
    const pw = [`Bracket ${p.bracket} (${p.info.name}).`];
    const facts = [];
    if (p.gc.length) facts.push(`${p.gc.length} Game Changer (${list(p.gc.map((r) => r.card.name), 4)})`);
    else facts.push('keine Game Changer');
    if (p.tutors.length) facts.push(`${p.tutors.length} Tutoren`);
    if (p.fast.length) facts.push(`${p.fast.length}× schnelles Mana`);
    if (p.mld.length) facts.push(`Massen-Landzerstörung (${list(p.mld.map((r) => r.card.name))})`);
    if (p.extra.length) facts.push(`${p.extra.length} Extrazug-Karte(n)`);
    pw.push(facts.join(', ').replace(/^./, (c) => c.toUpperCase()) + '.');
    if (p.bracket >= 4) pw.push('Am Tisch vorher ansagen, damit alle wissen, worauf sie sich einlassen.');
    else if (p.bracket <= 2) pw.push('Passt gut in entspannte Runden.');
    sections.push({ title: 'Powerlevel', text: pw.join(' ') });

    // ---------- Kombos ----------
    if (d.combos) {
      const inc = d.combos.included, al = d.combos.almost;
      let t;
      if (!inc.length) t = 'Keine bekannten Kombos im Deck – es gewinnt über das reguläre Spiel.';
      else {
        const top = inc.slice(0, 2).map((c) => `${c.cards.join(' + ')}${c.results[0] ? ` (${c.results[0]})` : ''}`);
        t = inc.length === 1 ? `1 Kombo im Deck: ${top[0]}.` : `${inc.length} Kombos im Deck, z. B. ${top.join('; ')}.`;
        const two = inc.filter((c) => c.cards.length === 2).length;
        t += two ? ` ${two === 1 ? (inc.length === 1 ? 'Sie braucht' : 'Eine davon braucht') : two + ' davon brauchen'} nur zwei Karten – das ist schnell und schwer zu stoppen.`
          : ' Alle brauchen drei oder mehr Karten – robust, aber etwas aufwendiger zusammenzubauen.';
      }
      if (al.length) t += ` Bei ${al.length} weiteren fehlt nur eine Karte, z. B. ${al[0].missing} (für ${al[0].cards.filter((n) => n !== al[0].missing).join(' + ')}).`;
      if (d.combos.source !== 'spellbook') t += ' (Abgleich nur mit den beliebtesten Kombos.)';
      sections.push({ title: 'Kombos', text: t });
    }

    // ---------- Statistik ----------
    const st = [];
    st.push(`Ø Manakosten ${num(s.avgMv)} – ${s.avgMv <= 2.6 ? 'sehr effizient' : s.avgMv <= 3.3 ? 'im üblichen Rahmen' : 'eher hoch, der Start kann zäh werden'}.`);
    const ok = [], low = [], high = [];
    for (const [k, t] of Object.entries(T)) {
      if (t.noStatus || t.sub) continue;
      const n = s.cats[k].length;
      if (n < t.min) low.push(`${t.label} (${n} statt ${t.min}–${t.max})`);
      else if (n > t.max) high.push(`${t.label} (${n}, Richtwert ${t.min}–${t.max})`);
      else ok.push(t.label);
    }
    if (ok.length) st.push(`Im grünen Bereich: ${list(ok, 5)}.`);
    if (low.length) { st.push(`Zu wenig: ${list(low, 5)}.`); issues.push(...low.map((x) => 'mehr ' + x.split(' (')[0].replace(' gesamt', ''))); }
    if (high.length) st.push(`Überdurchschnittlich: ${list(high, 5)} – passt, wenn es zur Strategie gehört.`);
    if (s.cats.interaction.length >= T.interaction.min && s.cats.removal.length < T.removal.min) {
      st.push(`Genug Interaktion, aber nur ${s.cats.removal.length} Antworten auf bereits liegende Karten.`);
      issues.push('mehr gezieltes Removal');
    }
    const landsTotal = s.lands;
    st.push(`${landsTotal} Länder${s.mdfcLands ? ` (+ ${s.mdfcLands} doppelseitige)` : ''} – ${d.landLow ? `eher wenig (Richtwert ${d.landTarget})` : `passt (Richtwert ${d.landTarget})`}.`);
    if (d.landLow) issues.push('ein, zwei Länder mehr');
    const weakColors = d.identity.filter((c) => {
      const pipTotal = Object.values(s.pipSum).reduce((x, y) => x + y, 0) || 1;
      return s.pipSum[c] / pipTotal >= 0.15 && s.sources[c] < 12;
    });
    if (weakColors.length) {
      st.push(`Wenige Länder für ${weakColors.map((c) => d.colorName[c]).join(' und ')}.`);
      issues.push('mehr Quellen für ' + weakColors.map((c) => d.colorName[c]).join('/'));
    }
    if (avg) {
      const dev = [];
      const names = { creature: 'Kreaturen', artifact: 'Artefakte', enchantment: 'Verzauberungen', instant: 'Spontanzauber', sorcery: 'Hexereien' };
      for (const [k, n] of Object.entries(names)) {
        const a = avg[k] || 0;
        if (s.types[k] >= a + 6) dev.push(`mehr ${n} (${s.types[k]} statt Ø ${Math.round(a)})`);
        else if (s.types[k] <= a - 6) dev.push(`weniger ${n} (${s.types[k]} statt Ø ${Math.round(a)})`);
      }
      if (dev.length) st.push(`Im Vergleich zu anderen ${d.cmdShort}-Decks: ${list(dev, 3)}.`);
    }
    sections.push({ title: 'Statistik', text: st.join(' ') });

    // ---------- Synergie ----------
    let bestAdds = [];
    if (d.syn) {
      const sy = [`${pct(d.syn.coverage)} der Karten gehören zu den meistgespielten ${d.cmdShort}-Karten.`];
      const cuts = d.syn.cuts.filter((x) => d.roleOf(x.edh, x.row.card) === d.ROLES.weak).map((x) => x.row.card.name);
      if (cuts.length) {
        sy.push(`Am ehesten könnten ${list(cuts, 3)} raus.`);
        // nur eine Baustelle, wenn das Deck insgesamt wenig zur typischen Strategie passt
        if (cuts.length >= 6 && d.syn.coverage < 0.8) issues.push(`einige Karten, die kaum passen (z. B. ${cuts[0]})`);
      } else sy.push('Kaum Karten, die nicht zum Commander passen.');
      bestAdds = d.syn.adds
        .map((a) => ({ a, card: d.addCards.get(a.edh.name) }))
        .filter(({ a, card }) => { const r = d.roleOf(a.edh, card); return r === d.ROLES.core || r === d.ROLES.synergy; })
        .slice(0, 4);
      if (bestAdds.length) {
        sy.push(`Lohnende Ergänzungen: ${list(bestAdds.map(({ a, card }) =>
          `${a.edh.name} (${d.roleOf(a.edh, card).label}, ${pct(a.edh.inclusion)}${card && d.addPrice(card) != null ? ', ' + eur(d.addPrice(card)) : ''})`), 4)}.`);
      }
      sections.push({ title: 'Synergie', text: sy.join(' ') });
    }

    // ---------- Budget ----------
    if (d.budget) {
      const bu = [`Deckwert rund ${eur(d.value)}.`];
      const items = d.budget;
      if (items.length) {
        bu.push(`Die teuersten Karten: ${list(items.slice(0, 3).map((it) => `${it.row.card.name} (${eur(it.price)}${it.role ? ', ' + it.role.label : ''})`), 3)}.`);
        const key = (r) => r === d.ROLES.strong || r === d.ROLES.staple || r === d.ROLES.core || r === d.ROLES.synergy;
        const swaps = items.filter((it) => it.ranked.length && it.role && !key(it.role));
        if (swaps.length) {
          const save = swaps.reduce((x, it) => x + (it.price - d.addPrice(it.ranked[0].card)) * it.row.qty, 0);
          bu.push(`Sinnvoll sparen lässt sich bei ${list(swaps.map((it) => `${it.row.card.name} → ${it.ranked[0].card.name}`), 3)} – zusammen etwa ${eur(save)}.`);
        } else {
          bu.push('Die teuren Karten sind fast alle Staples oder Kernkarten – sparen ginge nur auf Kosten der Stärke.');
        }
      }
      sections.push({ title: 'Budget', text: bu.join(' ') });
    }

    // ---------- Fazit ----------
    let fazit;
    if (!issues.length) {
      fazit = 'Gut gebaut, kaum Baustellen.';
      if (bestAdds.length) fazit += ` Am meisten bringen ${list(bestAdds.slice(0, 2).map(({ a }) => a.edh.name), 2)}.`;
    } else {
      fazit = `Die größten Baustellen: ${list([...new Set(issues)], 3)}.`;
      if (bestAdds.length) fazit += ` Gute erste Schritte: ${list(bestAdds.slice(0, 2).map(({ a }) => a.edh.name), 2)}.`;
    }
    sections.push({ title: 'Empfehlung', text: fazit });   // „Empfehlung“, weil der ganze Bereich „Fazit“ heißt

    const plain = `*${d.title}*\n\n` + sections.map((x) => `*${x.title}:* ${x.text}`).join('\n\n');
    return { sections, plain };
  }

  // Auftrag für eine KI (z. B. claude.ai): alle Analysedaten kompakt + klare Anweisung.
  // Gleiche Daten wie build(), zusätzlich d.rows (Deckliste) und d.cmdNames.
  function buildPrompt(d) {
    const { eur, pct } = d;
    const p = d.power, s = d.stats, T = d.targets;
    const L = [];
    const cmd = d.cmdNames.join(' & ');

    L.push(`Du bist ein erfahrener Magic-Spieler (Format Commander/EDH) und gibst einem Freund ehrliches, konkretes Feedback zu seinem Deck.`);
    L.push(`Unten stehen die Deckliste und die Ergebnisse meiner Analyse-App (Daten von Scryfall, EDHREC und Commander Spellbook).`);
    L.push('');
    L.push('AUFGABE');
    L.push('Schreib eine Bewertung auf Deutsch, ca. 250–350 Wörter, locker und freundlich, geeignet zum Verschicken als Chat-Nachricht (*fett* erlaubt, keine Tabellen). Gliederung:');
    L.push('1. *Kurz gesagt* – Spielweise und Stärke in 1–2 Sätzen');
    L.push('2. *Stärken*');
    L.push('3. *Baustellen*');
    L.push('4. *Konkrete Vorschläge* – höchstens 5 Tausche im Format „raus → rein“ mit kurzer Begründung; Strategie und Powerlevel des Decks beibehalten, Preis beachten');
    L.push('5. *Fazit*');
    L.push('Hinweise: Karten mit „Passt kaum“ können bewusste Entscheidungen sein (z. B. Kombo-Teile, Meta-Karten) – nur vorschlagen, wenn es wirklich Sinn ergibt. Kombo-Teile nicht streichen. Keine Kartentexte erfinden; wenn du dir bei einer Karte unsicher bist, lass sie weg. Die Etiketten bedeuten: Kernkarte = typisch für diesen Commander, Synergiekarte = passt besonders, Staple = allgemein stark, Solide = regelmäßig gespielt, Geheimtipp = selten, aber passend, Passt kaum = selten und ohne Bezug.');
    L.push('');
    L.push(`DECK: ${d.deckName || cmd}`);
    L.push(`Commander: ${cmd}`);
    L.push(`Kartenzahl: ${d.rows.reduce((x, r) => x + r.qty, 0)} · Deckwert: ${eur(d.value)} (Cardmarket)`);
    if (d.warnings.length) L.push(`Regelprobleme: ${d.warnings.join(' | ')}`);
    L.push('');

    L.push('POWERLEVEL');
    L.push(`Geschätztes Bracket: ${p.bracket} (${p.info.name})`);
    L.push(`Begründung: ${p.reasons.join(' ')}`);
    L.push(`Game Changer (${p.gc.length}): ${p.gc.map((r) => r.card.name).join(', ') || '–'}`);
    L.push(`Tutoren (${p.tutors.length}): ${p.tutors.map((r) => r.card.name).join(', ') || '–'}`);
    L.push(`Schnelles Mana (${p.fast.length}): ${p.fast.map((r) => r.card.name).join(', ') || '–'}`);
    if (p.mld.length) L.push(`Massen-Landzerstörung: ${p.mld.map((r) => r.card.name).join(', ')}`);
    if (p.extra.length) L.push(`Extrazüge: ${p.extra.map((r) => r.card.name).join(', ')}`);
    const b = d.edhBrackets;
    if (b) {
      const total = [1, 2, 3, 4, 5].reduce((x, k) => x + (b[k] || 0), 0);
      if (total) L.push(`Verteilung der ${d.cmdShort}-Decks auf EDHREC: ${[1, 2, 3, 4, 5].map((k) => `B${k} ${pct((b[k] || 0) / total)}`).join(', ')}`);
    }
    L.push('');

    if (d.combos) {
      L.push(`KOMBOS (${d.combos.source === 'spellbook' ? 'vollständiger Abgleich' : 'nur die beliebtesten'})`);
      if (d.combos.included.length) {
        for (const c of d.combos.included.slice(0, 10)) L.push(`- ${c.cards.join(' + ')} → ${c.results.slice(0, 2).join(', ')}`);
      } else L.push('- keine im Deck');
      if (d.combos.almost.length) {
        L.push('Fehlt nur eine Karte (Auswahl):');
        for (const c of d.combos.almost.slice(0, 5)) L.push(`- ${c.cards.join(' + ')} (fehlt: ${c.missing}) → ${c.results[0] || ''}`);
      }
      L.push('');
    }

    L.push('STATISTIK');
    L.push(`Ø Manakosten (ohne Länder): ${num(s.avgMv)} · Länder: ${s.lands}${s.mdfcLands ? ' + ' + s.mdfcLands + ' doppelseitige' : ''} (Richtwert ${d.landTarget})`);
    L.push('Funktionen (Anzahl / Richtwert): ' + Object.entries(T).map(([k, t]) =>
      `${t.label.replace(/^davon /, '– ')} ${s.cats[k].length}${t.noStatus ? '' : t.max >= 99 ? ' / mind. ' + t.min : ' / ' + t.min + '–' + t.max}`).join('; '));
    const pipTotal = Object.values(s.pipSum).reduce((x, y) => x + y, 0) || 1;
    L.push('Farben (Anteil Manasymbole / Länder-Quellen): ' + d.identity.map((c) => `${d.colorName[c]} ${pct(s.pipSum[c] / pipTotal)} / ${s.sources[c]}`).join('; '));
    if (d.avgTypes) {
      const names = { creature: 'Kreaturen', instant: 'Spontanzauber', sorcery: 'Hexereien', artifact: 'Artefakte', enchantment: 'Verzauberungen', planeswalker: 'Planeswalker', land: 'Länder' };
      L.push('Kartentypen (Deck / Ø EDHREC): ' + Object.entries(names).map(([k, n]) => `${n} ${s.types[k]} / ${Math.round(d.avgTypes[k] || 0)}`).join('; '));
    }
    L.push('');

    if (d.syn) {
      L.push('SYNERGIE MIT DEM COMMANDER (EDHREC)');
      L.push(`${pct(d.syn.coverage)} der Karten gehören zu den meistgespielten ${d.cmdShort}-Karten.`);
      const cutList = d.syn.cuts.slice(0, 12).map((x) => {
        const r = d.roleOf(x.edh, x.row.card);
        return `${x.row.card.name} [${r.label}${x.edh ? ', ' + pct(x.edh.inclusion) : ', nicht in den Top-Listen'}]`;
      });
      L.push(`Selten gespielte Karten im Deck (Kombo-Teile und Staples schon ausgenommen): ${cutList.join('; ') || '–'}`);
      const adds = d.syn.adds
        .map((a) => ({ a, card: d.addCards.get(a.edh.name) }))
        .filter(({ a, card }) => d.roleOf(a.edh, card) !== d.ROLES.weak)
        .slice(0, 15)
        .map(({ a, card }) => `${a.edh.name} [${d.roleOf(a.edh, card).label}, ${pct(a.edh.inclusion)}, Syn. ${Math.round(a.edh.synergy * 100)} %${card && d.addPrice(card) != null ? ', ' + eur(d.addPrice(card)) : ''}]`);
      L.push(`Häufig gespielte Karten, die fehlen: ${adds.join('; ') || '–'}`);
      L.push('');
    }

    if (d.budget && d.budget.length) {
      L.push('TEUERSTE KARTEN UND GÜNSTIGERE ALTERNATIVEN');
      for (const it of d.budget) {
        const alt = it.ranked[0];
        L.push(`- ${it.row.card.name} ${eur(it.price)}${it.role ? ' [' + it.role.label + ']' : ''}${it.tag ? ', Funktion: ' + it.tag.label : ''}${alt ? ` → z. B. ${alt.card.name} ${eur(d.addPrice(alt.card))}` : ''}`);
      }
      L.push('');
    }

    L.push('DECKLISTE');
    const deckLines = d.rows
      .slice().sort((a, b) => a.card.name.localeCompare(b.card.name))
      .map((r) => `${r.qty} ${r.card.name}`);
    L.push(...deckLines);
    return L.join('\n');
  }

  return { build, buildPrompt };
})();
