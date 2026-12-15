/**
 * Read a PDF's text layer in-process. No network. Used by the browser
 * and by the node tests. Browser uses vendored pdf.js; Node tests use
 * the pdfjs-dist legacy build.
 */
const isNode = typeof process !== "undefined" && Boolean(process.versions?.node);

const pdfjs = isNode
  ? await import("pdfjs-dist/legacy/build/pdf.mjs")
  : await import("./vendor/pdf.min.mjs");

let workerReady = false;

export function configurePdfWorker(workerUrl) {
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  workerReady = true;
}

function ensureWorker() {
  if (workerReady) return;
  if (isNode) {
    configurePdfWorker(new URL("../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).href);
    return;
  }
  configurePdfWorker(new URL("./vendor/pdf.worker.mjs", import.meta.url).href);
}

export async function readPdfPages(data) {
  ensureWorker();
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let text = "";
    for (const item of content.items) {
      if (!item || typeof item.str !== "string") continue;
      text += item.str;
      text += item.hasEOL ? "\n" : " ";
    }
    pages.push({ page: i, text });
  }
  await loadingTask.destroy();
  return { pageCount: doc.numPages, pages };
}
