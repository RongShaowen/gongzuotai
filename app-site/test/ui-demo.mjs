import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const samples = path.join(root, "samples", "internal-demo");
const shots = "/opt/cursor/artifacts";
fs.mkdirSync(shots, { recursive: true });
const notPdf = "/tmp/not-a-paper.txt";
fs.writeFileSync(notPdf, "This is a text file, not a PDF.\nBET 999.99 m2/g should not be extracted.\n");

const browser = await puppeteer.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=1440,1000"],
  defaultViewport: { width: 1440, height: 1000 },
});
const page = await browser.newPage();
const requests = [];
page.on("request", (request) => {
  requests.push({ url: request.url(), method: request.method() });
});
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("console", (message) => {
  if (message.type() !== "error") return;
  const text = message.text();
  if (text.includes("favicon")) return;
  errors.push(text);
});

await page.goto("http://127.0.0.1:8765/", { waitUntil: "networkidle0" });
await page.waitForSelector("h2");
const emptyText = await page.evaluate(() => document.body.innerText);
if (!emptyText.includes("Drop PDFs you have the right to use")) throw new Error("missing drop copy");
if (!emptyText.includes("No paper library is provided")) throw new Error("missing library copy");
if (!emptyText.includes("Local only")) throw new Error("missing local indicator");
await page.screenshot({ path: path.join(shots, "empty-drop-state.png"), fullPage: true });

const input = await page.$("#file-input");
await input.uploadFile(
  path.join(samples, "D1-alfalfa-pfas-cc-by.pdf"),
  path.join(samples, "D2-agriwaste-activated-carbon-cc-by.pdf"),
  path.join(samples, "D3-dpkb-s-cc-by.pdf"),
  path.join(samples, "D4-date-palm-seed-voc-cc-by.pdf"),
  path.join(samples, "P1-US12780687-scanned.pdf"),
  notPdf,
);
await page.waitForFunction(
  () => document.body.innerText.includes("242.29") && document.body.innerText.includes("654.79") && document.body.innerText.includes("Scanned"),
  { timeout: 120000 },
);
const inputAgain = await page.$("#file-input");
await inputAgain.uploadFile(path.join(samples, "D1-alfalfa-pfas-cc-by.pdf"));
await page.waitForFunction(() => document.body.innerText.includes("Duplicate"), { timeout: 20000 });

const text = await page.evaluate(() => document.body.innerText);
const must = ["242.29", "669", "4.525", "654.79", "Not stated", "Do not compare performance", "Not a PDF", "Scanned · no text layer", "Duplicate"];
for (const needle of must) {
  if (!text.includes(needle)) throw new Error("missing UI text: " + needle);
}
if (text.includes("858 m²/g") || text.includes("43.4 mg/g")) throw new Error("scanned patent value leaked into the page");
if (text.includes("999.99")) throw new Error("non-PDF text was extracted");

await page.evaluate(() => {
  const cell = [...document.querySelectorAll("td.field")].find((td) => td.textContent.startsWith("BET"));
  cell?.scrollIntoView({ block: "center" });
});
await page.screenshot({ path: path.join(shots, "parsed-comparison.png") });

const cite = await page.evaluateHandle(() =>
  [...document.querySelectorAll("button.cite")].find((button) => button.textContent.includes("p.")),
);
await cite.click();
await page.waitForSelector("#pdf-box canvas");
await page.waitForFunction(() => {
  const note = document.querySelector("#pdf-note");
  return note && note.textContent && note.textContent.length > 10;
}, { timeout: 30000 });
await page.screenshot({ path: path.join(shots, "citation-panel.png"), fullPage: false });
const note = await page.$eval("#pdf-note", (node) => node.textContent);
if (!/local PDF page/i.test(note)) throw new Error("citation panel did not open a local page: " + note);

await page.click("button.local-pill");
await page.waitForSelector("#local-drawer");
const localText = await page.$eval("#local-drawer", (node) => node.innerText);
if (!localText.includes("materials-workbench")) throw new Error("local data panel missing database name");
if (!localText.includes("Nothing is uploaded")) throw new Error("local data panel missing upload statement");

const offHost = requests.filter((request) => {
  const url = new URL(request.url);
  return url.hostname !== "127.0.0.1" && url.hostname !== "localhost";
});
const posts = requests.filter((request) => request.method !== "GET" && request.method !== "HEAD");
if (offHost.length) throw new Error("request left localhost: " + offHost.map((item) => item.url).join(", "));
if (posts.length) throw new Error("non-GET request: " + JSON.stringify(posts));
if (errors.length) throw new Error("page errors:\n" + errors.join("\n"));

console.log("UI checks passed");
console.log("citation note:", note);
console.log("requests", requests.length);
await browser.close();
