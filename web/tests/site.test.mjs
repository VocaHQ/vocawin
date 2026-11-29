import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const siteRoot = fileURLToPath(new URL("..", import.meta.url));
const html = readFileSync(join(siteRoot, "index.html"), "utf8");
const css = readFileSync(join(siteRoot, "styles.css"), "utf8");
const script = readFileSync(join(siteRoot, "script.js"), "utf8");

test("page has one title and landmark structure", () => {
  assert.match(html, /<title>VocaWin: voice typing that stays on this PC<\/title>/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.match(html, /<main id="main-content">/);
  assert.match(html, /<nav[^>]+aria-label="Main navigation"/);
  assert.match(html, /class="skip-link"/);
});

test("in-page links have matching section ids", () => {
  const anchors = [...html.matchAll(/href="#([\w-]+)"/g)].map((match) => match[1]);
  assert.ok(anchors.length > 0);
  for (const anchor of anchors) {
    assert.match(html, new RegExp(`id="${anchor}"`), `Missing #${anchor}`);
  }
});

test("document ids are unique", () => {
  const ids = [...html.matchAll(/\sid="([\w-]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test("unsigned beta download is explicit and not oversold", () => {
  assert.match(
    html,
    /class="hero-copy"[\s\S]*class="button button-primary" href="https:\/\/github\.com\/VocaHQ\/vocawin\/releases"/,
  );
  assert.match(html, /href="https:\/\/github\.com\/VocaHQ\/vocawin\/releases"/);
  assert.match(
    html,
    /href="https:\/\/github\.com\/VocaHQ\/vocawin\/releases\/tag\/nightly"/,
  );
  assert.match(
    html,
    /href="https:\/\/github\.com\/VocaHQ\/vocawin\/releases\/tag\/v0\.2\.1-beta"/,
  );
  assert.match(html, /"softwareVersion": "v0\.2\.1-beta"/);
  assert.match(html, /v0\.2\.1-beta/);
  assert.doesNotMatch(html, /v0\.1\.0-alpha/);
  assert.match(html, /href="https:\/\/github\.com\/VocaHQ\/vocawin\/issues"/);
  assert.match(html, /href="https:\/\/github\.com\/VocaHQ\/vocawin\/blob\/main\/docs\/setup\.md"/);
  assert.match(html, /unsigned/i);
  assert.match(html, /SmartScreen|publisher is unknown/i);
  assert.match(html, /More info, then Run anyway/i);
  assert.match(html, /\bbeta\b/i);
  assert.match(html, /<strong>VocaWin<\/strong><small>beta<\/small>/);
  assert.match(html, /<strong>VocaGateway<\/strong><small>beta<\/small>/);
  assert.doesNotMatch(html, /gateway · early/);
  assert.doesNotMatch(html, /Treat it as\s+early/i);
  assert.doesNotMatch(html, /Treat the beta as early/i);
  assert.doesNotMatch(html, /developer alpha/i);
  assert.doesNotMatch(html, /href="\/setup"/);
  assert.match(html, /download the beta/i);
  assert.match(html, /honest status:<\/span>\s*GitHub Releases has an unsigned NSIS\s+current-user\s*<code>setup\.exe<\/code>/i);
  assert.match(html, /<b>Files<\/b><span>NSIS current-user setup\.exe<\/span>/i);
  assert.doesNotMatch(html, /\bMSI\b/i);
  assert.match(html, /LimitedAvailability/);
  assert.doesNotMatch(html, /PreOrder/);
  assert.doesNotMatch(html, /no public installer/i);
  assert.doesNotMatch(html, /cannot install/i);
  assert.doesNotMatch(html, /No\.\s*There is no public installer/i);
  assert.doesNotMatch(html, /coming soon/i);
  assert.doesNotMatch(html, /100% offline/i);
  assert.doesNotMatch(html, /free forever/i);
  assert.doesNotMatch(html, /99\+\s*languages/i);
  assert.doesNotMatch(html, /AI-powered/i);
  assert.doesNotMatch(html, /googletagmanager|gtag\(|G-SHWKRJMCEN/i);
});

test("license matches PRODUCT.md AGPL-3.0-or-later", () => {
  assert.match(html, /AGPL-3\.0-or-later/);
  assert.doesNotMatch(html, /not set yet/i);
  assert.doesNotMatch(html, /License<\/b><span>Not set/i);
  assert.ok(existsSync(join(siteRoot, "..", "LICENSE")), "Missing root LICENSE");
});

test("privacy language states where processing happens", () => {
  assert.match(html, /on this Windows machine/i);
  assert.match(html, /on-device/i);
  assert.match(html, /first model download/i);
  assert.match(html, /not a Voca cloud/i);
  assert.match(html, /VocaWin does not offer a gateway mode today/i);
  assert.match(html, /Gateway mode is not on-device/i);
});

test("vocahq.com and the family are linked", () => {
  assert.match(html, /href="https:\/\/vocahq\.com\/"/);
  assert.match(html, /href="https:\/\/vocalinux\.com\/"/);
  assert.match(html, /href="https:\/\/vocamac\.com\/"/);
  assert.match(html, /href="https:\/\/vocaphone\.vocahq\.com\/"/);
  assert.match(html, /href="https:\/\/vocagateway\.vocahq\.com\/"/);
  assert.match(html, /href="https:\/\/github\.com\/VocaHQ\/vocagateway"/);
  assert.match(html, /href="https:\/\/github\.com\/VocaHQ\/vocawin"/);
  assert.match(html, /href="https:\/\/discord\.gg\/t6muquAJbm"/);
  assert.match(html, /href="https:\/\/x\.com\/vocahq"/);
  assert.doesNotMatch(html, /jatinkrmalik\/vocawin/);
});

test("family cards match PRODUCT.md phone and gateway status", () => {
  assert.match(html, /href="https:\/\/vocagateway\.vocahq\.com\/"/);
  assert.match(html, /href="https:\/\/github\.com\/VocaHQ\/vocagateway"/);
  assert.match(html, /href="https:\/\/vocaphone\.vocahq\.com\/"/);
  assert.match(html, /TestFlight/);
  assert.match(html, /1,000\s+seats/);
  assert.match(html, /Android 13\+/);
  assert.match(html, /iOS 17\+/);
  assert.match(html, /<small>android beta \/ ios testflight<\/small>/);
  assert.match(html, /<small>beta<\/small>/);
  assert.doesNotMatch(html, /<small>early<\/small>/);
  assert.doesNotMatch(html, /iPhone currently needs an iOS 17\+ source build/);
  assert.doesNotMatch(html, /beta \/ source build/);
  assert.doesNotMatch(html, /phone · beta \/ source</);
  const strip = html.slice(html.indexOf('class="family-strip'));
  assert.ok(
    strip.indexOf("vocagateway.vocahq.com") < strip.indexOf("github.com/VocaHQ/vocagateway"),
    "VocaGateway site link should come before source",
  );
});

test("decorative mockups stay out of the heading outline", () => {
  assert.match(html, /notes\.txt - Notepad/);
  assert.match(html, /Windows protected your PC/);
  assert.doesNotMatch(html, /<h[1-6][^>]*>\s*Windows protected your PC\s*<\/h[1-6]>/);
  assert.doesNotMatch(html, /<h4\b/);
});

test("animated demo is labelled, pausable, and has a static fallback", () => {
  assert.match(html, /Animated illustration, not a screenshot\./);
  assert.match(html, /data-demo data-phase="done" role="img" aria-label="Animated illustration:/);
  assert.match(html, /data-motion-toggle hidden/);
  assert.match(html, /data-install-frames/);
  assert.match(script, /motion-paused/);
  assert.match(script, /visibilitychange/);
  assert.match(css, /\.motion-paused \*/);
  assert.match(css, /\.is-playing \.big-wave i \{\s*animation/);
});

test("home page stays short", () => {
  const body = html
    .slice(html.indexOf("<main"), html.indexOf("</main>"))
    .replace(/<svg[\s\S]*?<\/svg>/g, " ")
    .replace(/<[^>]+>/g, " ");
  const words = body.split(/\s+/).filter(Boolean).length;
  assert.ok(words < 600, `main content has ${words} words`);
});

test("sticky header leaves room for in-page headings", () => {
  assert.match(css, /--sticky-offset:\s*7\.5rem/);
  assert.match(css, /scroll-padding-top:\s*var\(--sticky-offset\)/);
  assert.match(css, /h2,\s*\n\s*h3,\s*\n\s*\[id\]\s*\{/);
  assert.match(css, /scroll-margin-top:\s*var\(--sticky-offset\)/);
  assert.doesNotMatch(css, /scroll-padding-top:\s*76px/);
});

test("Windows chrome is used instead of macOS traffic lights", () => {
  assert.match(html, /class="win-captions"/);
  assert.match(css, /\.win-close::before/);
  assert.doesNotMatch(html, /traffic-lights/);
});

test("reading sections share a centered measure", () => {
  assert.match(css, /--measure:\s*1180px/);
  assert.match(css, /width:\s*min\(100%,\s*var\(--measure\)\)/);
  assert.match(css, /\.how-section > \*,/);
  assert.match(css, /\.install-section > \*,/);
});

test("privacy window keeps the title bar full width", () => {
  assert.match(html, /class="privacy-window win-window[^"]*"[\s\S]*?class="win-bar"[\s\S]*?class="privacy-body"/);
  assert.match(css, /\.privacy-body \{\s*display: grid;/);
});

test("all local image assets exist", () => {
  const localImages = [...html.matchAll(/(?:src|href)="((?:assets|favicon)[^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.ok(localImages.includes("assets/brand/voca-logo.svg"));
  for (const asset of localImages) {
    assert.ok(existsSync(join(siteRoot, asset)), `Missing ${asset}`);
  }
});

test("production metadata is complete", () => {
  assert.match(html, /rel="canonical" href="https:\/\/vocawin\.com\/"/);
  assert.match(html, /property="og:url" content="https:\/\/vocawin\.com\/"/);
  assert.match(html, /property="og:image" content="https:\/\/vocawin\.com\/assets\/og-image\.png"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  for (const asset of [
    "assets/og-image.png",
    "assets/apple-touch-icon.png",
    "assets/brand/voca-logo.svg",
    "assets/paper-dots.svg",
    "favicon.svg",
    "robots.txt",
    "sitemap.xml",
    "site.webmanifest",
  ]) {
    assert.ok(existsSync(join(siteRoot, asset)), `Missing ${asset}`);
  }
});

test("visual treatment stays flat", () => {
  const bannedFunction = ["linear-" + "gradient", "radial-" + "gradient", "conic-" + "gradient"];
  for (const token of bannedFunction) {
    assert.ok(!css.includes(token), `Unexpected ${token}`);
  }
});

test("motion has a reduced-motion fallback", () => {
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(script, /setTimeout\([\s\S]*revealNodes[\s\S]*is-visible/);
});

test("mobile navigation can be dismissed with the keyboard", () => {
  assert.match(script, /event\.key === "Escape"/);
  assert.match(script, /closeNavigation\(\{ returnFocus: true \}\)/);
});
