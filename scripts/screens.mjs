// Capture UI states with headless Chrome (dev tool, needs puppeteer-core).
import puppeteer from "puppeteer-core";
import path from "node:path";

const OUT = path.resolve("docs/screens");
const BASE = process.env.BASE || "http://localhost:8787";
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
page.on("console", (m) => console.log("[console]", m.type(), m.text()));
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name, full = true) => {
  await page.screenshot({ path: path.join(OUT, name + ".png"), fullPage: false });
  console.log("saved", name);
};
const clickSample = async (container, label) => {
  const btns = await page.$$(container + " .sample");
  for (const b of btns) {
    const t = await b.evaluate((el) => el.textContent);
    if (t === label) { await b.click(); return; }
  }
  throw new Error("sample not found " + label);
};

await page.goto(BASE, { waitUntil: "networkidle0" });
await sleep(1500);
await shot("01_home");

const mode = process.argv[2] || "inspect";
if (mode === "full") {
  await clickSample("#samples", "Malaysian tax invoice (PDF)");
  await page.waitForSelector("#reviewCard:not([hidden])");
  await sleep(800);
  await shot("02_extracted");
  const already = await page.$eval("#attestBtn", (b) => b.disabled);
  if (!already) {
    await page.click("#attestBtn");
    await page.waitForSelector("#chainCard:not([hidden])", { timeout: 60000 });
    await sleep(1500);
  }
  await shot("03_attested");
  if (!(await page.$eval("#approveBtn", (b) => b.disabled))) {
    await page.click("#approveBtn");
    await page.waitForFunction(() => document.getElementById("statusPill").textContent === "approved", { timeout: 60000 });
    await sleep(1200);
  }
  await shot("04_approved");
  if (!(await page.$eval("#settleBtn", (b) => b.disabled))) {
    await page.click("#settleBtn");
    await page.waitForFunction(() => document.getElementById("statusPill").textContent === "settled", { timeout: 60000 });
    await sleep(1200);
  }
  await page.evaluate(() => document.getElementById("chainCard").scrollIntoView()); await sleep(400); await shot("05_settled");

  await page.click('.tab[data-view="verify"]');
  await sleep(300);
  await clickSample("#vSamples", "Malaysian tax invoice (PDF)");
  await page.waitForSelector(".verdict", { timeout: 30000 });
  await sleep(800);
  await shot("06_verify_ok");
  await page.$eval("#tamperTotal", (el) => { el.value = "9,257.28"; });
  await page.click("#tamperBtn");
  await page.waitForSelector("#tamperOut .verdict", { timeout: 30000 });
  await sleep(500);
  await shot("07_verify_tampered");

  await page.click('.tab[data-view="registry"]');
  await sleep(2500);
  await shot("08_registry");
}
await browser.close();
