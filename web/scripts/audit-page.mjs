import { chromium, devices } from "playwright";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const route = process.argv[2] || "/";
const profile = process.argv[3] || "desktop";
const baseURL = process.env.PW_BASE || "http://localhost:3000";
const outputDir = process.env.PW_AUDIT_DIR || "/private/tmp/bankerai-ui-audit";
const device = profile === "mobile"
  ? devices["Pixel 7"]
  : { viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 };

await mkdir(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ ...device, colorScheme: "dark" });
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];
const badResponses = [];

page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("requestfailed", (request) => {
  failedRequests.push({ url: request.url(), error: request.failure()?.errorText || "unknown" });
});
page.on("response", (response) => {
  if (response.status() >= 400) badResponses.push({ url: response.url(), status: response.status() });
});

const response = await page.goto(new URL(route, baseURL).href, { waitUntil: "networkidle" });
await page.waitForTimeout(300);

const safeRoute = route === "/" ? "home" : route.replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9]+/gi, "-");
const screenshot = path.join(outputDir, `${safeRoute || "home"}-${profile}.png`);
await page.screenshot({ path: screenshot, fullPage: true });

const report = await page.evaluate(() => {
  const visible = (element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.visibility !== "hidden" && style.display !== "none" && rect.width > 0 && rect.height > 0;
  };
  const label = (element) =>
    element.getAttribute("aria-label") ||
    element.getAttribute("title") ||
    element.textContent?.trim() ||
    (element instanceof HTMLInputElement ? element.placeholder : "") ||
    "";
  const interactive = [...document.querySelectorAll("a,button,input,select,textarea,[role='button'],[role='link'],[tabindex]")]
    .filter(visible)
    .map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role"),
        label: label(element).slice(0, 180),
        href: element instanceof HTMLAnchorElement ? element.getAttribute("href") : null,
        disabled: "disabled" in element ? Boolean(element.disabled) : false,
        tabIndex: element.tabIndex,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    });
  const duplicateIds = [...document.querySelectorAll("[id]")]
    .map((element) => element.id)
    .filter((id, index, ids) => ids.indexOf(id) !== index);
  const unlabeled = interactive.filter((item) => !item.label && !["div", "span"].includes(item.tag));
  const smallTargets = interactive.filter((item) => item.width < 44 || item.height < 44);
  const images = [...document.images].filter(visible).map((image) => ({ src: image.currentSrc, alt: image.alt }));
  const headingLevels = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")]
    .filter(visible)
    .map((heading) => ({ level: Number(heading.tagName.slice(1)), text: heading.textContent?.trim().slice(0, 180) }));
  const forms = [...document.forms].map((form) => ({
    action: form.action,
    method: form.method,
    controls: [...form.elements].map((control) => ({
      tag: control.tagName.toLowerCase(),
      type: control.getAttribute("type"),
      name: control.getAttribute("name"),
      label: label(control).slice(0, 180),
      required: "required" in control ? Boolean(control.required) : false,
    })),
  }));
  return {
    title: document.title,
    url: location.href,
    bodyText: document.body.innerText.slice(0, 8000),
    viewport: { width: innerWidth, height: innerHeight },
    documentSize: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
    landmarks: {
      header: document.querySelectorAll("header").length,
      nav: document.querySelectorAll("nav").length,
      main: document.querySelectorAll("main").length,
      footer: document.querySelectorAll("footer").length,
    },
    headingLevels,
    interactive,
    unlabeled,
    smallTargets,
    duplicateIds: [...new Set(duplicateIds)],
    images,
    forms,
  };
});

console.log(JSON.stringify({
  route,
  profile,
  status: response?.status() || null,
  screenshot,
  consoleErrors,
  pageErrors,
  failedRequests,
  badResponses,
  ...report,
}, null, 2));

await browser.close();
