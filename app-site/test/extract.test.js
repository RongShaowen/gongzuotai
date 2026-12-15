import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { extractFromPages, isNoTextLayer } from "../app/extract.js";
import { readPdfPages } from "../app/pdftext.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sampleDir = path.join(root, "samples", "internal-demo");

async function load(name) {
  const data = new Uint8Array(fs.readFileSync(path.join(sampleDir, name)));
  const { pages, pageCount } = await readPdfPages(data);
  const result = extractFromPages(pages);
  return { result, pages, pageCount };
}

function quotesOf(result, field) {
  return result.fields[field].items.map((item) => item.source.quote);
}

function assertQuoteContains(result, field, needle) {
  const quotes = quotesOf(result, field);
  const hit = quotes.some((quote) => quote && quote.includes(needle));
  assert.equal(hit, true, `${field} quote should include ${needle}. Quotes: ${quotes.join(" || ")}`);
}

test("D1 alfalfa text layer matches the checked BET, capacity, and missing flow", async () => {
  const { result } = await load("D1-alfalfa-pfas-cc-by.pdf");
  assert.equal(result.status === "scanned", false);
  assert.equal(result.label.sample, "AF900");
  assert.match(result.fields.bet.text, /AF900: 242\.29 m²\/g/);
  assertQuoteContains(result, "bet", "242.29");
  assert.match(result.fields.precursor.text, /Alfalfa/i);
  assert.match(result.fields.precursor.text, /Stephenville/);
  assert.match(result.fields.pretreatment.text, /60/);
  assert.match(result.fields.pretreatment.text, /500/);
  assert.match(result.fields.process.text, /300, 500, 700, 900 °C/);
  assert.match(result.fields.process.text, /10 °C\/min/);
  assert.match(result.fields.process.text, /2 h/);
  assert.match(result.fields.process.text, /nitrogen/i);
  assert.match(result.fields.performance.text, /0\.394/);
  assert.match(result.fields.performance.text, /0\.097/);
  assert.match(result.fields.performance.text, /pH 3/);
  assert.match(result.fields.performance.text, /not used as the Langmuir Qm/);
  assert.equal(result.omissions.some((item) => item.id === "gas-flow"), true);
  assert.equal(result.fields.bet.text.includes("46.69"), false);
  const flatQuotes = JSON.stringify(result);
  assert.equal(flatQuotes.includes("N2 flow: 100"), false);
});

test("D2 pistachio carbon extracts ST_CD_3 h BET, pores, and the missing impregnation ratio", async () => {
  const { result } = await load("D2-agriwaste-activated-carbon-cc-by.pdf");
  assert.match(result.fields.bet.text, /ST_CD_3 h: 669 m²\/g/);
  assertQuoteContains(result, "bet", "669");
  assert.match(result.fields.poreVolume.text, /0\.52 cm³\/g/);
  assert.match(result.fields.poreSize.text, /1\.50 nm/);
  assert.doesNotMatch(result.fields.poreVolume.text, /m²\/g|\bnm\b/);
  assert.doesNotMatch(result.fields.poreSize.text, /m²\/g|cm³\/g/);
  assert.match(result.fields.performance.text, /1\.43/);
  assert.match(result.fields.performance.text, /1\.56/);
  assert.match(result.fields.performance.text, /mmol\/g/);
  assert.match(result.fields.performance.text, /1\.44/);
  assert.equal(result.omissions.some((item) => item.id === "impregnation-ratio"), true);
  assert.equal(result.series.some((row) => row.sample.startsWith("ST_CD_3") && row.bet === "669"), true);
  assert.equal(result.series.some((row) => row.bet === "685"), true);
});

test("D3 DPKB-S keeps the small BET, scientific pore volume, and does not use 374.2%", async () => {
  const { result } = await load("D3-dpkb-s-cc-by.pdf");
  assert.match(result.fields.bet.text, /4\.525 m²\/g/);
  assert.equal(result.fields.bet.text.includes("4.623"), false);
  assert.match(result.fields.poreVolume.text, /1\.5439×10\^-2 cm³\/g/);
  assert.match(result.fields.poreSize.text, /Mean pore diameter 13\.649 nm/);
  assert.doesNotMatch(result.fields.poreVolume.text, /m²\/g|\bnm\b/);
  assert.doesNotMatch(result.fields.poreSize.text, /m²\/g|cm³\/g/);
  assert.match(result.fields.performance.text, /1512\.30 mg\/g/);
  assert.match(result.fields.performance.text, /[Mm]ethylene blue/);
  assert.match(result.fields.process.text, /85% H2SO4/);
  assert.match(result.fields.process.text, /250 °C/);
  assert.equal(result.omissions.some((item) => item.id === "compost"), true);
  assert.equal(result.notes.some((note) => note.kind === "anomaly" && note.text.includes("374.2")), true);
  assert.equal(result.fields.performance.text.includes("374.2"), false);
});

test("D4 date palm seed keeps both pore volumes and does not treat the commercial AC as the sample", async () => {
  const { result } = await load("D4-date-palm-seed-voc-cc-by.pdf");
  assert.match(result.fields.bet.text, /654\.79 m²\/g/);
  assert.equal(result.fields.bet.text.startsWith("AC:"), false);
  assert.match(result.fields.bet.text, /654\.79/);
  assert.equal(/^\s*876\.45/.test(result.fields.bet.text), false);
  assert.match(result.fields.poreVolume.text, /0\.1017 cm³\/g/);
  assert.match(result.fields.poreVolume.text, /0\.101 cm³\/g/);
  assert.match(result.fields.poreSize.text, /average pore diameter 3\.09 nm/i);
  assert.doesNotMatch(result.fields.poreVolume.text, /m²\/g|\bnm\b/);
  assert.doesNotMatch(result.fields.poreSize.text, /m²\/g|cm³\/g/);
  assert.doesNotMatch(result.fields.bet.text, /cm³\/g|\bnm\b/);
  assert.match(result.fields.performance.text, /86\.68 mg\/g \(TCE\)/);
  assert.match(result.fields.performance.text, /85\.97 mg\/g \(PCE\)/);
  assert.match(result.fields.process.text, /828 °C/);
  assert.equal(result.omissions.some((item) => item.id === "limited-oxygen"), true);
  assert.equal(result.notes.some((note) => /876\.45/.test(note.text)), true);
  assert.equal(result.fields.bet.text.includes("876.45 m²/g") && result.fields.bet.text.startsWith("876.45"), false);
});

test("scanned patent produces no extracted numbers", async () => {
  const { result, pages } = await load("P1-US12780687-scanned.pdf");
  assert.equal(isNoTextLayer(pages), true);
  assert.equal(result.status, "scanned");
  assert.equal(result.comparable, false);
  const blob = JSON.stringify(result.fields);
  assert.equal(/\d+\.\d+/.test(blob), false);
  assert.equal(result.fields.bet.items.length, 0);
  assert.match(result.notes[0].text, /no text layer/i);
});

test("cells are short structured values and pore rows keep their units", async () => {
  const papers = [
    "D1-alfalfa-pfas-cc-by.pdf",
    "D2-agriwaste-activated-carbon-cc-by.pdf",
    "D3-dpkb-s-cc-by.pdf",
    "D4-date-palm-seed-voc-cc-by.pdf",
  ];
  for (const name of papers) {
    const { result } = await load(name);
    for (const field of ["precursor", "pretreatment", "conditions"]) {
      for (const item of result.fields[field].items) {
        assert.equal(
          /materials and methods|feedstock and chemicals|abstract:/i.test(item.text),
          false,
          `${name} ${field} cell still contains a heading: ${item.text}`,
        );
        assert.ok(item.text.length < 160, `${name} ${field} cell is still a paragraph: ${item.text}`);
        assert.ok(item.source.quote.length >= item.text.length, `${name} ${field} quote should hold the source sentence`);
      }
    }
    assert.doesNotMatch(result.fields.bet.text, /cm³\/g|\bnm\b/);
    assert.doesNotMatch(result.fields.poreVolume.text, /m²\/g|\bnm\b/);
    assert.doesNotMatch(result.fields.poreSize.text, /m²\/g|cm³\/g/);
    assert.equal(result.fields.poreVolume.text.includes("22.89"), false);
    assert.equal(result.fields.poreSize.text.includes("22.89"), false);
    assert.equal(result.fields.bet.text.includes("22.89"), false);
  }
  const d1 = await load("D1-alfalfa-pfas-cc-by.pdf");
  assert.match(d1.result.fields.precursor.text, /Alfalfa; local feed supplier, Stephenville, TX/);
  assert.match(d1.result.fields.precursor.items[0].source.quote, /obtained from a local feed supplier/);
  assert.match(d1.result.fields.pretreatment.text, /Dried at 60 °C, overnight/);
  assert.match(d1.result.fields.pretreatment.text, /Sieved to <500 μm/);
  assert.equal(d1.result.fields.poreVolume.status, "not_stated");
  assert.equal(d1.result.fields.poreSize.status, "not_stated");
  const d3 = await load("D3-dpkb-s-cc-by.pdf");
  assert.match(d3.result.fields.precursor.text, /Date palm kernel; local market, Alexandrian/);
  assert.doesNotMatch(d3.result.fields.precursor.text, /[Cc]omposted/);
  assert.match(d3.result.fields.pretreatment.text, /Composted/);
  assert.doesNotMatch(d3.result.fields.precursor.text, /Materials and methods/);
});

test("every quoted number in a parsed paper actually occurs in that quote", async () => {
  const { result } = await load("D1-alfalfa-pfas-cc-by.pdf");
  for (const field of Object.values(result.fields)) {
    for (const item of field.items) {
      if (!item.source.anchor) continue;
      assert.equal(
        item.source.quote.includes(item.source.anchor),
        true,
        `anchor ${item.source.anchor} missing from quote: ${item.source.quote}`,
      );
    }
  }
});
