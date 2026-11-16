// Renders every post-NN.html here to post-NN.png at 1200x1500.
import { chromium } from "playwright";
import { fileURLToPath } from "url";
import path from "path";
import fs from "fs";
const dir = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv.slice(2);
const files = fs.readdirSync(dir).filter((f) => /^post-\d\d\.html$/.test(f) && (!only.length || only.some((n) => f.includes(n))));
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 1500 } });
for (const f of files) {
  await p.goto("file://" + path.join(dir, f), { waitUntil: "networkidle" });
  await p.evaluate(() => document.fonts.ready);
  const overflow = await p.evaluate(() => [...document.querySelectorAll("h1,.stage")].some((e) => e.scrollWidth > e.clientWidth + 2 || e.getBoundingClientRect().bottom > 1310 && e.tagName === "H1"));
  await p.screenshot({ path: path.join(dir, f.replace(".html", ".png")) });
  console.log(f, overflow ? "CHECK OVERFLOW" : "ok");
}
await b.close();
