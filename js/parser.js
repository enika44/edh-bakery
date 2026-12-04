// Liest eine Deckliste (Moxfield-Text-Export, MTGO/Arena-Format oder einfache Liste).
// Ergebnis: { entries: [{ qty, name, set, cn, finish, section, block, lines }], blocks }
//   lines:   Zeilennummern (ab 0) im Text, aus denen der Eintrag stammt – für „Tauschen“ / „Ins Deck“
//   set/cn:  Edition und Sammlernummer, z. B. "1 Sol Ring (CMR) 472" -> set "cmr", cn "472"
//   finish:  'nonfoil' | 'foil' (*F*) | 'etched' (*E*)
//   section: 'commander' | 'main' | 'companion'
//   block:   Index des Abschnitts zwischen Leerzeilen (für MTGO-Format: Commander am Ende)
window.DA = window.DA || {};

DA.parseDeckList = function (text) {
  const headerRe = /^(?:\/\/\s*)?(commanders?|deck|main|mainboard|sideboard|maybeboard|considering|companions?|tokens?|attractions?|stickers?)\s*:?\s*(?:\(\d+\))?$/i;
  const raw = [];
  let section = 'main';
  let block = 0;
  let pendingBlank = false;

  const allLines = String(text || '').split(/\r?\n/);
  for (let li = 0; li < allLines.length; li++) {
    const original = allLines[li];
    let line = original.trim();
    if (!line) { if (raw.length) pendingBlank = true; continue; }

    const h = line.match(headerRe);
    if (h) {
      const k = h[1].toLowerCase();
      if (k.startsWith('commander')) section = 'commander';
      else if (k.startsWith('companion')) section = 'companion';
      else if (/^(sideboard|maybeboard|considering|token|attraction|sticker)/.test(k)) section = 'ignore';
      else section = 'main';
      pendingBlank = false;
      continue;
    }
    if (line.startsWith('//') || line.startsWith('#')) continue;
    if (pendingBlank) { block++; pendingBlank = false; }
    if (section === 'ignore') continue;

    let qty = 1;
    const m = line.match(/^(\d+)\s*x?\s+(.+)$/i);
    if (m) { qty = parseInt(m[1], 10); line = m[2]; }

    const finish = /\s\*E\*/.test(line) ? 'etched' : /\s\*F\*/.test(line) ? 'foil' : 'nonfoil';
    line = line
      .replace(/\s\*[A-Z]+\*/g, '')        // *F* (Foil), *E* (Etched)
      .replace(/\s+#.*$/, '')              // Moxfield-Tags: #Ramp #!Draw
      .replace(/\s+\[[^\]]*\]\s*$/, '')    // [Kategorie]
      .trim();

    let set = null, cn = null;
    const pm = line.match(/^(.*?)\s+\(([A-Za-z0-9]{2,6})\)(?:\s+(\S+))?$/);
    if (pm) { line = pm[1].trim(); set = pm[2].toLowerCase(); cn = pm[3] || null; }

    if (line) raw.push({ qty, name: line, set, cn, finish, section, block, line: li });
  }

  // gleiche Karte in gleicher Version zusammenfassen
  const byKey = new Map();
  for (const e of raw) {
    const key = [e.name.toLowerCase(), e.set, e.cn, e.finish].join('|');
    const prev = byKey.get(key);
    if (prev) {
      prev.qty += e.qty;
      prev.lines.push(e.line);
      if (e.section === 'commander') prev.section = 'commander';
    } else {
      byKey.set(key, { ...e, key, lines: [e.line] });
    }
  }
  return { entries: [...byKey.values()], blocks: block + 1 };
};
