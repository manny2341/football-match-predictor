// Renders post-01.html to post-01.png at 1200x1500 (LinkedIn portrait).
import { chromium } from "playwright";
import { fileURLToPath } from "url";
import path from "path";
const dir = path.dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 1500 }, deviceScaleFactor: 1 });
await p.goto("file://" + path.join(dir, "post-01.html"), { waitUntil: "networkidle" });
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: path.join(dir, "post-01.png") });
await b.close();
console.log("wrote", path.join(dir, "post-01.png"));
