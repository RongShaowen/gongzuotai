import { extractFromPages, isNoTextLayer } from "./extract.js";
import { configurePdfWorker, readPdfPages } from "./pdftext.js";
import { DEMO_FIELDS, FIELD_ORDER } from "./fields.js";
import { bytesOf, clearDatabase, deleteFile, loadFiles, saveFile, STORAGE_LABEL } from "./storage.js";
import { downloadText, toCsv, toMarkdown } from "./export.js";
import * as pdfjs from "./vendor/pdf.min.mjs";

configurePdfWorker(new URL("./vendor/pdf.worker.mjs", import.meta.url).href);

const state = {
  files: [],
  view: "compare",
  fields: Object.fromEntries(FIELD_ORDER.map((field) => [field.key, true])),
  demoView: false,
  onlyMissing: false,
  menu: null,
  localOpen: false,
  confirmClear: false,
  side: null,
  storageNote: "Saved in this browser",
  drag: false,
};

const app = document.querySelector("#app");

const DEMO_SAMPLES = [
  { code: "D1", file: "D1-alfalfa-pfas-cc-by.pdf", note: "CC BY internal sample" },
  { code: "D2", file: "D2-agriwaste-activated-carbon-cc-by.pdf", note: "CC BY internal sample" },
  { code: "D3", file: "D3-dpkb-s-cc-by.pdf", note: "CC BY internal sample" },
  { code: "D4", file: "D4-date-palm-seed-voc-cc-by.pdf", note: "CC BY internal sample" },
  { code: "P1", file: "P1-US12780687-scanned.pdf", note: "US 12,780,687 B2 · scanned · Needs manual check" },
];


function uid() {
  return crypto.randomUUID();
}

function nextCode() {
  const nums = state.files.map((file) => Number(String(file.docCode || "").replace(/\D/g, ""))).filter((n) => n > 0);
  return "D" + ((nums.length ? Math.max(...nums) : 0) + 1);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function sha256(buffer) {
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function statusBadge(file) {
  if (file.status === "reading") return ["Reading", "warn"];
  if (file.status === "rejected") return ["Not a PDF", "bad"];
  if (file.status === "duplicate") return ["Duplicate", "warn"];
  if (file.status === "scanned") return ["Scanned · Needs manual check", "warn"];
  if (file.status === "partial") return ["Partial · Needs manual check", "warn"];
  if (file.status === "parsed") return ["Parsed", "ok"];
  if (file.status === "error") return ["Failed", "bad"];
  return [file.status, ""];
}

function visibleFields() {
  return FIELD_ORDER.filter((field) => state.fields[field.key]);
}

function comparableFiles() {
  return state.files.filter((file) => file.result?.comparable);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function omissionLabel(status) {
  if (status === "not_found") return "Not found";
  if (status === "not_used") return "Not used";
  if (status === "not_applicable") return "Not applicable";
  return "Not stated";
}

function citeLabel(source) {
  const bits = [];
  if (source?.page) bits.push(`p.${source.page}`);
  if (source?.section) bits.push(source.section);
  else if (source?.table) bits.push(source.table);
  return bits.join(" · ") || "source";
}

function renderItems(file, items) {
  if (!items?.length) return "";
  return items
    .map((item, index) => {
      const sourceIndex = sourceKey(file, item.source);
      return `<p class="item">${escapeHtml(item.text)} <button type="button" class="cite" data-open-source="${file.id}:${sourceIndex}">${escapeHtml(citeLabel(item.source))}</button></p>`;
    })
    .join("");
}

const sourceIndex = new Map();

function sourceKey(file, source) {
  if (!source) return "";
  const list = sourcesFor(file);
  const found = list.findIndex((entry) => entry.quote === source.quote && entry.page === source.page && entry.anchor === source.anchor);
  return found >= 0 ? String(found) : "0";
}

function sourcesFor(file) {
  if (sourceIndex.has(file.id)) return sourceIndex.get(file.id);
  const list = [];
  if (file.result) {
    for (const field of FIELD_ORDER) {
      for (const item of file.result.fields[field.key].items) {
        if (item.source) list.push(item.source);
      }
    }
    for (const omission of file.result.omissions) {
      if (omission.source) list.push(omission.source);
    }
  }
  sourceIndex.set(file.id, list);
  return list;
}

function cellHtml(file, field) {
  const cell = file.result.fields[field.key];
  if (!cell.items.length) {
    const label = cell.status === "not_found" ? "Not found" : "Not stated";
    return `<div class="miss"><b>${label}</b><div>${escapeHtml(cell.reason || "")}</div></div>`;
  }
  return renderItems(file, cell.items);
}

function headerHtml(file) {
  const label = file.result?.label || {};
  return `<div><b>${escapeHtml(file.docCode)}</b> ${escapeHtml(label.sample || "")}</div>
    <div>${escapeHtml(label.feedstock || file.name)}</div>
    <div>${label.adsorbate ? "Adsorbate / 吸附质: " + escapeHtml(label.adsorbate) : "Adsorbate not found in text layer"}</div>
    <div class="sub">${escapeHtml(label.license || "License not read from the file")}${label.doi ? " · " + escapeHtml(label.doi) : ""}</div>`;
}

function tableHtml() {
  const files = comparableFiles();
  if (!files.length) return "";
  const fields = visibleFields().filter((field) => {
    if (!state.onlyMissing) return true;
    return files.some((file) => file.result.fields[field.key].status !== "found");
  });
  const head = files.map((file) => `<th>${headerHtml(file)}</th>`).join("");
  const rows = fields
    .map((field) => {
      const warn = field.key === "performance" ? " performance" : "";
      const cells = files.map((file) => `<td>${cellHtml(file, field)}</td>`).join("");
      return `<tr class="${warn.trim()}"><td class="field">${escapeHtml(field.label)}</td>${cells}</tr>`;
    })
    .join("");
  const omissions = files
    .map((file) => {
      const items = file.result.omissions.filter((item) => item.status !== "stated");
      if (!items.length) return "<td>None recorded from the checklist.</td>";
      const html = items
        .map((item, index) => {
          const button = item.source
            ? ` <button type="button" class="cite" data-open-source="${file.id}:${sourceKey(file, item.source)}">${escapeHtml(citeLabel(item.source))}</button>`
            : "";
          return `<p class="item">${index + 1}. <b>${omissionLabel(item.status)}.</b> ${escapeHtml(item.label)}: ${escapeHtml(item.detail)}${button}</p>`;
        })
        .join("");
      return `<td>${html}</td>`;
    })
    .join("");
  return `<div class="warn-note">Do not compare performance numbers directly across papers. Adsorbate, unit, and test conditions differ. This table does not convert units, rank materials, or mark a best value. Values only in figures are not read here — mark them 需人工核对 / Needs manual check.</div>
    <div class="table-wrap"><table>
      <thead><tr><th class="field">Field</th>${head}</tr></thead>
      <tbody>${rows}<tr class="omit"><td class="field">Omitted or unstated steps</td>${omissions}</tr></tbody>
    </table></div>`;
}

function singleHtml() {
  const files = comparableFiles();
  if (!files.length) return `<p class="hint">No parsed PDF yet.</p>`;
  return files
    .map((file) => {
      const blocks = visibleFields()
        .map((field) => `<h3>${escapeHtml(field.label)}</h3>${cellHtml(file, field)}`)
        .join("");
      const series = file.result.series?.length
        ? `<h3>Samples in the porosity table</h3><table class="series"><thead><tr><th>Sample</th><th>BET m²/g</th><th>Vt cm³/g</th><th>Vmic</th><th>Dmo nm</th></tr></thead><tbody>${file.result.series
            .map(
              (row) =>
                `<tr><td>${escapeHtml(row.sample)}</td><td>${escapeHtml(row.bet)}</td><td>${escapeHtml(row.vt)}</td><td>${escapeHtml(row.vmic)}</td><td>${escapeHtml(row.dmo)} <button type="button" class="cite" data-open-source="${file.id}:${sourceKey(file, row.source)}">${escapeHtml(citeLabel(row.source))}</button></td></tr>`,
            )
            .join("")}</tbody></table>`
        : "";
      const notes = (file.result.notes || [])
        .map((note) => `<p class="note">${escapeHtml(note.text)}</p>`)
        .join("");
      return `<article class="file" style="margin-bottom:12px"><header><span class="name">${escapeHtml(file.docCode)} · ${escapeHtml(file.name)}</span></header>${blocks}${series}${notes}</article>`;
    })
    .join("");
}

function omissionsHtml() {
  const files = state.files.filter((file) => file.result);
  if (!files.length) return `<p class="hint">Nothing extracted yet.</p>`;
  return files
    .map((file) => {
      if (file.status === "scanned") {
        return `<article class="file"><b>${escapeHtml(file.docCode)} · ${escapeHtml(file.name)}</b><p>This PDF has no text layer. No values were extracted.</p></article>`;
      }
      const items = file.result.omissions.filter((item) => item.status !== "stated");
      const body = items.length
        ? `<ol>${items
            .map((item) => {
              const button = item.source
                ? ` <button type="button" class="cite" data-open-source="${file.id}:${sourceKey(file, item.source)}">${escapeHtml(citeLabel(item.source))}</button>`
                : "";
              return `<li><b>${omissionLabel(item.status)}.</b> ${escapeHtml(item.label)}: ${escapeHtml(item.detail)}${button}</li>`;
            })
            .join("")}</ol>`
        : "<p>No omitted-step notes were recorded.</p>";
      return `<article class="file" style="margin-bottom:10px"><b>${escapeHtml(file.docCode || "")} · ${escapeHtml(file.name)}</b>${body}</article>`;
    })
    .join("");
}

function fileListHtml() {
  if (!state.files.length) return "";
  return `<div class="file-list">${state.files
    .map((file) => {
      const [label, kind] = statusBadge(file);
      const sub =
        file.status === "rejected"
          ? file.error
          : file.status === "scanned"
            ? `${file.pageCount || "?"} pages · no text layer · 需人工核对 / Needs manual check · no numbers produced`
            : file.status === "duplicate"
              ? "This file is already in the list."
              : file.status === "reading"
                ? "Reading the text layer on this computer…"
                : `${file.pageCount || "?"} pages · ${formatBytes(file.size)}`;
      const actions =
        file.status === "duplicate"
          ? `<div class="row-actions">
              <button type="button" class="ghost" data-dup="keep" data-id="${file.id}">Keep existing</button>
              <button type="button" class="ghost" data-dup="replace" data-id="${file.id}">Replace</button>
              <button type="button" class="ghost" data-dup="skip" data-id="${file.id}">Skip</button>
            </div>`
          : `<div class="row-actions"><button type="button" class="ghost" data-remove="${file.id}">Remove</button></div>`;
      return `<article class="file"><header><span class="name">${escapeHtml(file.docCode ? file.docCode + " · " : "")}${escapeHtml(file.name)}</span><span class="badge ${kind}">${escapeHtml(label)}</span></header><div class="sub">${escapeHtml(sub)}</div>${actions}</article>`;
    })
    .join("")}</div>`;
}

function sideHtml() {
  if (!state.side) return "";
  const file = state.files.find((entry) => entry.id === state.side.fileId);
  if (!file) return "";
  const list = sourcesFor(file);
  const source = list[state.side.index] || state.side.source;
  const quote = source?.quote || "";
  const anchor = source?.anchor || "";
  const marked = anchor && quote.includes(anchor)
    ? escapeHtml(quote).replace(escapeHtml(anchor), `<mark>${escapeHtml(anchor)}</mark>`)
    : escapeHtml(quote);
  return `<aside class="side">
    <h2>Source</h2>
    <div class="crumb">${escapeHtml(file.docCode || file.name)} → ${escapeHtml(source?.section || source?.table || "text")} → ${source?.page ? "local PDF page " + source.page : "page not resolved"}</div>
    <div class="quote">${marked || "No short excerpt was stored for this item."}</div>
    <div class="row-actions">
      <button type="button" class="ghost" data-source-step="-1">Previous</button>
      <button type="button" class="ghost" data-source-step="1">Next</button>
      <button type="button" class="ghost" data-close-side>Close</button>
    </div>
    <p class="hint">The page below is rendered from the PDF stored in this browser. The highlight marks the anchor text when it can be found on that page.</p>
    <div class="pdf-box" id="pdf-box"><canvas></canvas><div class="hl-layer"></div></div>
    <p class="hint" id="pdf-note"></p>
  </aside>`;
}

function localHtml() {
  if (!state.localOpen) return "";
  const saved = state.files.filter((file) => file.stored);
  return `<div class="drawer" id="local-drawer">
    <b>Local data</b>
    <p class="hint">${escapeHtml(STORAGE_LABEL.kind)}. Database <code>${escapeHtml(STORAGE_LABEL.database)}</code>, store <code>${escapeHtml(STORAGE_LABEL.store)}</code>. Origin ${escapeHtml(location.origin)}.</p>
    <p class="hint">${saved.length} saved file${saved.length === 1 ? "" : "s"} · ${formatBytes(bytesOf(saved))}. Nothing is uploaded.</p>
    <ul>${saved.map((file) => `<li>${escapeHtml(file.name)} · ${formatBytes(file.size)}</li>`).join("") || "<li>Nothing saved yet.</li>"}</ul>
    <button type="button" class="solid" data-ask-clear>Clear local data</button>
  </div>`;
}

function render() {
  sourceIndex.clear();
  const withSide = Boolean(state.side);
  const files = comparableFiles();
  const saved = state.files.some((file) => file.stored);
  const center =
    state.view === "single" ? singleHtml() : state.view === "omissions" ? omissionsHtml() : files.length ? tableHtml() : emptyHtml();
  app.innerHTML = `
    <header class="top">
      <div class="brand-block">
        <div class="brand">多孔材料工作台</div>
        <div class="brand-en">Porous materials workbench</div>
        <div class="tagline">多孔材料论文的工作流演示，不是成熟产品。当前内部样本是多孔碳和生物炭的吸附论文；催化性能和其他多孔材料版式尚未用样本验证。<br>Workflow demo for porous-materials papers; not a finished product. Current internal samples are adsorption papers on porous carbon and biochar; catalytic performance and other porous-material layouts have not been validated with samples. · Local-only internal demo</div>
      </div>
      <span class="stamp">Internal · not a finished product</span>
      <span class="spacer"></span>
      <span class="menu"><button type="button" class="ghost" data-menu="local">Local data</button>${state.menu === "local" || state.localOpen ? localHtml() : ""}</span>
      <span class="menu">
        <button type="button" class="ghost" data-menu="export">Export</button>
        ${state.menu === "export" ? `<div class="pop">
          <label class="check"><input type="checkbox" data-export-flag="sources" checked /> Include sources</label><br>
          <label class="check"><input type="checkbox" data-export-flag="omissions" checked /> Include omitted steps</label>
          <div class="row-actions">
            <button type="button" class="solid" data-export="csv">CSV</button>
            <button type="button" class="solid" data-export="md">Markdown</button>
          </div>
        </div>` : ""}
      </span>
      <button type="button" class="local-pill" data-menu="local"><i>●</i> ${saved ? "Saved on this computer" : "Local only"}</button>
      <span class="menu">
        <button type="button" class="ghost" data-menu="settings">Settings</button>
        ${state.menu === "settings" ? `<div class="pop"><p>Processing stays in this browser. This demo does not call a model API and does not upload the PDF.</p></div>` : ""}
      </span>
    </header>
    <div class="layout ${withSide ? "with-side" : ""}">
      <aside class="left">
        <div class="drop ${state.drag ? "hot" : ""}" id="drop">
          <strong>Drop PDFs you have the right to use</strong>
          <p>or <button type="button" class="cite" id="pick">choose files</button></p>
          <p>No paper library is provided. This tool only reads documents you add.</p>
          <p>Files are read and parsed in this browser. They are not uploaded.</p>
          <input id="file-input" class="hidden" type="file" multiple />
        </div>
        <div class="demo-box">
          <button type="button" class="solid" data-load-demo>加载内部演示样本 · Load internal samples</button>
          <p class="hint">Loads 4 CC BY porous-carbon / biochar adsorption papers + scanned patent <b>US 12,780,687 B2</b> (P1). Internal samples only — not a paper library. Files stay in this browser.</p>
        </div>
        <p class="hint">Or drop any PDF you have the right to use. No cloud upload.</p>
        ${fileListHtml()}
      </aside>
      <main class="center">
        <div class="tabs">
          <button type="button" class="tab ${state.view === "compare" ? "on" : ""}" data-view="compare">Comparison</button>
          <button type="button" class="tab ${state.view === "single" ? "on" : ""}" data-view="single">One document</button>
          <button type="button" class="tab ${state.view === "omissions" ? "on" : ""}" data-view="omissions">Omitted steps</button>
        </div>
        <div class="toolbar">
          <button type="button" class="ghost" data-menu="fields">Fields</button>
          <button type="button" class="ghost" data-demo-view>${state.demoView ? "Show all fields" : "Demo view"}</button>
          <label class="check"><input type="checkbox" data-only-missing ${state.onlyMissing ? "checked" : ""}/> Only missing fields</label>
          <span class="hint">${files.length ? "Rows are fields. Columns are the PDFs you added." : ""}</span>
          ${state.menu === "fields" ? `<div class="pop">${FIELD_ORDER.map((field) => `<label class="check"><input type="checkbox" data-field="${field.key}" ${state.fields[field.key] ? "checked" : ""}/> ${escapeHtml(field.label)}</label><br>`).join("")}</div>` : ""}
        </div>
        ${center}
      </main>
      ${sideHtml()}
    </div>
    <footer class="bottom">
      <span>本地优先 · Results stay on this computer. Nothing is uploaded. No paper library is sold.</span>
      <span>Scope: 多孔材料论文的工作流演示，不是成熟产品。当前内部样本是多孔碳和生物炭的吸附论文；催化性能和其他多孔材料版式尚未用样本验证。 Workflow demo for porous-materials papers; not a finished product. Current internal samples are adsorption papers on porous carbon and biochar; catalytic performance and other porous-material layouts have not been validated with samples. Figure-only values and scanned pages need manual check (需人工核对).</span>
    </footer>
    ${state.confirmClear ? `<div class="modal-back"><div class="modal-card">
      <h2>Clear local data?</h2>
      <p>This deletes the PDFs and extracted results stored in this browser (IndexedDB database ${escapeHtml(STORAGE_LABEL.database)} on ${escapeHtml(location.origin)}). Files on disk are not deleted.</p>
      <div class="row-actions">
        <button type="button" class="solid" data-clear>Clear local data</button>
        <button type="button" class="ghost" data-cancel-clear>Cancel</button>
      </div>
    </div></div>` : ""}
  `;
  if (state.side) drawSide();
}

function emptyHtml() {
  const scanned = state.files.filter((file) => file.status === "scanned");
  const note = scanned.length
    ? `<p class="warn-note">${scanned.length} PDF${scanned.length === 1 ? " has" : "s have"} no text layer. Marked <b>需人工核对 / Needs manual check</b>. No numbers were extracted.</p>`
    : "";
  return `<section class="empty">
    <p class="scope-zh">多孔材料论文的工作流演示，不是成熟产品。当前内部样本是多孔碳和生物炭的吸附论文；催化性能和其他多孔材料版式尚未用样本验证。</p>
    <h2>Drop a PDF to start a comparison.</h2>
    <p class="hint" style="margin-top:8px">Workflow demo for porous-materials papers; not a finished product. Current internal samples are adsorption papers on porous carbon and biochar; catalytic performance and other porous-material layouts have not been validated with samples. The workbench reads the text layer on this computer, then lines up precursor, preparation, BET, pore volume, pore size, performance, conditions, and steps the paper does not state.</p>
    <p class="warn-note">Numbers that only appear in figures, and scanned pages with no text layer, are marked <b>需人工核对 / Needs manual check</b> — they are not filled in silently.</p>
    ${note}
    <div class="steps">
      <div class="step"><b>1. Add your PDFs</b> Only files you already have the right to use.</div>
      <div class="step"><b>2. Check a source</b> A citation opens that page of the local PDF.</div>
      <div class="step"><b>3. Export or clear</b> CSV and Markdown stay on this machine.</div>
    </div>
  </section>`;
}


async function drawSide() {
  const file = state.files.find((entry) => entry.id === state.side?.fileId);
  const box = document.querySelector("#pdf-box");
  const note = document.querySelector("#pdf-note");
  if (!file || !box) return;
  const list = sourcesFor(file);
  const source = list[state.side.index];
  if (!source?.page || !file.blob) {
    if (note) note.textContent = "This source has no resolved PDF page, so the preview stays closed. No value was guessed.";
    return;
  }
  try {
    const data = new Uint8Array(await file.blob.arrayBuffer());
    const loadingTask = pdfjs.getDocument({ data, disableFontFace: true, isEvalSupported: false });
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(source.page);
    const viewport = page.getViewport({ scale: 1.15 });
    const canvas = box.querySelector("canvas");
    const layer = box.querySelector(".hl-layer");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    layer.style.width = `${viewport.width}px`;
    layer.style.height = `${viewport.height}px`;
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    const content = await page.getTextContent();
    const found = highlight(content.items, viewport, source.anchor, source.quote, layer);
    if (note) {
      note.textContent = found
        ? `Highlighted “${source.anchor}” on local PDF page ${source.page}.`
        : `Opened local PDF page ${source.page}. The anchor text was not found as a continuous string on that page, so nothing was highlighted.`;
    }
    const mark = layer.querySelector(".hl");
    if (mark) mark.scrollIntoView({ block: "center", inline: "nearest" });
    await loadingTask.destroy();
  } catch (error) {
    if (note) note.textContent = "The local PDF page could not be drawn. The excerpt above is still the extracted text.";
    console.error(error);
  }
}

function highlight(items, viewport, anchor, quote, layer) {
  if (!anchor) return false;
  let acc = "";
  const spans = [];
  for (const item of items) {
    if (!item.str) continue;
    const start = acc.length;
    acc += item.str;
    spans.push({ start, end: acc.length, item });
    acc += item.hasEOL ? "\n" : " ";
  }
  const hay = acc.toLowerCase();
  const needle = String(anchor).toLowerCase();
  const words = String(quote || "")
    .toLowerCase()
    .split(/\W+/)
    .filter((word) => word.length > 3)
    .slice(0, 8);
  let best = -1;
  let bestScore = -1;
  let from = 0;
  while (from < hay.length) {
    const at = hay.indexOf(needle, from);
    if (at < 0) break;
    const windowText = hay.slice(Math.max(0, at - 90), at + needle.length + 90);
    const score = words.reduce((sum, word) => sum + (windowText.includes(word) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = at;
    }
    from = at + Math.max(needle.length, 1);
  }
  if (best < 0) return false;
  const end = best + needle.length;
  let any = false;
  for (const span of spans) {
    if (span.end <= best || span.start >= end) continue;
    const rect = viewport.convertToViewportRectangle([
      span.item.transform[4],
      span.item.transform[5] - 1,
      span.item.transform[4] + span.item.width,
      span.item.transform[5] + (span.item.height || 10),
    ]);
    const mark = document.createElement("div");
    mark.className = "hl";
    const left = Math.min(rect[0], rect[2]);
    const top = Math.min(rect[1], rect[3]);
    mark.style.left = `${left}px`;
    mark.style.top = `${top}px`;
    mark.style.width = `${Math.abs(rect[2] - rect[0]) + 2}px`;
    mark.style.height = `${Math.abs(rect[3] - rect[1]) + 2}px`;
    layer.appendChild(mark);
    any = true;
  }
  return any;
}

async function addFiles(fileList) {
  const incoming = [...fileList];
  for (const file of incoming) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const digest = await sha256(bytes);
    const record = {
      id: uid(),
      docCode: null,
      name: file.name,
      size: file.size,
      sha256: digest,
      blob: new Blob([bytes], { type: "application/pdf" }),
      status: "reading",
      result: null,
      error: "",
      stored: false,
      pageCount: null,
      duplicateOf: null,
    };
    const header = new TextDecoder().decode(bytes.slice(0, 5));
    if (!header.startsWith("%PDF")) {
      record.status = "rejected";
      record.error = "Only PDF files are accepted. This file was not read as a document and no values were created.";
      record.blob = null;
      state.files.push(record);
      render();
      continue;
    }
    const existing = state.files.find((entry) => entry.sha256 === digest && entry.status !== "duplicate" && entry.status !== "rejected");
    if (existing) {
      record.status = "duplicate";
      record.duplicateOf = existing.id;
      record.error = "This file is already in the list.";
      state.files.push(record);
      render();
      continue;
    }
    record.docCode = nextCode();
    state.files.push(record);
    render();
    try {
      const { pages, pageCount } = await readPdfPages(bytes);
      record.pageCount = pageCount;
      if (isNoTextLayer(pages)) {
        record.result = extractFromPages(pages);
        record.status = "scanned";
      } else {
        record.result = extractFromPages(pages);
        record.status = record.result.status;
      }
      await saveFile(record);
      record.stored = true;
    } catch (error) {
      record.status = "error";
      record.error = "The PDF could not be read on this computer.";
      console.error(error);
    }
    render();
  }
}

async function removeFile(id) {
  const file = state.files.find((entry) => entry.id === id);
  state.files = state.files.filter((entry) => entry.id !== id);
  if (state.side?.fileId === id) state.side = null;
  if (file?.stored) await deleteFile(id);
  render();
}

function openSource(fileId, index) {
  const file = state.files.find((entry) => entry.id === fileId);
  if (!file) return;
  const list = sourcesFor(file);
  if (!list.length) return;
  const safe = ((index % list.length) + list.length) % list.length;
  state.side = { fileId, index: safe };
  state.menu = null;
  render();
}

function exportFiles(kind) {
  const sources = document.querySelector('[data-export-flag="sources"]')?.checked !== false;
  const omissions = document.querySelector('[data-export-flag="omissions"]')?.checked !== false;
  const options = { includeSources: sources, includeOmissions: omissions };
  if (kind === "csv") downloadText("materials-comparison.csv", toCsv(state.files, options), "text/csv");
  else downloadText("materials-comparison.md", toMarkdown(state.files, options), "text/markdown");
  state.menu = null;
  render();
}

document.body.addEventListener("click", async (event) => {
  const target = event.target.closest("button, label, a");
  if (event.target.id === "pick" || event.target.closest("#pick")) {
    document.querySelector("#file-input")?.click();
    return;
  }
  if (event.target.closest("[data-load-demo]")) {
    await loadDemoSamples();
    return;
  }
  const menu = event.target.closest("[data-menu]");
  if (menu) {
    const name = menu.dataset.menu;
    if (name === "local") {
      state.localOpen = !state.localOpen;
      state.menu = state.localOpen ? "local" : null;
    } else {
      state.localOpen = false;
      state.menu = state.menu === name ? null : name;
    }
    render();
    return;
  }
  const view = event.target.closest("[data-view]");
  if (view) {
    state.view = view.dataset.view;
    render();
    return;
  }
  if (event.target.closest("[data-demo-view]")) {
    state.demoView = !state.demoView;
    for (const field of FIELD_ORDER) state.fields[field.key] = state.demoView ? DEMO_FIELDS.has(field.key) : true;
    render();
    return;
  }
  const opener = event.target.closest("[data-open-source]");
  if (opener) {
    const [fileId, index] = opener.dataset.openSource.split(":");
    openSource(fileId, Number(index));
    return;
  }
  if (event.target.closest("[data-close-side]")) {
    state.side = null;
    render();
    return;
  }
  const step = event.target.closest("[data-source-step]");
  if (step && state.side) {
    openSource(state.side.fileId, state.side.index + Number(step.dataset.sourceStep));
    return;
  }
  const remove = event.target.closest("[data-remove]");
  if (remove) {
    await removeFile(remove.dataset.remove);
    return;
  }
  const dup = event.target.closest("[data-dup]");
  if (dup) {
    const file = state.files.find((entry) => entry.id === dup.dataset.id);
    if (!file) return;
    if (dup.dataset.dup === "skip" || dup.dataset.dup === "keep") {
      state.files = state.files.filter((entry) => entry.id !== file.id);
    } else if (dup.dataset.dup === "replace") {
      await removeFile(file.duplicateOf);
      file.status = "reading";
      file.docCode = nextCode();
      render();
      const bytes = new Uint8Array(await file.blob.arrayBuffer());
      const { pages, pageCount } = await readPdfPages(bytes);
      file.pageCount = pageCount;
      file.result = extractFromPages(pages);
      file.status = file.result.status === "scanned" || isNoTextLayer(pages) ? "scanned" : file.result.status;
      await saveFile(file);
      file.stored = true;
    }
    render();
    return;
  }
  const exp = event.target.closest("[data-export]");
  if (exp) {
    exportFiles(exp.dataset.export);
    return;
  }
  if (event.target.closest("[data-ask-clear]")) {
    state.confirmClear = true;
    state.menu = null;
    render();
    return;
  }
  if (event.target.closest("[data-cancel-clear]")) {
    state.confirmClear = false;
    render();
    return;
  }
  if (event.target.closest("[data-clear]")) {
    await clearDatabase();
    state.files = [];
    state.side = null;
    state.confirmClear = false;
    state.localOpen = false;
    render();
  }
});

document.body.addEventListener("change", (event) => {
  if (event.target.id === "file-input") {
    addFiles(event.target.files);
    event.target.value = "";
    return;
  }
  if (event.target.dataset.field) {
    state.fields[event.target.dataset.field] = event.target.checked;
    render();
    return;
  }
  if (event.target.dataset.onlyMissing !== undefined) {
    state.onlyMissing = event.target.checked;
    render();
  }
});

document.body.addEventListener("dragover", (event) => {
  if (![...event.dataTransfer?.types || []].includes("Files")) return;
  event.preventDefault();
  document.querySelector("#drop")?.classList.add("hot");
});

document.body.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) document.querySelector("#drop")?.classList.remove("hot");
});

document.body.addEventListener("drop", (event) => {
  if (!event.dataTransfer?.files?.length) return;
  event.preventDefault();
  document.querySelector("#drop")?.classList.remove("hot");
  addFiles(event.dataTransfer.files);
});


async function loadDemoSamples() {
  for (const sample of DEMO_SAMPLES) {
    const already = state.files.some((file) => file.docCode === sample.code || file.name === sample.file);
    if (already) continue;
    try {
      const response = await fetch(`/samples/internal-demo/${sample.file}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const digest = await sha256(bytes);
      const record = {
        id: uid(),
        docCode: sample.code,
        name: sample.file,
        size: bytes.byteLength,
        sha256: digest,
        blob: new Blob([bytes], { type: "application/pdf" }),
        status: "reading",
        result: null,
        error: "",
        stored: false,
        pageCount: null,
        duplicateOf: null,
        demoNote: sample.note,
      };
      state.files.push(record);
      render();
      const { pages, pageCount } = await readPdfPages(bytes);
      record.pageCount = pageCount;
      record.result = extractFromPages(pages);
      record.status = record.result.status === "scanned" || isNoTextLayer(pages) ? "scanned" : record.result.status;
      await saveFile(record);
      record.stored = true;
      render();
    } catch (error) {
      console.error(error);
      state.files.push({
        id: uid(),
        docCode: sample.code,
        name: sample.file,
        size: 0,
        sha256: "",
        blob: null,
        status: "error",
        result: null,
        error: "Internal sample could not be loaded from the local server.",
        stored: false,
        pageCount: null,
        duplicateOf: null,
      });
      render();
    }
  }
}

async function restore() {
  try {
    const saved = await loadFiles();
    state.files = saved.map((file) => ({ ...file, stored: true }));
  } catch (error) {
    state.storageNote = "This browser could not open local storage. Results will stay in this tab only.";
    console.error(error);
  }
  render();
}

restore();
