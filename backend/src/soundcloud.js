import axios from "axios";
import https from "node:https";
import { chromium } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import { execSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

// Allow self-signed / intercepted SSL certs (VPN / corporate proxy environments)
const httpsAgent = new https.Agent({ rejectUnauthorized: false });

// Apply all stealth patches — masks headless signals from DataDome/bot-detection
chromium.use(StealthPlugin());

// On macOS dev: set CHROME_PATH in .env to use your installed Chrome.
// In Docker: leave unset — Playwright will use its own bundled Chromium.
const CHROME_PATH = process.env.CHROME_PATH || null;

// Persistent profile dir — keeps cookies/sessions across uploads
const DEBUG_PROFILE = path.join(os.homedir(), ".sc-upload-chrome");

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

// ── Browser context (persistent profile + stealth + headless) ─────────────────
let _ctx = null;

async function killExistingChrome() {
  // Kill any Chrome process holding the SingletonLock on our profile
  try {
    execSync(
      `pkill -f "user-data-dir=${DEBUG_PROFILE}" 2>/dev/null || true`,
      { stdio: "ignore" }
    );
    await new Promise((r) => setTimeout(r, 800));
  } catch { /* ignore */ }

  // Remove stale SingletonLock if Chrome didn't clean up
  const lockFile = path.join(DEBUG_PROFILE, "SingletonLock");
  await fs.rm(lockFile, { force: true }).catch(() => {});
}

async function ensureContext() {
  if (_ctx) {
    try { _ctx.pages(); return _ctx; } catch { _ctx = null; }
  }

  console.log("[upload] launching stealth headless Chrome...");
  await fs.mkdir(DEBUG_PROFILE, { recursive: true });
  await killExistingChrome();

  _ctx = await chromium.launchPersistentContext(DEBUG_PROFILE, {
    headless: true,
    ...(CHROME_PATH ? { executablePath: CHROME_PATH } : {}),
    viewport: { width: 1280, height: 800 },
    userAgent: UA,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-blink-features=AutomationControlled",
      "--disable-infobars"
    ]
  });

  console.log("[upload] ✓ stealth Chrome ready (headless, invisible)");
  return _ctx;
}

// ── CAPTCHA detection ──────────────────────────────────────────────────────────

async function detectCaptcha(page) {
  try {
    return await page.evaluate(() => {
      if ([...document.querySelectorAll("iframe")].some(
        (f) => f.src?.includes("captcha-delivery") || f.src?.includes("geo.captcha-delivery")
      )) return true;
      const t = document.body?.innerText || "";
      return (
        t.includes("Verification Required") ||
        t.includes("Мы хотим удостовериться") ||
        t.includes("Проведите вправо") ||
        t.includes("Доступ временно ограничен") ||
        t.includes("Slide right") ||
        !!document.querySelector("[id*='captcha'], [class*='datadome']")
      );
    });
  } catch { return false; }
}

// ── File injection via CDP (no coordinate clicking, pierces Shadow DOM) ──────

async function injectFileViaCDP(page, filePath) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });

    function findFileInput(node) {
      if (node.nodeName === "INPUT") {
        const attrs = node.attributes || [];
        const i = attrs.indexOf("type");
        if (i !== -1 && attrs[i + 1] === "file") return node.nodeId;
      }
      for (const child of node.children || []) {
        const r = findFileInput(child);
        if (r) return r;
      }
      for (const sr of node.shadowRoots || []) {
        for (const child of sr.children || []) {
          const r = findFileInput(child);
          if (r) return r;
        }
      }
      return null;
    }

    const nodeId = findFileInput(root);
    if (!nodeId) return false;

    await cdp.send("DOM.setFileInputFiles", { files: [filePath], nodeId });
    console.log("[upload] ✓ file injected via CDP (no clicking)");
    return true;
  } finally {
    await cdp.detach().catch(() => {});
  }
}

// ── Upload button click via CDP (finds button by text, gets exact coords) ─────

async function clickUploadButtonViaCDP(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });

    function hasText(node, text) {
      if (node.nodeName === "#text" && node.nodeValue?.trim() === text) return true;
      for (const c of node.children || []) if (hasText(c, text)) return true;
      return false;
    }

    function findButton(node) {
      if ((node.nodeName === "BUTTON" || node.nodeName === "A") && hasText(node, "Upload")) {
        return node.nodeId;
      }
      for (const child of node.children || []) {
        const r = findButton(child);
        if (r) return r;
      }
      for (const sr of node.shadowRoots || []) {
        for (const child of sr.children || []) {
          const r = findButton(child);
          if (r) return r;
        }
      }
      return null;
    }

    const nodeId = findButton(root);
    if (!nodeId) { console.log("[upload] Upload button not found in DOM"); return false; }

    const boxResult = await cdp.send("DOM.getBoxModel", { nodeId }).catch(() => null);
    if (!boxResult?.model?.border) {
      console.log("[upload] getBoxModel failed, will use fallback coords");
      return false;
    }

    // border is a Quad [x0,y0, x1,y1, x2,y2, x3,y3]
    const b = boxResult.model.border;
    const cx = (b[0] + b[2] + b[4] + b[6]) / 4;
    const cy = (b[1] + b[3] + b[5] + b[7]) / 4;

    console.log(`[upload] clicking Upload button at (${Math.round(cx)}, ${Math.round(cy)})`);
    await page.mouse.click(cx, cy);
    return true;
  } finally {
    await cdp.detach().catch(() => {});
  }
}

// ── Track URL extraction via CDP DOM (pierces closed Shadow DOM) ──────────────

async function extractTrackUrlViaCDP(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });

    function collectHrefs(node, out = []) {
      if (node.nodeName === "A") {
        const attrs = node.attributes || [];
        const idx = attrs.indexOf("href");
        if (idx !== -1) out.push(attrs[idx + 1]);
      }
      for (const child of node.children || []) collectHrefs(child, out);
      for (const sr of node.shadowRoots || []) {
        for (const child of sr.children || []) collectHrefs(child, out);
      }
      return out;
    }

    const hrefs = collectHrefs(root);
    console.log("[upload] CDP DOM hrefs:", hrefs.filter(Boolean).join(", ").slice(0, 300));

    const normalize = (href) => {
      if (!href) return null;
      if (href.startsWith("/")) return `https://soundcloud.com${href}`;
      if (href.startsWith("http")) return href;
      return null;
    };

    const RESERVED = new Set(["upload","stream","you","login","signup","legal","privacy",
      "help","pages","settings","notifications","messages","people","discover","charts",
      "artists","feed","library","search"]);
    const RESERVED_SECOND = new Set(["sets","reposts","followers","following","tracks","albums","likes"]);

    const isTrackUrl = (href) => {
      const full = normalize(href);
      if (!full || !full.includes("soundcloud.com/")) return false;
      try {
        const u = new URL(full);
        if (u.hostname !== "soundcloud.com") return false;
        const parts = u.pathname.replace(/^\/|\/$/g, "").split("/").filter(Boolean);
        return parts.length === 2 && !RESERVED.has(parts[0]) && !RESERVED_SECOND.has(parts[1]);
      } catch { return false; }
    };

    const found = hrefs.map(normalize).find(isTrackUrl) || null;
    if (found) console.log(`[upload] CDP DOM found track URL: ${found}`);
    else console.log("[upload] CDP DOM: no track URL found");
    return found;
  } catch (e) {
    console.log("[upload] CDP DOM error:", e.message.split("\n")[0]);
    return null;
  } finally {
    await cdp.detach().catch(() => {});
  }
}

// ── Main SoundCloud client ────────────────────────────────────────────────────

export class SoundCloudClient {
  constructor(tokenStore) {
    this.tokenStore = tokenStore;
  }

  async setToken(userId, rawToken, datadome = "") {
    await this.tokenStore.set(userId, {
      accessToken: rawToken.trim(),
      datadome: datadome.trim()
    });
  }

  async getToken(userId) {
    const stored = await this.tokenStore.get(userId);
    if (!stored?.accessToken)
      throw new Error("Token not set. Paste your oauth_token first.");
    return stored;
  }

  async getMe(userId) {
    const { accessToken } = await this.getToken(userId);
    const res = await axios.get("https://api-v2.soundcloud.com/me", {
      headers: {
        Authorization: `OAuth ${accessToken}`,
        Accept: "application/json",
        "User-Agent": UA
      },
      timeout: 15_000,
      httpsAgent
    });
    return res.data;
  }

  async uploadTrack({ userId, fileBuffer, fileName, title, description, sharing = "private" }) {
    const { accessToken, datadome } = await this.getToken(userId);
    const safeFilename = (fileName || "upload.mp3").replace(/[^\w.\-]/g, "_");
    console.log(`[upload] "${title}" size=${fileBuffer.length}`);

    const tmpPath = path.join(os.tmpdir(), `sc_${Date.now()}_${safeFilename}`);
    await fs.writeFile(tmpPath, fileBuffer);

    const ctx = await ensureContext();
    const page = await ctx.newPage();

    try {
      // Inject oauth_token + datadome cookies so the browser is logged in
      const cookiesToSet = [];
      if (accessToken) {
        cookiesToSet.push({
          name: "oauth_token", value: accessToken,
          domain: ".soundcloud.com", path: "/",
          secure: true, httpOnly: false, sameSite: "Lax"
        });
      }
      if (datadome) {
        cookiesToSet.push({
          name: "datadome", value: datadome,
          domain: ".soundcloud.com", path: "/",
          secure: true, httpOnly: true, sameSite: "Strict"
        });
      }
      if (cookiesToSet.length) {
        await ctx.addCookies(cookiesToSet);
        console.log("[upload] ✓ cookies injected (oauth_token + datadome)");
      }

      // ── 1. Navigate ──────────────────────────────────────────────────────────
      console.log("[upload] navigating to soundcloud.com/upload...");
      await page.goto("https://soundcloud.com/upload", { waitUntil: "domcontentloaded", timeout: 60_000 });
      // Wait until the SPA finishes rendering (no pending network requests)
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
      console.log(`[upload] url: ${page.url()}`);

      if (await detectCaptcha(page)) {
        const captchaPath = path.join(os.tmpdir(), `sc_captcha_${Date.now()}.png`);
        await page.screenshot({ path: captchaPath });
        console.log(`[upload] ⚠️  CAPTCHA detected — screenshot: ${captchaPath}`);
        throw new Error(
          "CAPTCHA detected. Please update your datadome cookie in Settings and retry.\n" +
          "Screenshot saved to: " + captchaPath
        );
      }

      try {
        await page.click("#onetrust-accept-btn-handler", { timeout: 3000 });
        await page.waitForTimeout(500);
      } catch { /* no banner */ }

      // Check login via cookie presence
      const isLoggedIn = async () => {
        const cookies = await ctx.cookies("https://soundcloud.com");
        return cookies.some((c) => c.name === "oauth_token");
      };

      if (page.url().includes("/login") || page.url().includes("/signin") || !(await isLoggedIn())) {
        throw new Error(
          "Not logged in. Please set your oauth_token cookie in Settings and retry."
        );
      }

      const dbgPath = path.join(os.tmpdir(), `sc_upload_${Date.now()}.png`);
      await page.screenshot({ path: dbgPath });
      console.log(`[upload] screenshot: ${dbgPath}`);

      // ── 2. Inject file — four strategies in order ────────────────────────────

      // Give the SPA extra time to render the upload zone
      await page.waitForTimeout(2_000);

      // Strategy A: Playwright setInputFiles (works if input exists in DOM)
      let fileInjected = false;
      try {
        await page.locator('input[type=file]').first().setInputFiles(tmpPath, { timeout: 5_000 });
        console.log("[upload] ✓ file set via Playwright setInputFiles");
        fileInjected = true;
      } catch { /* input not yet in DOM */ }

      // Strategy B: CDP DOM traversal (pierces closed Shadow DOM)
      if (!fileInjected) {
        console.log("[upload] setInputFiles failed, trying CDP inject...");
        fileInjected = await injectFileViaCDP(page, tmpPath);
      }

      // Strategy C: click upload zone → native file chooser
      if (!fileInjected) {
        console.log("[upload] CDP inject failed, trying file chooser via upload zone click...");
        const uploadZoneSelectors = [
          'button:has-text("Choose a file")',
          'button:has-text("Upload a file")',
          '[data-testid="upload-area"]',
          '.upload__area',
          '.sc-uploadWidget__uploadArea',
          '.uploadWidget__uploadArea',
          'label[for]',
        ];
        try {
          const [chooser] = await Promise.all([
            page.waitForEvent("filechooser", { timeout: 10_000 }),
            (async () => {
              for (const sel of uploadZoneSelectors) {
                try { await page.click(sel, { timeout: 2_000 }); return; } catch { /* try next */ }
              }
              await page.mouse.click(640, 400);
            })()
          ]);
          await chooser.setFiles(tmpPath);
          console.log("[upload] ✓ file set via file chooser");
          fileInjected = true;
        } catch { /* filechooser didn't fire */ }
      }

      // Strategy D: drag-and-drop simulation via DataTransfer API
      // (works when SoundCloud uses a drop zone instead of a file input)
      if (!fileInjected) {
        console.log("[upload] trying drag-and-drop simulation...");
        try {
          const fileBuffer = await fs.readFile(tmpPath);
          const mimeType = safeFilename.match(/\.mp3$/i) ? "audio/mpeg"
            : safeFilename.match(/\.wav$/i)  ? "audio/wav"
            : safeFilename.match(/\.flac$/i) ? "audio/flac"
            : safeFilename.match(/\.ogg$/i)  ? "audio/ogg"
            : "audio/mpeg";
          const base64 = fileBuffer.toString("base64");

          await page.evaluate(async ({ b64, fileName, mimeType }) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const file = new File([bytes], fileName, { type: mimeType });
            const dt = new DataTransfer();
            dt.items.add(file);

            // Dispatch drag events on every plausible upload zone
            const zones = [
              ...document.querySelectorAll(
                '[class*="upload"], [class*="Upload"], [data-testid*="upload"], [class*="dropzone"], [class*="Dropzone"]'
              ),
              document.querySelector("main"),
              document.body,
            ].filter(Boolean);

            for (const zone of zones) {
              zone.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true }));
              zone.dispatchEvent(new DragEvent("dragover",  { dataTransfer: dt, bubbles: true }));
              zone.dispatchEvent(new DragEvent("drop",      { dataTransfer: dt, bubbles: true }));
            }

            // Also patch any hidden <input type=file> that appeared after events
            for (const input of document.querySelectorAll("input[type=file]")) {
              Object.defineProperty(input, "files", { value: dt.files, configurable: true });
              input.dispatchEvent(new Event("change", { bubbles: true }));
              input.dispatchEvent(new InputEvent("input", { bubbles: true }));
            }
          }, { b64: base64, fileName: safeFilename, mimeType });

          console.log("[upload] ✓ drag-and-drop simulation dispatched");
          fileInjected = true;
        } catch (e) {
          console.log("[upload] drag-and-drop simulation failed:", e.message.split("\n")[0]);
        }
      }

      // ── 3. Wait for metadata form + set up API listener + click Upload ────────
      // Wait until SoundCloud finishes processing the file (form appears)
      await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});

      const metaPath = path.join(os.tmpdir(), `sc_meta_${Date.now()}.png`);
      await page.screenshot({ path: metaPath });
      console.log(`[upload] metadata screenshot: ${metaPath}`);

      // Set up API listener BEFORE clicking Upload
      let resolveApiUrl;
      const apiUrlPromise = new Promise((res) => { resolveApiUrl = res; });
      const apiHandler = async (resp) => {
        const url = resp.url();
        const method = resp.request().method();
        if (
          url.includes("api-v2.soundcloud.com/tracks") &&
          (method === "POST" || method === "PUT" || method === "PATCH")
        ) {
          const json = await resp.json().catch(() => ({}));
          const purl = json?.permalink_url ?? null;
          if (purl) { console.log(`[upload] API tracks → ${purl}`); resolveApiUrl(purl); }
        }
      };
      ctx.on("response", apiHandler);

      // Click Upload — try CDP button search first, fall back to fixed coords
      const uploadClicked = await clickUploadButtonViaCDP(page);
      if (!uploadClicked) {
        console.log("[upload] CDP button not found, using fallback coords...");
        await page.mouse.click(Math.round(1280 * 0.92), Math.round(800 * 0.96));
      }
      console.log("[upload] Upload clicked, waiting for track URL...");

      // ── 4. Wait for URL — race API response vs DOM traversal (max 15s) ────────
      const trackUrl = await Promise.race([
        apiUrlPromise,
        // Poll CDP DOM every 2s until track URL appears (up to 15s)
        (async () => {
          for (let i = 0; i < 7; i++) {
            await new Promise((r) => setTimeout(r, 2000));
            const url = await extractTrackUrlViaCDP(page);
            if (url) return url;
          }
          return null;
        })()
      ]);

      const successPath = path.join(os.tmpdir(), `sc_success_${Date.now()}.png`);
      await page.screenshot({ path: successPath });
      console.log(`[upload] success screenshot: ${successPath}`);

      ctx.off("response", apiHandler);

      if (!trackUrl) {
        throw new Error("Upload succeeded but could not retrieve track URL. Check: " + successPath);
      }

      console.log(`[upload] ✓ done: ${trackUrl}`);
      return { permalink_url: trackUrl };

    } finally {
      await page.close().catch(() => {});
      await fs.unlink(tmpPath).catch(() => {});
    }
  }
}
