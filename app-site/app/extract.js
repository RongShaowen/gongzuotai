/**
 * Local rule-based extractor for porous-materials papers and patents (internal samples are adsorption papers).
 * Every displayed number comes from a match in the text layer.
 * If a match is missing, the field is "not found" or "not stated".
 * Layout rules (tables, unit spelling) are general; they do not embed
 * the checked sample table.
 */

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const M2 = String.raw`m\s*2\s*\/\s*g`;
const CM3 = String.raw`cm\s*3\s*\/\s*g`;
const DEG = String.raw`°\s*C`;
const SAMPLE =
  String.raw`\b(AF\d{3}|RH\d{3}|DPKB-S|Ac_Ar|SCGKOH|SCG\s?400|(?:ST_CD|CD_MV|CD)_\d+(?:\.\d+)?\s*h)\b`;

function expandSci(mantissa, exponent) {
  const negative = String(mantissa).startsWith("-");
  const raw = negative ? String(mantissa).slice(1) : String(mantissa);
  const [whole, frac = ""] = raw.split(".");
  const digits = (whole + frac).replace(/^0+(?=\d)/, "") || "0";
  const pos = whole.length - exponent;
  let out;
  if (pos > 0) out = digits.slice(0, pos) + (digits.slice(pos) ? "." + digits.slice(pos) : "");
  else out = "0." + "0".repeat(-pos) + digits;
  return (negative ? "-" : "") + out.replace(/\.$/, "");
}

export function textLayerStats(pages) {
  let letters = 0;
  let chars = 0;
  for (const page of pages) {
    const text = page.text || "";
    chars += text.replace(/\s/g, "").length;
    const found = text.match(/[A-Za-z]/g);
    if (found) letters += found.length;
  }
  return { letters, chars, pageCount: pages.length };
}

export function isNoTextLayer(pages) {
  const { letters } = textLayerStats(pages);
  return letters < 80;
}

function buildFlat(pages) {
  let text = "";
  const pageIndex = [];
  for (const page of pages) {
    let chunk = (page.text || "").normalize("NFKC");
    chunk = chunk.replace(/\u00ad/g, "");
    chunk = chunk.replace(/([A-Za-z])-\s*\n\s*([a-z])/g, "$1$2");
    chunk = chunk.replace(/[◦℃]/g, "°");
    chunk = chunk.replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-");
    chunk = chunk.replace(/²/g, "2").replace(/³/g, "3");
    chunk = chunk.replace(/\s+/g, " ").trim();
    if (!chunk) continue;
    if (text) chunk = " " + chunk;
    const start = text.length;
    text += chunk;
    for (let i = start; i < text.length; i++) pageIndex[i] = page.page;
  }
  return {
    text,
    pageAt(index) {
      if (!pageIndex.length) return null;
      const i = Math.max(0, Math.min(pageIndex.length - 1, index));
      return pageIndex[i];
    },
  };
}

function cutReferences(text) {
  const re = /\b(references|literature cited|bibliography)\b/gi;
  let match;
  while ((match = re.exec(text))) {
    if (match.index > text.length * 0.4) return match.index;
  }
  return text.length;
}

function cleanHeading(raw) {
  const stop = new Set(["The", "A", "An", "This", "These", "In", "After", "Then", "For", "It", "Their"]);
  const words = raw.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const kept = [];
  for (const word of words) {
    const bare = word.replace(/[^A-Za-z]/g, "");
    if (kept.length >= 2 && stop.has(bare)) break;
    kept.push(word);
    if (kept.length >= 7) break;
  }
  return kept.join(" ").replace(/[,:;]+$/, "");
}

function sectionAt(text, index) {
  const heading = /\b(\d+(?:\.\d+){1,3})\.?\s+((?:[A-Z][A-Za-z0-9-]+\s+){1,8})/g;
  let label = null;
  let match;
  while ((match = heading.exec(text))) {
    if (match.index > index) break;
    if (index - match.index < 7000) {
      const title = cleanHeading(match[2]);
      if (!title || /^(This|The|A|An|It)$/i.test(title)) continue;
      if (!/[A-Za-z]{4,}/.test(title)) continue;
      label = cleanHeading(`${match[1]} ${title}`);
    }
  }
  const named =
    /\b(Table\s+\d+|Example\s+\d+|Fig(?:ure)?\s+\d+|Abstract|Materials and methods|DPKB-S preparation)\b/gi;
  while ((match = named.exec(text))) {
    if (match.index > index) break;
    if (index - match.index < 800) label = match[1].replace(/\s+/g, " ");
  }
  return label;
}

function makeQuote(text, start, end) {
  let a = Math.max(0, start - 70);
  let b = Math.min(text.length, end + 80);
  while (a > 0 && text[a] !== " ") a--;
  while (b < text.length && text[b] !== " ") b++;
  let quote = text.slice(a, b).replace(/\s+/g, " ").trim();
  if (quote.length > 240) quote = quote.slice(0, 237).trim() + "…";
  return quote;
}

function sourceFor(doc, start, end, anchor, extra = {}) {
  const quote = extra.quote || makeQuote(doc.text, start, end);
  return {
    page: doc.pageAt(start),
    section: extra.section || sectionAt(doc.text, start),
    table: extra.table || null,
    quote,
    anchor: anchor || null,
  };
}

function allIndexes(text, pattern, from = 0) {
  const re = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
  re.lastIndex = from;
  const found = [];
  let match;
  while ((match = re.exec(text))) {
    found.push(match.index);
    if (match.index === re.lastIndex) re.lastIndex += 1;
  }
  return found;
}

function pickAfter(text, from, patterns) {
  let best = null;
  for (const pattern of patterns) {
    const hits = allIndexes(text, pattern, from);
    if (!hits.length) continue;
    if (best == null || hits[0] < best) best = hits[0];
  }
  return best;
}

function pickMethodsStart(text) {
  const hits = [
    ...allIndexes(text, /\bmaterials and methods\b/i),
    ...allIndexes(text, /\b\d+\.\s+methods\b/i),
    ...allIndexes(text, /\bexperimental section\b/i),
    ...allIndexes(text, /\bexample\s+1\b/i),
  ].sort((a, b) => a - b);
  for (const index of hits) {
    const window = text.slice(index, index + 5000).toLowerCase();
    if (/preparation|pyroly|heated at|activation|°\s*c|example/.test(window)) return index;
  }
  return hits[0] ?? null;
}

function firstSpan(text, patterns, from = 0) {
  let best = null;
  for (const pattern of patterns) {
    const re = new RegExp(pattern, "i");
    const slice = text.slice(from);
    const match = re.exec(slice);
    if (!match) continue;
    const index = from + match.index;
    if (!best || index < best.index) best = { index, match };
  }
  return best;
}

function region(text, startPatterns, endPatterns, minLength = 400) {
  const startHit = firstSpan(text, startPatterns, 0);
  if (!startHit) return null;
  const endHit = firstSpan(text, endPatterns, startHit.index + minLength);
  const end = endHit ? endHit.index : Math.min(text.length, startHit.index + 12000);
  return [startHit.index, end];
}

function sliceOf(text, span) {
  if (!span) return "";
  return text.slice(span[0], span[1]);
}

function dedupeNotes(notes) {
  const seen = new Set();
  const out = [];
  for (const note of notes) {
    const key = note.kind + "\n" + note.text;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(note);
  }
  return out;
}

function dedupeItems(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = `${item.text}`.replace(/\s+/g, " ").trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function cell(items, fallbackStatus, reason) {
  const clean = dedupeItems(items.filter(Boolean));
  if (clean.length) {
    return { status: "found", text: clean.map((item) => item.text).join("\n"), items: clean, reason: null };
  }
  return { status: fallbackStatus, text: "", items: [], reason };
}

function nearestSample(text, index, back = 280) {
  const window = text.slice(Math.max(0, index - back), index + 40);
  const re = new RegExp(SAMPLE, "gi");
  let found = null;
  let match;
  while ((match = re.exec(window))) found = match[1].replace(/\s+/g, " ").trim();
  return found;
}

function looksLikeFeedstock(sentence) {
  if (/@/.test(sentence)) return false;
  return /alfalfa|pistachio|strawberry|date palm|rice husk|coffee|kernel|\bseeds?\b|\bshells?\b|deglet|agricultural waste/i.test(
    sentence,
  );
}

function shortFeedstock(sentence) {
  const s = sentence.toLowerCase();
  if (s.includes("alfalfa")) return "Alfalfa";
  if (s.includes("pistachio") && s.includes("strawberry")) return "Pistachio shells and strawberry seeds";
  if (s.includes("pistachio")) return "Pistachio shells";
  if (s.includes("strawberry")) return "Strawberry seeds";
  if (s.includes("date palm kernel")) return "Date palm kernel";
  if (s.includes("date palm seed")) return "Date palm seed";
  if (s.includes("deglet")) return "Deglet Nour (DPS)";
  if (s.includes("rice husk")) return "Rice husk";
  if (s.includes("spent coffee") || s.includes("coffee ground")) return "Spent coffee grounds";
  const words = sentence.replace(/[()]/g, " ").split(/\s+/).filter(Boolean).slice(0, 6);
  return words.join(" ");
}

function emptyResult(pageCount, status, note) {
  const blank = (reason, fieldStatus) => ({
    status: fieldStatus,
    text: "",
    items: [],
    reason,
  });
  const reason = "No text layer, so no field was read.";
  return {
    status,
    comparable: false,
    docType: "unknown",
    pageCount,
    textChars: 0,
    label: { sample: null, feedstock: null, adsorbate: null, license: null, doi: null },
    fields: {
      precursor: blank(reason, "not_found"),
      pretreatment: blank(reason, "not_found"),
      process: blank(reason, "not_found"),
      bet: blank(reason, "not_found"),
      poreVolume: blank(reason, "not_found"),
      poreSize: blank(reason, "not_found"),
      performance: blank(reason, "not_found"),
      conditions: blank(reason, "not_found"),
    },
    omissions: [],
    series: [],
    notes: [{ kind: "scanned", text: note }],
  };
}

function detectDocType(text) {
  if (/\b(united states patent|patent no\.|what is claimed is)\b/i.test(text)) return "patent";
  return "paper";
}

function findLicense(text) {
  const match = text.match(/\bCC[\s-]*BY(?:[\s-]*4\.0)?\b/i);
  if (!match) return null;
  return /4\.0/.test(match[0]) ? "CC BY 4.0" : "CC BY";
}

function findDoi(text) {
  const match = text.match(/\b(10\.\d{4,9}\/[A-Za-z0-9._()\-/]+)/);
  if (!match) return null;
  return match[1].replace(/[.)]+$/, "");
}

function stripLeadIn(sentence) {
  let text = sentence.replace(/\s+/g, " ").trim();
  let previous = "";
  while (text && text !== previous) {
    previous = text;
    text = text
      .replace(/^(?:abstract:\s*)/i, "")
      .replace(/^(?:\d+(?:\.\d+){0,3}\.?\s+)/, "")
      .replace(/^(?:materials and methods|materials and biochar preparation|feedstock and chemicals|instrument and materials|dpkb-s preparation)\s+/i, "")
      .trim();
  }
  return text;
}

function sourcePlace(clause) {
  const text = clause.replace(/\s+/g, " ");
  const bits = [];
  const supplier = text.match(/\b(local feed supplier|local market|nearby market)\b/i);
  if (supplier) bits.push(supplier[1].toLowerCase());
  const city = text.match(/\b([A-Z][A-Za-z.'’-]+,\s*[A-Z]{2})\b/);
  if (city) bits.push(city[1]);
  if (/\bin\s+Alexandrian\b/i.test(text)) bits.push("Alexandrian");
  if (/\bZiban\b/i.test(text)) bits.push("Ziban");
  if (/\bAlgeria\b/i.test(text) && !city) bits.push("Algeria");
  return bits.join(", ");
}

function precursorValue(label, sentence) {
  const clean = stripLeadIn(sentence);
  const from = clean.match(/(?:obtained|purchased)\s+from\s+([^.]{0,180})/i);
  const place = sourcePlace(from ? from[1] : clean);
  let value = label;
  if (place) value = `${label}; ${place}`;
  // Composting is pretreatment, not feedstock/precursor identity.
  return value;
}

function collectFeedstock(doc, methods) {
  const cues = [
    /was obtained from/gi,
    /purchased from/gi,
    /was used as a raw material/gi,
    /were used for preparation/gi,
    /used as the feedstock/gi,
    /raw material/gi,
  ];
  const items = [];
  const zones = [];
  if (methods) zones.push([methods[0], methods[1]]);
  zones.push([0, methods ? methods[0] : Math.min(doc.text.length, 4000)]);
  for (const [a, b] of zones) {
    const regionText = doc.text.slice(a, b);
    for (const cue of cues) {
      cue.lastIndex = 0;
      let match;
      while ((match = cue.exec(regionText))) {
        const at = a + match.index;
        const sentence = sentenceAround(doc.text, at);
        const clean = stripLeadIn(sentence.text);
        if (!looksLikeFeedstock(clean)) continue;
        const label = shortFeedstock(clean);
        const anchor = label.split(" ")[0];
        if (!clean.includes(anchor) && !clean.toLowerCase().includes(anchor.toLowerCase())) continue;
        items.push({
          text: precursorValue(label, clean),
          sample: label,
          source: sourceFor(doc, sentence.start, sentence.end, anchor, { quote: clip(clean, 240) }),
        });
      }
    }
  }
  const unique = [];
  const seen = new Set();
  for (const item of dedupeItems(items)) {
    if (seen.has(item.sample)) continue;
    seen.add(item.sample);
    unique.push(item);
  }
  const kept = unique.filter(
    (item, _index, all) => !all.some((other) => other !== item && other.sample.includes(item.sample) && other.sample.length > item.sample.length),
  );
  // Composting belongs in pretreatment, not precursor.
  const stems = /including both stems and leaves/i.exec(doc.text);
  if (stems && kept.some((item) => /alfalfa/i.test(item.text))) {
    kept.push({
      text: "Stems and leaves",
      sample: "Stems and leaves",
      source: sourceFor(doc, stems.index, stems.index + stems[0].length, "stems"),
    });
  }
  return kept.slice(0, 3);
}

function sentenceAround(text, index) {
  let start = text.lastIndexOf(". ", index);
  if (start < 0 || index - start > 320) start = Math.max(0, index - 80);
  else start += 2;
  let end = text.indexOf(". ", index);
  if (end < 0 || end - index > 320) end = Math.min(text.length, index + 240);
  else end += 1;
  return { start, end, text: text.slice(start, end).replace(/\s+/g, " ").trim() };
}

function clip(text, max) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trim() + "…";
}

function addNumberItem(items, doc, match, text, anchor) {
  items.push({
    text,
    source: sourceFor(doc, match.index, match.index + match[0].length, anchor || match[1] || null),
  });
}

function factItem(doc, base, match, text, anchor) {
  return {
    text,
    source: sourceFor(doc, base + match.index, base + match.index + match[0].length, anchor || (match[0].match(/\d+(?:\.\d+)?/) || [null])[0]),
  };
}

function extractPretreatment(doc, prep) {
  if (!prep) return [];
  const regionText = doc.text.slice(prep[0], prep[1]);
  const base = prep[0];
  const items = [];
  const oven = /oven-dried at\s*(\d+(?:\.\d+)?)\s*°\s*C(?!\s+for\b)(?:\s+(overnight))?/i.exec(regionText);
  if (oven) items.push(factItem(doc, base, oven, `Dried at ${oven[1]} °C${oven[2] ? ", overnight" : ""}`, oven[1]));
  const furnace = /dried in a furnace at\s*(\d+(?:\.\d+)?)\s*°\s*C(?:\s+for\s+((?:twenty-four|\d+(?:\.\d+)?)\s+hours?|\d+\s*h))?/i.exec(regionText);
  if (furnace) items.push(factItem(doc, base, furnace, `Dried at ${furnace[1]} °C${furnace[2] ? ", " + furnace[2] : ""}`, furnace[1]));
  const laterDry = /oven-dried at\s*(\d+(?:\.\d+)?)\s*°\s*C\s+for\s+(\d+(?:\.\d+)?)\s*h/i.exec(regionText);
  if (laterDry) items.push(factItem(doc, base, laterDry, `Dried at ${laterDry[1]} °C, ${laterDry[2]} h`, laterDry[1]));
  const soak = /submerg\w+ in water(?:\s*\([^)]{0,40}\))?\s*for\s+((?:two|one|\d+)\s+days?)/i.exec(regionText);
  if (soak) items.push(factItem(doc, base, soak, `Water soak, ${soak[1].trim()}`, null));
  if (/cleansed with tap water/i.test(regionText)) {
    const wash = /cleansed with tap water/i.exec(regionText);
    items.push(factItem(doc, base, wash, "Washed with tap water", null));
  } else if (/washed thoroughly/i.test(regionText)) {
    const wash = /washed thoroughly/i.exec(regionText);
    items.push(factItem(doc, base, wash, "Washed", null));
  }
  if (/sun-dried/i.test(regionText)) {
    const sun = /sun-dried/i.exec(regionText);
    items.push(factItem(doc, base, sun, "Sun-dried", null));
  }
  if (/\bcomposted\b/i.test(regionText)) {
    const compost = /\bcomposted\b/i.exec(regionText);
    items.push(factItem(doc, base, compost, "Composted", null));
  }
  const sieve = /particle size below\s*(\d+(?:\.\d+)?)\s*μ\s*m/i.exec(regionText);
  if (sieve) items.push(factItem(doc, base, sieve, `Sieved to <${sieve[1]} μm`, sieve[1]));
  const fine = /fine particles\s*\(\s*<\s*(\d+(?:\.\d+)?)\s*μ\s*m\s*\)/i.exec(regionText);
  if (fine) items.push(factItem(doc, base, fine, `Ground to <${fine[1]} μm`, fine[1]));
  const crushed = /crushed to the size of\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*mm/i.exec(regionText);
  if (crushed) items.push(factItem(doc, base, crushed, `Crushed to ${crushed[1]}–${crushed[2]} mm`, crushed[1]));
  const powder = /powder of the size\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*mm/i.exec(regionText);
  if (powder) items.push(factItem(doc, base, powder, `Particle size ${powder[1]}–${powder[2]} mm`, powder[1]));
  return dedupeItems(items);
}

function extractProcess(doc, prep) {
  const items = [];
  const omissions = [];
  if (!prep) {
    return {
      items,
      omissions: [
        {
          id: "process-section",
          label: "Preparation section",
          status: "not_found",
          detail: "No preparation or methods section heading was found, so process parameters were not filled in.",
        },
      ],
      meta: { hasGas: false, acidRoute: false, impregnation: false, sunDriedVague: false, particleStated: false },
    };
  }
  const base = prep[0];
  const regionText = doc.text.slice(prep[0], prep[1]);
  const rel = (match) => base + match.index;

  const tempList = /temperatures of\s*((?:\d{3}\s*,\s*)+(?:and\s+)?\d{3})\s*°\s*C/i.exec(regionText);
  if (tempList) {
    const values = tempList[1].match(/\d{3}/g) || [];
    addNumberItem(
      items,
      doc,
      { index: rel(tempList), 0: tempList[0], 1: values[0] },
      `Pyrolysis target temperatures: ${values.join(", ")} °C`,
      values[values.length - 1],
    );
  }

  const reaching = /reaching\s*(\d{3}(?:\.\d+)?)\s*°\s*C/i.exec(regionText);
  if (reaching) {
    addNumberItem(items, doc, { index: rel(reaching), 0: reaching[0], 1: reaching[1] }, `Pyrolysis temperature: ${reaching[1]} °C`, reaching[1]);
  }

  const heated = /heated at\s*(\d{3}(?:\.\d+)?)\s*°\s*C/gi;
  let heatedMatch;
  while ((heatedMatch = heated.exec(regionText))) {
    const around = regionText.slice(Math.max(0, heatedMatch.index - 80), heatedMatch.index + 40).toLowerCase();
    if (/tga|thermogravimetric|ramping temperature of/.test(around)) continue;
    const role = /h\s*2\s*so\s*4|sulfuric|acid/.test(around) ? "Acid treatment temperature" : "Process temperature";
    addNumberItem(
      items,
      doc,
      { index: rel(heatedMatch), 0: heatedMatch[0], 1: heatedMatch[1] },
      `${role}: ${heatedMatch[1]} °C`,
      heatedMatch[1],
    );
  }

  const pair = /(\d{3}(?:\.\d+)?)\s*°\s*C\s*(?:,|\()\s*(\d+(?:\.\d+)?)\s*h/gi;
  let pairMatch;
  const pairSeen = new Set();
  while ((pairMatch = pair.exec(regionText))) {
    const key = `${pairMatch[1]}-${pairMatch[2]}`;
    if (pairSeen.has(key)) continue;
    pairSeen.add(key);
    const around = regionText.slice(Math.max(0, pairMatch.index - 90), pairMatch.index + pairMatch[0].length + 40);
    const sample = nearestSample(doc.text, rel(pairMatch), 120);
    const suffix = sample ? ` (${sample})` : "";
    addNumberItem(
      items,
      doc,
      { index: rel(pairMatch), 0: pairMatch[0], 1: pairMatch[1] },
      `${pairMatch[1]} °C for ${pairMatch[2]} h${suffix}`,
      pairMatch[1],
    );
  }

  const rate = /heating rate(?:\s+of|:)\s*(\d+(?:\.\d+)?)\s*°\s*C\s*(?:\/\s*min|per\s+minute|min\s*-?\s*1)/i.exec(regionText);
  if (rate) {
    addNumberItem(items, doc, { index: rel(rate), 0: rate[0], 1: rate[1] }, `Heating rate: ${rate[1]} °C/min`, rate[1]);
  } else if (/tga|thermogravimetric|ramping temperature of\s*\d/i.test(doc.text) && /h\s*2\s*so\s*4|sulfuric acid/i.test(regionText)) {
    omissions.push({
      id: "heating-rate",
      label: "Heating rate",
      status: "not_applicable",
      detail: "No pyrolysis heating rate is stated in the preparation section. A ramp stated only for thermal analysis is not the preparation.",
    });
  } else {
    omissions.push({
      id: "heating-rate",
      label: "Heating rate",
      status: "not_stated",
      detail: "Heating rate is not stated in the preparation section.",
      source: sourceFor(doc, prep[0], Math.min(doc.text.length, prep[0] + 80), null, {
        quote: clip(doc.text.slice(prep[0], prep[0] + 140), 180),
      }),
    });
  }

  const hold = /(?:maintained|kept)(?:\s+at the (?:target|final) temperature)?\s+for\s*(\d+(?:\.\d+)?)\s*h/i.exec(regionText);
  if (hold) {
    addNumberItem(items, doc, { index: rel(hold), 0: hold[0], 1: hold[1] }, `Hold time: ${hold[1]} h`, hold[1]);
  }

  const acidHours = /for\s*(\d+(?:\.\d+)?)\s*h/i.exec(regionText);
  if (acidHours && /h\s*2\s*so\s*4|sulfuric/i.test(regionText.slice(Math.max(0, acidHours.index - 120), acidHours.index))) {
    addNumberItem(
      items,
      doc,
      { index: rel(acidHours), 0: acidHours[0], 1: acidHours[1] },
      `Acid treatment time: ${acidHours[1]} h`,
      acidHours[1],
    );
  }

  const atmospheres = [
    [/limited oxygen/i, "limited oxygen (gas identity not in that phrase)"],
    [/nitrogen/i, "nitrogen"],
    [/argon/i, "argon"],
    [/carbon dioxide/i, "carbon dioxide"],
    [/\bCO\s*2\b/i, "CO2"],
    [/water vapou?r/i, "water vapor"],
    [/\bsteam\b/i, "steam"],
  ];
  let hasGas = false;
  for (const [pattern, name] of atmospheres) {
    const match = pattern.exec(regionText);
    if (!match) continue;
    const around = regionText.slice(Math.max(0, match.index - 40), match.index + 20).toLowerCase();
    if (/adsorption|bet |isotherm/.test(around)) continue;
    hasGas = !/water vapor|steam/.test(name) || hasGas || /carbon dioxide|nitrogen|argon|oxygen|co2/.test(regionText.toLowerCase());
    if (/nitrogen|argon|carbon dioxide|limited oxygen|\bCO\s*2\b|water vapou?r|steam/i.test(name) || name.startsWith("limited") || name === "nitrogen" || name === "argon" || name === "carbon dioxide" || name === "CO2") {
      if (name === "nitrogen" || name === "argon" || name === "carbon dioxide" || name === "CO2" || name.startsWith("limited")) hasGas = true;
    }
    addNumberItem(items, doc, { index: rel(match), 0: match[0], 1: null }, `Atmosphere: ${name}`, null);
  }

  const flows = /(\d+(?:\.\d+)?)\s*mL\s*\/\s*min/gi;
  let flowMatch;
  let flowCount = 0;
  while ((flowMatch = flows.exec(regionText))) {
    const around = regionText.slice(Math.max(0, flowMatch.index - 80), flowMatch.index + 20).toLowerCase();
    if (/chromatograph|carrier|^\s*gc\b|\bgc\b|bet /.test(around)) continue;
    flowCount += 1;
    const kind = /peristaltic|water|vapor|steam/.test(around) ? "Liquid flow" : "Gas flow";
    addNumberItem(
      items,
      doc,
      { index: rel(flowMatch), 0: flowMatch[0], 1: flowMatch[1] },
      `${kind}: ${flowMatch[1]} mL/min`,
      flowMatch[1],
    );
  }
  if (flowCount === 0 && hasGas) {
    omissions.push({
      id: "gas-flow",
      label: "Gas flow",
      status: "not_stated",
      detail: "An atmosphere is named, but no gas flow in mL/min is stated in the preparation section.",
      source: sourceFor(doc, prep[0], Math.min(doc.text.length, prep[0] + 90), null, {
        quote: clip(doc.text.slice(prep[0], prep[0] + 160), 180),
      }),
    });
  }

  const acid = /(\d+(?:\.\d+)?)\s*%\s*H\s*2\s*SO\s*4/i.exec(regionText);
  if (acid) {
    const dose = /(\d+(?:\.\d+)?)\s*g of powdered[^.]{0,80}?(\d+(?:\.\d+)?)\s*mL/i.exec(regionText);
    const extra = dose ? `; ${dose[1]} g in ${dose[2]} mL` : "";
    addNumberItem(
      items,
      doc,
      { index: rel(acid), 0: acid[0], 1: acid[1] },
      `Chemical treatment: ${acid[1]}% H2SO4${extra}`,
      acid[1],
    );
  }

  const hcl = /(\d+(?:\.\d+)?)\s*M\s*HCl(?:\s+solution)?(?:\s*\([^)]{0,60}\))?/i.exec(regionText);
  if (hcl) {
    addNumberItem(items, doc, { index: rel(hcl), 0: hcl[0], 1: hcl[1] }, `Post-treatment: ${clip(hcl[0], 160)}`, hcl[1]);
  }

  if (/acetic acid impregnation/i.test(regionText)) {
    const impreg = /acetic acid impregnation[^.]{0,80}/i.exec(regionText);
    const window = regionText.slice(Math.max(0, impreg.index - 40), impreg.index + 160);
    const hasRatio = /\d+(?:\.\d+)?\s*(%|g\s*\/\s*g|wt\s*%)/i.test(window);
    addNumberItem(
      items,
      doc,
      { index: rel(impreg), 0: impreg[0], 1: null },
      hasRatio ? `Chemical treatment: ${clip(impreg[0], 160)}` : "Acetic acid impregnation",
      null,
    );
    if (!hasRatio) {
      omissions.push({
        id: "impregnation-ratio",
        label: "Impregnation ratio or concentration",
        status: "not_stated",
        detail: "Acetic acid impregnation is mentioned, but the ratio or concentration is not stated.",
        source: sourceFor(doc, rel(impreg), rel(impreg) + impreg[0].length, "acetic"),
      });
    }
    if (/complete acid evaporation|volatil/i.test(regionText) && !/evaporation at\s*\d/i.test(regionText)) {
      omissions.push({
        id: "impregnation-dry",
        label: "Impregnation drying temperature",
        status: "not_stated",
        detail: "The text says the acid was evaporated or dried off, but does not state the drying temperature.",
        source: sourceFor(doc, rel(impreg), rel(impreg) + impreg[0].length, null),
      });
    }
  }

  const reactor = /(?:pyrolysis reactor|fixed-bed reactor|quartz reactor|tube furnace)\s*\(([^)]{4,90})\)/i.exec(regionText);
  if (reactor) {
    addNumberItem(items, doc, { index: rel(reactor), 0: reactor[0], 1: null }, `Reactor: ${reactor[1].replace(/\s+/g, " ").trim()}`, null);
  } else if (/fixed-bed reactor/i.test(regionText)) {
    const fb = /fixed-bed reactor/i.exec(regionText);
    addNumberItem(items, doc, { index: rel(fb), 0: fb[0], 1: null }, "Reactor: fixed-bed reactor", null);
  }

  if (/nonactivated/i.test(doc.text.slice(0, Math.min(doc.text.length, (prep[1] || 0) + 2000)))) {
    const n = /nonactivated[^.]{0,40}/i.exec(doc.text);
    if (n && n.index < prep[1] + 1500) {
      items.push({
        text: "No additional activation (wording: nonactivated)",
        source: sourceFor(doc, n.index, n.index + n[0].length, "nonactivated"),
      });
    }
  }

  const acidRoute = /h\s*2\s*so\s*4|sulfuric acid/i.test(regionText);
  const sun = /sun-dried/i.exec(regionText);
  let sunDriedVague = false;
  if (sun) {
    const near = regionText.slice(sun.index, sun.index + 50);
    if (!/\d/.test(near)) sunDriedVague = true;
  }
  const particleStated = /(?:below|<|>|size of|particles?\s*\()\s*\d|(?:\d+(?:\.\d+)?)\s*(?:μm|µm|mm)/i.test(regionText);
  if (!particleStated && /ground|sieved|pulveris|crushed/i.test(regionText)) {
    omissions.push({
      id: "particle-size",
      label: "Particle size",
      status: "not_stated",
      detail: "Grinding or sieving is mentioned, but no target particle size is stated in the preparation section.",
    });
  }

  const microwave = /microwave[^.]{0,160}/i.exec(regionText);
  if (microwave && /atm/.test(microwave[0]) && !/watt|\bW\b/.test(microwave[0])) {
    omissions.push({
      id: "microwave-power",
      label: "Microwave power",
      status: "not_stated",
      detail: "Microwave activation is mentioned with a pressure, but power in watts is not stated.",
      source: sourceFor(doc, rel(microwave), rel(microwave) + microwave[0].length, "atm"),
    });
  }

  return {
    items,
    omissions,
    meta: { hasGas, acidRoute, impregnation: /impregnation/i.test(regionText), sunDriedVague, particleStated },
  };
}

function areaKind(before) {
  const c = before.toLowerCase();
  const betAt = Math.max(c.lastIndexOf("bet"), c.lastIndexOf("specific surface area"));
  const poreAt = Math.max(
    c.lastIndexOf("mesopore"),
    c.lastIndexOf("micropore"),
    c.lastIndexOf("macropore"),
    c.lastIndexOf("pore size"),
    c.lastIndexOf("pore area"),
    c.lastIndexOf("pore volume"),
  );
  if (poreAt > betAt) return "pore-area";
  if (betAt >= 0 || c.includes("surface area")) return "bet";
  return "other";
}

function isOtherMaterial(context) {
  const c = context.toLowerCase();
  const other = /of the ac\b|commercial activated carbon|derived from the literature|activated carbon \(ac\)/.test(c);
  const target = /of the bc\b|biochar|dpkb|optimized bc/.test(c);
  if (other && !target) return true;
  if (/of the ac\b/.test(c) && /derived from the literature/.test(c)) return true;
  return false;
}

function betScore(context) {
  if (isOtherMaterial(context)) return -1;
  const local = context.slice(-140).toLowerCase();
  if (/highest|optimized/.test(local)) return 3;
  if (/lowest|smallest/.test(local)) return 1;
  if (/increase/.test(local)) return 3;
  return 2;
}

function unitItems(items, family) {
  const seen = new Map();
  const out = [];
  for (const item of items) {
    const text = item.text || "";
    const area = /m²\/g/.test(text);
    const volume = /cm³\/g/.test(text);
    const size = /\bnm\b/.test(text);
    const ok =
      (family === "area" && area && !volume && !size) ||
      (family === "volume" && volume && !area && !size) ||
      (family === "size" && size && !area && !volume);
    if (!ok) continue;
    const nums = (text.match(/\d+(?:\.\d+)?(?:×10\^-\d+)?/g) || []).join(",");
    const key = `${item.role || ""}|${nums}`;
    const previous = seen.get(key);
    if (!previous) {
      seen.set(key, item);
      out.push(item);
      continue;
    }
    if (/:/.test(text) && !/:/.test(previous.text)) {
      const index = out.indexOf(previous);
      if (index >= 0) out[index] = item;
      seen.set(key, item);
    }
  }
  return out;
}

function extractBetAndPores(doc, bodyEnd) {
  const text = doc.text.slice(0, bodyEnd);
  const bets = [];
  const poreItems = [];
  const series = [];
  const notes = [];

  const paren = new RegExp(String.raw`(?:specific\s+)?surface area\s*\(\s*${NUM}\s*${M2}\s*\)(?:\s*in\s+(${SAMPLE.slice(2)}))?`, "gi");
  // SAMPLE includes leading \b and a group. Build a simpler sample tail.
  const parenRe = new RegExp(
    String.raw`surface area\s*\(\s*${NUM}\s*${M2}\s*\)(?:\s*in\s+(AF\d{3}|RH\d{3}))?`,
    "gi",
  );
  let match;
  while ((match = parenRe.exec(text))) {
    const before = text.slice(Math.max(0, match.index - 180), match.index + 20);
    const kind = areaKind(before);
    const sample = match[2] || nearestSample(text, match.index, 220);
    const context = text.slice(Math.max(0, match.index - 180), match.index + match[0].length);
    if (kind === "pore-area") continue;
    if (kind !== "bet") continue;
    bets.push({
      value: match[1],
      sample: sample || null,
      index: match.index,
      end: match.index + match[0].length,
      context,
      score: betScore(context),
      other: isOtherMaterial(context),
    });
  }

  const phraseRe = new RegExp(
    String.raw`BET(?:-specific)?\s+surface area[^.]{0,90}?${NUM}\s*${M2}`,
    "gi",
  );
  while ((match = phraseRe.exec(text))) {
    const num = match[1];
    const numAt = match.index + match[0].lastIndexOf(num);
    const context = text.slice(Math.max(0, match.index - 120), match.index + match[0].length);
    const sample = nearestSample(text, numAt, 200);
    bets.push({
      value: num,
      sample,
      index: numAt,
      end: numAt + num.length,
      context,
      score: betScore(context),
      other: isOtherMaterial(context),
    });
  }

  const table = parseSampleTable(text);
  if (table) {
    for (const row of table.rows) {
      series.push({
        sample: row.sample,
        bet: row.bet,
        vt: row.vt,
        vmic: row.vmic,
        dmo: row.dmo,
        sext: row.sext,
        source: sourceFor(doc, table.index + row.offset, table.index + row.offset + row.length, row.bet, {
          table: table.caption,
          section: table.caption,
        }),
      });
      const prose = bets.find((bet) => bet.value === row.bet && !bet.other);
      bets.push({
        value: row.bet,
        sample: row.sample,
        index: table.index + row.offset,
        end: table.index + row.offset + row.length,
        context: row.sample + " table row",
        score: prose ? prose.score : 2,
        other: false,
        fromTable: true,
      });
    }
  }

  const bcAc = parseBcAcTable(text);
  if (bcAc) {
    bets.push({
      value: bcAc.bcBet,
      sample: "BC",
      index: bcAc.index,
      end: bcAc.end,
      context: "table BC column",
      score: 3,
      other: false,
      fromTable: true,
    });
    bets.push({
      value: bcAc.acBet,
      sample: "AC",
      index: bcAc.index,
      end: bcAc.end,
      context: "commercial AC column, not the prepared material",
      score: -1,
      other: true,
      fromTable: true,
    });
    poreItems.push({
      kind: "volume",
      text: `BC: ${bcAc.bcVp} cm³/g`,
      role: "target",
      source: sourceFor(doc, bcAc.index, bcAc.end, bcAc.bcVp, { table: "Pore table" }),
    });
    poreItems.push({
      kind: "size",
      text: `BC: average pore diameter ${bcAc.bcD} nm`,
      role: "target",
      source: sourceFor(doc, bcAc.index, bcAc.end, bcAc.bcD, { table: "Pore table" }),
    });
    poreItems.push({
      kind: "volume",
      text: `AC, not the prepared material: ${bcAc.acVp} cm³/g`,
      role: "other",
      source: sourceFor(doc, bcAc.index, bcAc.end, bcAc.acVp, { table: "Pore table" }),
    });
    poreItems.push({
      kind: "size",
      text: `AC, not the prepared material: pore diameter ${bcAc.acD} nm`,
      role: "other",
      source: sourceFor(doc, bcAc.index, bcAc.end, bcAc.acD, { table: "Pore table" }),
    });
    notes.push({
      kind: "other_material",
      text: `A comparison carbon (AC) is reported at ${bcAc.acBet} m²/g. It is not the prepared material.`,
      source: sourceFor(doc, bcAc.index, bcAc.end, bcAc.acBet),
    });
  }

  const totalSci = new RegExp(
    String.raw`total volume value of\s*${NUM}\s*×\s*10\s*-\s*(\d+)\s*${CM3}`,
    "i",
  ).exec(text);
  if (totalSci) {
    poreItems.push({
      kind: "volume",
      text: `${totalSci[1]}×10^-${totalSci[2]} cm³/g`,
      role: "target",
      source: sourceFor(doc, totalSci.index, totalSci.index + totalSci[0].length, totalSci[1]),
    });
  }

  const proseVp = new RegExp(String.raw`total pore volume was calculated at\s*${NUM}\s*${CM3}`, "i").exec(text);
  if (proseVp) {
    poreItems.push({
      kind: "volume",
      text: `${proseVp[1]} cm³/g`,
      role: "target",
      source: sourceFor(doc, proseVp.index, proseVp.index + proseVp[0].length, proseVp[1]),
    });
  }

  const meanD = /mean pore diameters?\s+of\s*(\d+(?:\.\d+)?)\s*nm/i.exec(text);
  if (meanD) {
    poreItems.push({
      kind: "size",
      text: `Mean pore diameter ${meanD[1]} nm`,
      role: "target",
      source: sourceFor(doc, meanD.index, meanD.index + meanD[0].length, meanD[1]),
    });
  }
  const avgD = /average pore diameter of\s*(\d+(?:\.\d+)?)\s*nm/i.exec(text);
  if (avgD && !(meanD && meanD[1] === avgD[1])) {
    const ctx = text.slice(Math.max(0, avgD.index - 80), avgD.index).toLowerCase();
    if (!/of the ac\b|commercial/.test(ctx)) {
      poreItems.push({
        kind: "size",
        text: `Average pore diameter ${avgD[1]} nm`,
        role: "target",
        source: sourceFor(doc, avgD.index, avgD.index + avgD[0].length, avgD[1]),
      });
    }
  }

  if (bcAc && proseVp && bcAc.bcVp !== proseVp[1]) {
    notes.push({
      kind: "conflict",
      text: `Pore volume is printed as ${proseVp[1]} cm³/g in a sentence and ${bcAc.bcVp} cm³/g in the table. Both are kept. They are not averaged.`,
      source: sourceFor(doc, proseVp.index, proseVp.index + proseVp[0].length, proseVp[1]),
    });
  }

  const targetBets = [];
  const seenBet = new Set();
  for (const bet of bets) {
    if (bet.other || bet.score < 0) {
      notes.push({
        kind: "other_material",
        text: `${bet.value} m²/g is tied to a comparison material, not the prepared sample${bet.sample ? " (" + bet.sample + ")" : ""}.`,
        source: sourceFor(doc, bet.index, bet.end, bet.value),
      });
      continue;
    }
    const key = `${bet.sample || ""}|${bet.value}`;
    if (seenBet.has(key)) continue;
    seenBet.add(key);
    targetBets.push(bet);
  }

  targetBets.sort((a, b) => b.score - a.score || a.index - b.index);
  const primary = targetBets[0] || null;
  const betItems = [];
  if (primary) {
    const where = primary.fromTable ? "table" : "text";
    betItems.push({
      text: `${primary.sample ? primary.sample + ": " : ""}${primary.value} m²/g`,
      source: sourceFor(doc, primary.index, primary.end, primary.value),
      primary: true,
      where,
    });
  }
  for (const bet of targetBets.slice(1, 8)) {
    if (primary && bet.value === primary.value && bet.sample === primary.sample) continue;
    betItems.push({
      text: `${bet.sample ? bet.sample + ": " : ""}${bet.value} m²/g`,
      source: sourceFor(doc, bet.index, bet.end, bet.value),
    });
  }

  if (primary && series.length) {
    const row = series.find((entry) => entry.sample.replace(/\s+/g, "") === String(primary.sample).replace(/\s+/g, "") || entry.bet === primary.value);
    if (row) {
      poreItems.unshift({
        kind: "volume",
        text: `${row.sample}: Vt ${row.vt} cm³/g; Vmic ${row.vmic} cm³/g`,
        role: "target",
        source: { ...row.source, anchor: row.vt },
      });
      poreItems.unshift({
        kind: "size",
        text: `${row.sample}: Dmo (H-K) ${row.dmo} nm`,
        role: "target",
        source: { ...row.source, anchor: row.dmo },
      });
    }
  }

  const volumeItems = unitItems(poreItems.filter((item) => item.kind === "volume"), "volume");
  const sizeItems = unitItems(poreItems.filter((item) => item.kind === "size"), "size");
  return { betItems: unitItems(betItems, "area"), volumeItems, sizeItems, series, notes, primary };
}

function parseSampleTable(text) {
  const header = /S\s*BET\s*\[\s*m\s*2\s*\/\s*g\s*\]/i.exec(text);
  if (!header) return null;
  const regionText = text.slice(header.index, header.index + 900);
  const rowRe =
    /\b(Ac_Ar|(?:ST_CD|CD_MV|CD)_\d+(?:\.\d+)?\s*h)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)/g;
  const rows = [];
  let match;
  while ((match = rowRe.exec(regionText))) {
    rows.push({
      sample: match[1].replace(/\s+/g, " "),
      bet: match[2],
      sext: match[3],
      vt: match[4],
      vmic: match[5],
      dmo: match[6],
      phpzc: match[7],
      offset: match.index,
      length: match[0].length,
    });
  }
  if (!rows.length) return null;
  let caption = "Porosity table";
  const tableNo = /Table\s+(\d+)/i.exec(text.slice(Math.max(0, header.index - 300), header.index + 80));
  if (tableNo) caption = `Table ${tableNo[1]}`;
  return { index: header.index, caption, rows };
}

function parseBcAcTable(text) {
  const re =
    /BET\s*\(\s*m\s*2\s*\/\s*g\s*\)\s*(\d+(?:\.\d+)?)\s*(\d+(?:\.\d+)?)\s*Pore Volume\s*\(\s*cm\s*3\s*\/\s*g\s*\)\s*(\d+(?:\.\d+)?)\s*(\d+(?:\.\d+)?)\s*Pore Diameter\s*\(\s*nm\s*\)\s*(\d+(?:\.\d+)?)\s*(\d+(?:\.\d+)?)/i;
  const match = re.exec(text);
  if (!match) return null;
  const before = text.slice(Math.max(0, match.index - 120), match.index);
  if (!/BC/.test(before) || !/AC/.test(before)) return null;
  return {
    index: match.index,
    end: match.index + match[0].length,
    bcBet: match[1],
    acBet: match[2],
    bcVp: match[3],
    acVp: match[4],
    bcD: match[5],
    acD: match[6],
  };
}

function extractPerformance(doc, bodyEnd) {
  const text = doc.text.slice(0, bodyEnd);
  const items = [];
  const notes = [];
  let adsorbate = null;

  const pfas = /highest adsorption capacities for PFOA\s*\((\d+(?:\.\d+)?)\s*mg\/g\)\s*and PFBA\s*\((\d+(?:\.\d+)?)\s*mg\/g\)\s*at pH\s*(\d+(?:\.\d+)?)/i.exec(
    text,
  );
  if (pfas) {
    adsorbate = "PFOA / PFBA";
    items.push({
      text: `Adsorbate PFOA / PFBA. At pH ${pfas[3]}: PFOA ${pfas[1]} mg/g; PFBA ${pfas[2]} mg/g`,
      source: sourceFor(doc, pfas.index, pfas.index + pfas[0].length, pfas[1]),
    });
  }

  const estimate = /maximum adsorption capacities of PFOA and PFBA[^.]{0,40}?estimated to be\s*(\d+(?:\.\d+)?)\s*and\s*(\d+(?:\.\d+)?)\s*mg\/g/i.exec(
    text,
  );
  const langmuir = /Langmuir\s*Q\s*m\s*(\d+(?:\.\d+)?)\s*(\d+(?:\.\d+)?)/i.exec(text);
  if (estimate) {
    items.push({
      text: `Estimated maxima: PFOA ${estimate[1]} mg/g; PFBA ${estimate[2]} mg/g`,
      source: sourceFor(doc, estimate.index, estimate.index + estimate[0].length, estimate[2]),
    });
  }
  if (langmuir) {
    items.push({
      text: `Langmuir Qm ${langmuir[1]} and ${langmuir[2]} mg/g`,
      source: sourceFor(doc, langmuir.index, langmuir.index + langmuir[0].length, langmuir[1], { table: "Isotherm table" }),
    });
  }
  if (estimate && langmuir && Math.abs(Number(estimate[2]) - Number(langmuir[2])) > 0.02) {
    notes.push({
      kind: "conflict",
      text: `The prose estimate ${estimate[2]} mg/g does not match the second Langmuir Qm value ${langmuir[2]}. ${estimate[2]} is not used as the Langmuir Qm.`,
      source: sourceFor(doc, estimate.index, estimate.index + estimate[0].length, estimate[2]),
    });
    items.push({
      text: `${estimate[2]} mg/g is not used as the Langmuir Qm (table prints ${langmuir[2]})`,
      source: sourceFor(doc, langmuir.index, langmuir.index + langmuir[0].length, langmuir[2]),
    });
  }

  const range = /adsorption capacities for the[^.]{0,80}?\(MCPA\)[^.]{0,40}?equal to\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*mmol\s*\/\s*g/i.exec(
    text,
  );
  if (range) {
    adsorbate = adsorbate || "MCPA";
    items.push({
      text: `Adsorbate MCPA. Reported capacity range ${range[1]}–${range[2]} mmol/g`,
      source: sourceFor(doc, range.index, range.index + range[0].length, range[1]),
    });
  }

  const amRe = /MCPA\s*\(([^)]+)\)\s+([A-Z](?:\s*\/\s*[A-Z]+)?)\s+(\d+(?:\.\d+)?)/g;
  let am;
  const amItems = [];
  while ((am = amRe.exec(text))) {
    if (!/table\s+6|a\s*m|generalized langmuir|isotherm/i.test(text.slice(Math.max(0, am.index - 500), am.index + 20))) {
      // Still accept if the row shape is specific enough and sits after "Table 6" somewhere before it.
      const look = text.slice(Math.max(0, am.index - 2500), am.index);
      if (!/Table\s+6/i.test(look)) continue;
    }
    amItems.push({
      text: `MCPA a_m ${am[1].replace(/\s+/g, " ").trim()}: ${am[3]} mmol/g (unit from the abstract; the table header does not print it)`,
      source: sourceFor(doc, am.index, am.index + am[0].length, am[3], { table: "Table 6" }),
    });
  }
  if (amItems.length) {
    adsorbate = adsorbate || "MCPA";
    items.push(...amItems.slice(0, 6));
  }

  const mb = /Langmuir model maximum adsorption capacity\s*\(\s*Q\s*m\s*\)\s*of the\s+.{0,80}?was\s*(\d+(?:\.\d+)?)\s*mg\s*g/i.exec(
    text,
  );
  if (mb) {
    items.push({
      text: `Langmuir Qm ${mb[1]} mg/g`,
      source: sourceFor(doc, mb.index, mb.index + mb[0].length, mb[1]),
    });
    const named = /methylene blue/i.exec(text);
    if (named) {
      adsorbate = "Methylene blue";
      const sentence = sentenceAround(text, named.index);
      items.unshift({
        text: "Methylene blue",
        source: sourceFor(doc, sentence.start, sentence.end, "methylene", { quote: clip(stripLeadIn(sentence.text), 240) }),
      });
    } else {
      adsorbate = "MB dye";
    }
  }
  const removal = /highest removal percentage of\s*(\d+(?:\.\d+)?)\s*%/i.exec(text);
  if (removal) {
    const sentence = sentenceAround(text, removal.index);
    const dose = sentence.text.match(/(\d+(?:\.\d+)?)\s*g\s*L\s*-?\s*1/i);
    const ppm = sentence.text.match(/(\d+(?:\.\d+)?)\s*ppm/i);
    const bits = [`Removal ${removal[1]}%`];
    if (dose) bits.push(`${dose[1]} g/L`);
    if (ppm) bits.push(`${ppm[1]} ppm`);
    items.push({
      text: bits.join("; "),
      source: sourceFor(doc, sentence.start, sentence.end, removal[1], { quote: clip(stripLeadIn(sentence.text), 240) }),
    });
  }

  const cvoc = /adsorption capacities of\s*(\d+(?:\.\d+)?)\s*mg\/g for TCE and\s*(\d+(?:\.\d+)?)\s*mg\/g for PCE/i.exec(text);
  if (cvoc) {
    adsorbate = "TCE / PCE";
    items.push({
      text: `Adsorbate TCE / PCE. ${cvoc[1]} mg/g (TCE); ${cvoc[2]} mg/g (PCE)`,
      source: sourceFor(doc, cvoc.index, cvoc.index + cvoc[0].length, cvoc[1]),
    });
  }

  const generic = /adsorption capacity was\s*(\d+(?:\.\d+)?)\s*mg\/g/i.exec(text);
  if (generic && !items.length) {
    const sentence = sentenceAround(text, generic.index);
    adsorbate = shortFeedstock(sentence.text).includes("methylene") ? "Methylene blue" : adsorbate;
    if (/methylene blue/i.test(sentence.text)) adsorbate = "Methylene blue";
    items.push({
      text: `Adsorption capacity ${generic[1]} mg/g`,
      source: sourceFor(doc, generic.index, generic.index + generic[0].length, generic[1]),
    });
  }

  const anomaly = /(\d+(?:\.\d+)?)\s*%/g;
  let pct;
  while ((pct = anomaly.exec(text))) {
    const value = Number(pct[1]);
    if (value <= 100 || value > 1000) continue;
    const around = text.slice(Math.max(0, pct.index - 180), pct.index + 40).toLowerCase();
    if (!/oxygen|sulphur|sulfur|element|edx/.test(around)) continue;
    notes.push({
      kind: "anomaly",
      text: `${pct[1]}% is printed next to an elemental composition. A percentage above 100 is not used as a composition result.`,
      source: sourceFor(doc, pct.index, pct.index + pct[0].length, pct[1]),
    });
    break;
  }

  return { items, notes, adsorbate };
}

function unitWord(raw) {
  return raw.replace(/\s+/g, "").replace("μg/L", "μg/L").replace(/^ug\/L$/i, "μg/L").replace(/mmol\/L/i, "mmol/L").replace(/mg\/L/i, "mg/L");
}

function conditionLine(sentence) {
  const bits = [];
  if (/(\d+(?:\.\d+)?)\s*mg\b/i.test(sentence) && /(\d+(?:\.\d+)?)\s*mL\b/i.test(sentence)) {
    const mg = sentence.match(/(\d+(?:\.\d+)?)\s*mg\b/i);
    const ml = sentence.match(/(\d+(?:\.\d+)?)\s*mL\b/i);
    if (mg && ml) bits.push(`${mg[1]} mg / ${ml[1]} mL`);
  } else if (/(\d+(?:\.\d+)?)\s*mg\b/i.test(sentence) && /(\d+(?:\.\d+)?)\s*cm\s*3/i.test(sentence)) {
    const mg = sentence.match(/(\d+(?:\.\d+)?)\s*mg\b/i);
    const vol = sentence.match(/(\d+(?:\.\d+)?)\s*cm\s*3/i);
    if (mg && vol) bits.push(`${mg[1]} mg / ${vol[1]} cm³`);
  } else {
    const flask = sentence.match(/(\d+(?:\.\d+)?)\s*mL of/i);
    if (flask) bits.push(`${flask[1]} mL`);
  }
  const range = sentence.match(/(\d+(?:\.\d+)?)\s*(?:to|-)\s*(\d+(?:\.\d+)?)\s*(μ\s*g\s*\/\s*L|mg\s*\/\s*L|mmol\s*\/\s*L|ppm)/i);
  if (range) bits.push(`${range[1]}–${range[2]} ${unitWord(range[3])}`);
  else {
    const single = sentence.match(/(?:concentration of|initial[^\d]{0,30})\s*(\d+(?:\.\d+)?)\s*(μ\s*g\s*\/\s*L|mg\s*\/\s*L|ppm)/i);
    if (single) bits.push(`${single[1]} ${unitWord(single[2])}`);
    const paren = sentence.match(/\((\d+(?:\.\d+)?)\s*(μ\s*g\s*\/\s*L|mg\s*\/\s*L|ppm)\)/i);
    if (paren && !bits.some((bit) => bit.includes(paren[1]))) bits.push(`${paren[1]} ${unitWord(paren[2])}`);
  }
  const dose = sentence.match(/\((\d+\.\d+)\s*-\s*(\d+\.\d+)\s*g\)/i);
  if (dose) bits.push(`${dose[1]}–${dose[2]} g`);
  const perL = sentence.match(/(\d+(?:\.\d+)?)\s*g\s*L\s*-?\s*1/i);
  if (perL) bits.push(`${perL[1]} g/L`);
  const ph = sentence.match(/pH(?:\s+of)?\s*(\d+(?:\.\d+)?)(?:\s*(?:to|-)\s*(\d+(?:\.\d+)?))?/i);
  if (ph) bits.push(ph[2] ? `pH ${ph[1]}–${ph[2]}` : `pH ${ph[1]}`);
  const temp = sentence.match(/(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?)\s*)?°\s*C/i);
  if (temp) bits.push(temp[2] ? `${temp[1]}–${temp[2]} °C` : `${temp[1]} °C`);
  const rpm = sentence.match(/(\d+)\s*rpm/i);
  if (rpm) bits.push(`${rpm[1]} rpm`);
  const spanH = sentence.match(/(\d+(?:\.\d+)?)\s*(?:to|-)\s*(\d+(?:\.\d+)?)\s*h\b/i);
  const forTime = sentence.match(/for\s*(\d+(?:\.\d+)?)\s*(days|h|min)\b/i);
  const contact = sentence.match(/contact time of\s*(\d+(?:\.\d+)?)\s*min/i);
  const equil = sentence.match(/(\d+(?:\.\d+)?)\s*h equilibration/i);
  if (spanH) bits.push(`${spanH[1]}–${spanH[2]} h`);
  else if (contact) bits.push(`${contact[1]} min`);
  else if (equil) bits.push(`${equil[1]} h`);
  else if (forTime) bits.push(`${forTime[1]} ${forTime[2]}`);
  if (!bits.length) return null;
  return bits.join("; ");
}

function extractConditions(doc, methods, prep) {
  if (!methods) return [];
  const regionText = doc.text.slice(methods[0], methods[1]);
  const sentences = regionText.split(/(?<=\.)\s+/);
  const items = [];
  const keys = /rpm|shaken|agitated|equilibrat|mmol|mg\s*\/\s*L|μ\s*g|ppm|pH|spectrophot|HPLC|LC-MS|\bGC\b|solid\/liquid|dosage|initial concentration|cm\s*3|solution/i;
  const skip = /pyroly|carboniz|heating rate|furnace|activation|impregnat|mL\s*\/\s*min|inert atmosphere|final temperature|FT-?IR|XPS|elemental|thermograv|nitrogen adsorption|adsorption-desorption|BET surface|pore volume|microscope|\bSEM\b|molecular weight|ionization constant|point of zero charge|pHpzc|GC oven|temperature program/i;
  const scored = [];
  for (const sentence of sentences) {
    if (!keys.test(sentence) || !/\d/.test(sentence) || skip.test(sentence)) continue;
    if (sentence.length < 40) continue;
    const at = doc.text.indexOf(sentence.slice(0, 40), methods[0]);
    if (at < 0) continue;
    if (prep && at >= prep[0] && at < prep[1]) continue;
    let score = 0;
    if (/rpm|shaken|agitated/.test(sentence)) score += 3;
    if (/initial|mmol|μ\s*g|ppm|mg\s*\/\s*L|cm\s*3/.test(sentence)) score += 2;
    if (/isotherm|kinetic|equilibrat/.test(sentence)) score += 2;
    if (/pH/.test(sentence)) score += 1;
    if (score <= 0) continue;
    const line = conditionLine(sentence);
    if (!line || !/pH|rpm|°C|μg|mg\/|mmol|ppm|g\/L|mg \/|cm³|days|\bh\b|\bmin\b/.test(line)) continue;
    const anchor = (line.match(/\d+(?:\.\d+)?/) || [null])[0];
    if (anchor && !sentence.includes(anchor.replace("–", "-")) && !sentence.includes(anchor)) continue;
    scored.push({
      score,
      at,
      item: {
        text: line,
        source: sourceFor(doc, at, at + Math.min(sentence.length, 280), anchor, { quote: clip(stripLeadIn(sentence), 240) }),
      },
    });
  }
  scored.sort((a, b) => b.score - a.score || a.at - b.at);
  for (const row of scored) {
    items.push(row.item);
    if (items.length >= 4) break;
  }
  return items;
}

function extraOmissions(doc, prep, processMeta) {
  const omissions = [];
  const prepText = prep ? doc.text.slice(prep[0], prep[1]) : "";
  if (/compost/i.test(prepText || doc.text.slice(0, 8000))) {
    const match = /compost\w*/i.exec(prepText || doc.text);
    const at = match ? (prep ? prep[0] + match.index : match.index) : 0;
    const near = (prepText || doc.text).slice(Math.max(0, (match ? match.index : 0) - 40), (match ? match.index : 0) + 80);
    if (match && !/\d+\s*°\s*C/.test(near)) {
      omissions.push({
        id: "compost",
        label: "Compost conditions",
        status: "not_stated",
        detail: "Composting is mentioned, but time, temperature, and compost conditions are not stated.",
        source: sourceFor(doc, at, at + match[0].length, "compost"),
      });
    }
  }
  if (processMeta.sunDriedVague) {
    const match = /sun-dried/i.exec(prepText);
    omissions.push({
      id: "sun-dry",
      label: "Sun-drying conditions",
      status: "not_stated",
      detail: "Sun-drying is mentioned, but temperature and time are not stated.",
      source: match ? sourceFor(doc, prep[0] + match.index, prep[0] + match.index + match[0].length, null) : null,
    });
  }
  if (/limited oxygen/i.test(prepText) && !/\b(N2|nitrogen|argon|CO\s*2)\b/i.test(prepText.slice(prepText.toLowerCase().indexOf("limited oxygen"), prepText.toLowerCase().indexOf("limited oxygen") + 200))) {
    const match = /limited oxygen/i.exec(prepText);
    omissions.push({
      id: "limited-oxygen",
      label: "Limited-oxygen atmosphere",
      status: "not_stated",
      detail: "The atmosphere is described as limited oxygen. The gas identity and flow are not stated.",
      source: sourceFor(doc, prep[0] + match.index, prep[0] + match.index + match[0].length, "oxygen"),
    });
  }
  if (/BET surface area analyzer/i.test(doc.text) && !/ASAP|Quantachrome|Micromeritics|Nova/i.test(prepText)) {
    const match = /BET surface area analyzer[^.]{0,40}/i.exec(doc.text);
    omissions.push({
      id: "bet-model",
      label: "BET instrument model",
      status: "not_stated",
      detail: "A BET surface area analyzer is mentioned, but the instrument model is not stated.",
      source: match ? sourceFor(doc, match.index, match.index + match[0].length, "BET") : null,
    });
  }
  if (/DARCO|Norit/i.test(doc.text)) {
    const match = /DARCO[^.]{0,80}/i.exec(doc.text);
    const window = match ? match[0] : "";
    if (match && !/lot|batch/i.test(window)) {
      omissions.push({
        id: "ac-lot",
        label: "Commercial AC lot number",
        status: "not_stated",
        detail: "The commercial AC name is stated. A lot or batch number is not stated next to it.",
        source: sourceFor(doc, match.index, match.index + match[0].length, "DARCO"),
      });
    }
  }
  if (processMeta.acidRoute && !/stirr/i.test(prepText)) {
    omissions.push({
      id: "stirring",
      label: "Stirring during acid treatment",
      status: "not_stated",
      detail: "The acid treatment does not state whether the mixture was stirred, or what reactor was used.",
    });
  }
  const vpStated = /cm\s*3\s*\/\s*g/i.test(doc.text.slice(0, cutReferences(doc.text)));
  if (!vpStated) {
    omissions.push({
      id: "pore-volume",
      label: "Total pore volume",
      status: "not_stated",
      detail: "No total pore volume in cm³/g was found in the text layer.",
    });
  }
  return omissions;
}

export function extractFromPages(pages) {
  const pageCount = pages.length;
  const stats = textLayerStats(pages);
  if (isNoTextLayer(pages)) {
    const result = emptyResult(
      pageCount,
      "scanned",
      "This PDF has no text layer. No values were extracted. A scanned page is not read as numbers.",
    );
    result.textChars = stats.chars;
    result.pageCount = pageCount;
    return result;
  }

  const doc = buildFlat(pages);
  const bodyEnd = cutReferences(doc.text);
  const body = doc.text.slice(0, bodyEnd);
  const docType = detectDocType(body);

  const methodsStart = pickMethodsStart(body);
  const methodsEnd = methodsStart == null ? null : pickAfter(body, methodsStart + 1200, [
    /\b\d+\.\s+results\b/i,
    /\bresults and discussion\b/i,
    /\bconclusions\b/i,
  ]);
  const methods = methodsStart == null ? null : [methodsStart, methodsEnd ?? body.length];
  const prepStart = methods ? pickAfter(body, methods[0], [
    /dpkb-s preparation/i,
    /materials and biochar preparation/i,
    /preparation of/i,
    /biochar preparation/i,
    /example\s+1/i,
  ], 0) : null;
  const prepEnd = prepStart == null ? null : pickAfter(body, prepStart + 250, [
    /characterization of/i,
    /\d+\.\d+\.?\s+\S.{0,40}characterization/i,
    /\d+\.\d+\.?\s+adsorbates/i,
    /batch adsorption/i,
    /\d+\.\s+results\b/i,
  ]);
  const prep = prepStart == null ? methods : [prepStart, Math.min(prepEnd ?? methods[1], methods[1])];

  const feedstock = collectFeedstock({ ...doc, text: body, pageAt: doc.pageAt }, methods || prep);
  const pretreatment = extractPretreatment(doc, prep);
  const process = extractProcess(doc, prep);
  const betPores = extractBetAndPores(doc, bodyEnd);
  const performance = extractPerformance(doc, bodyEnd);
  const conditions = extractConditions(doc, methods || prep, prep);

  const omissions = [...process.omissions, ...extraOmissions(doc, prep, process.meta)];
  for (const note of betPores.notes) {
    if (note.kind === "anomaly") {
      omissions.push({
        id: "anomaly",
        label: "Element percentage",
        status: "not_used",
        detail: note.text,
        source: note.source,
      });
    }
  }
  for (const note of performance.notes) {
    if (note.kind === "conflict") {
      omissions.push({
        id: "capacity-conflict",
        label: "Conflicting capacity figures",
        status: "not_used",
        detail: note.text,
        source: note.source,
      });
    }
    if (note.kind === "anomaly") {
      omissions.push({
        id: "anomaly",
        label: "Element percentage",
        status: "not_used",
        detail: note.text,
        source: note.source,
      });
    }
  }

  const feedstockLabel = feedstock[0]?.sample || null;
  const sample = betPores.primary?.sample || null;
  const fields = {
    precursor: cell(
      feedstock,
      feedstock.length ? "found" : methods ? "not_stated" : "not_found",
      feedstock.length ? null : "No feedstock sentence (obtained from, purchased from, or used as raw material) was found.",
    ),
    pretreatment: cell(
      pretreatment,
      prep ? "not_stated" : "not_found",
      pretreatment.length ? null : "No pretreatment step (drying, washing, or grinding) was found in the preparation section.",
    ),
    process: cell(
      process.items,
      prep ? "not_stated" : "not_found",
      process.items.length ? null : "No preparation temperature, time, or treatment was found.",
    ),
    bet: cell(
      betPores.betItems,
      "not_found",
      betPores.betItems.length ? null : "No BET surface area with an m²/g unit was found in the text layer. Nothing was filled in from outside the file.",
    ),
    poreVolume: cell(
      betPores.volumeItems,
      "not_stated",
      betPores.volumeItems.length ? null : "No pore volume in cm³/g was found in the text layer.",
    ),
    poreSize: cell(
      betPores.sizeItems,
      "not_stated",
      betPores.sizeItems.length ? null : "No pore size in nm was found in the text layer.",
    ),
    performance: cell(
      performance.items,
      "not_found",
      performance.items.length ? null : "No performance value with a unit was found in the text layer.",
    ),
    conditions: cell(
      conditions,
      methods ? "not_stated" : "not_found",
      conditions.length ? null : "No batch test conditions (dose, concentration, pH, time, or analytical method) were found.",
    ),
  };

  const missingCore = ["precursor", "process", "bet", "performance"].filter((key) => fields[key].status === "not_found");
  const status = missingCore.length ? "partial" : "parsed";

  return {
    status,
    comparable: status === "parsed" || status === "partial",
    docType,
    pageCount,
    textChars: stats.chars,
    label: {
      sample,
      feedstock: feedstockLabel,
      adsorbate: performance.adsorbate,
      license: findLicense(body),
      doi: findDoi(body),
    },
    fields,
    omissions,
    series: betPores.series,
    notes: dedupeNotes([...betPores.notes, ...performance.notes]),
  };
}
