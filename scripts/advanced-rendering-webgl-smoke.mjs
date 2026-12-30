import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import fs from 'node:fs/promises';
import path from 'node:path';

async function inspectCanvasFrame(page) {
  const canvas = page.locator('[data-testid="atlas-3d-canvas"] canvas').first();
  if ((await canvas.count()) === 0) {
    return { canvasPresent: false, canvasVisual: null, canvasSize: null, webgl2: false };
  }

  const canvasSize = await canvas.evaluate((element) => ({
    width: element.width,
    height: element.height,
    cssWidth: element.clientWidth,
    cssHeight: element.clientHeight,
  }));

  const gpu = await canvas.evaluate((element) => {
    const gl = element.getContext('webgl2');
    if (!gl) return { webgl2: false, contextLost: null, glVersion: null, glRenderer: null, glErrors: [] };
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const glErrors = [];
    for (let i = 0; i < 8; i++) {
      const error = gl.getError();
      if (error === gl.NO_ERROR) break;
      glErrors.push(error);
    }
    return {
      webgl2: gl instanceof WebGL2RenderingContext,
      glVersion: gl.getParameter(gl.VERSION),
      glRenderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      contextLost: gl.isContextLost(),
      glErrors,
    };
  });

  // Take the canvas element itself, not the page screenshot: this measures the
  // actual 3D framebuffer and cannot be fooled by a visible HTML HUD.
  const image = await canvas.screenshot({ animations: 'disabled' });
  const png = PNG.sync.read(image);
  const bins = new Set();
  let sampled = 0;
  let nonDark = 0;
  let lumaTotal = 0;
  const strideX = Math.max(1, Math.floor(png.width / 256));
  const strideY = Math.max(1, Math.floor(png.height / 144));
  for (let y = 0; y < png.height; y += strideY) {
    for (let x = 0; x < png.width; x += strideX) {
      const offset = (y * png.width + x) * 4;
      const r = png.data[offset];
      const g = png.data[offset + 1];
      const b = png.data[offset + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sampled++;
      lumaTotal += luma;
      if (Math.max(r, g, b) > 28) nonDark++;
      bins.add(`${r >> 4},${g >> 4},${b >> 4}`);
    }
  }

  return {
    canvasPresent: true,
    canvasSize,
    ...gpu,
    canvasVisual: {
      width: png.width,
      height: png.height,
      sampledPixels: sampled,
      nonDarkPixelRatio: sampled ? Number((nonDark / sampled).toFixed(4)) : 0,
      meanLuma: sampled ? Number((lumaTotal / sampled).toFixed(2)) : 0,
      uniqueColorBins: bins.size,
    },
    canvasScreenshot: image,
  };
}

const previewUrl =
  process.env.PREVIEW_URL ||
  'https://feature-advanced-rendering-g.jamesbond-game.pages.dev';

const cinematicTestUrl = new URL(previewUrl);
cinematicTestUrl.searchParams.set('autostart', '1');
cinematicTestUrl.searchParams.set('cinematic', '1');

const diagnostics = {
  previewUrl: cinematicTestUrl.toString(),
  renderMode: 'cinematic-post-processing-forced-on-for-shader-acceptance',
  forcedGpuIdentityForSwiftShader: true,
  checkedAt: new Date().toISOString(),
  browser: null,
  page: null,
  consoleErrors: [],
  pageErrors: [],
  requestFailures: [],
  result: 'not-run',
};

await fs.mkdir('artifacts', { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: [
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
  ],
});

try {
  diagnostics.browser = await browser.version();
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });

  // The browser still uses SwiftShader, but identify it as a test GPU so the
  // app does not intentionally skip the cinematic passes under software GL.
  // This makes CI compile and draw every custom shader on every run.
  await page.addInitScript(() => {
    const prototype = WebGL2RenderingContext.prototype;
    const originalGetParameter = prototype.getParameter;
    prototype.getParameter = function (parameter) {
      if (parameter === 0x9246 || parameter === 0x1f01) {
        return 'Atlas WebGL2 Shader Acceptance Adapter';
      }
      return originalGetParameter.call(this, parameter);
    };
  });

  page.on('console', (message) => {
    if (message.type() === 'error') {
      diagnostics.consoleErrors.push(message.text().slice(0, 700));
    }
  });
  page.on('pageerror', (error) => {
    diagnostics.pageErrors.push(String(error).slice(0, 1000));
  });
  page.on('requestfailed', (request) => {
    diagnostics.requestFailures.push({
      url: request.url().slice(0, 260),
      error: request.failure()?.errorText || 'unknown',
    });
  });

  let response = null;
  let snapshot = null;
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      response = await page.goto(cinematicTestUrl.toString(), {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      });
    } catch (error) {
      diagnostics.navigationError = String(error).slice(0, 800);
    }

    await page.waitForTimeout(3000);
    snapshot = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      let gl = null;
      let webgl2 = false;
      try {
        if (canvas) {
          gl = canvas.getContext('webgl2');
          webgl2 = Boolean(gl && gl instanceof WebGL2RenderingContext);
        }
      } catch (error) {}
      const debug = gl?.getExtension('WEBGL_debug_renderer_info');
      return {
        title: document.title,
        bodyText: (document.body?.innerText || '').slice(0, 1200),
        canvasCount: document.querySelectorAll('canvas').length,
        canvasSize: canvas
          ? { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight }
          : null,
        webgl2,
        glVersion: gl?.getParameter(gl.VERSION) || null,
        glRenderer: gl && debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
        maxTextureSize: gl?.getParameter(gl.MAX_TEXTURE_SIZE) || null,
        contextLost: gl ? gl.isContextLost() : null,
        glErrors: gl
          ? Array.from({ length: 6 }, () => gl.getError()).filter((code) => code !== gl.NO_ERROR)
          : [],
      };
    });

    if (snapshot.canvasCount > 0 || /renderer unavailable/i.test(snapshot.bodyText)) break;
  }

  diagnostics.httpStatus = response?.status() ?? null;
  diagnostics.titleScreen = snapshot;

  // autostart=1 enters gameplay immediately; cinematic=1 forces every custom
  // post-processing shader to compile and execute on this test page.
  await page.waitForTimeout(18000);

  const frame = await inspectCanvasFrame(page);
  snapshot = await page.evaluate(() => ({
    title: document.title,
    bodyText: (document.body?.innerText || '').slice(0, 1600),
    canvasCount: document.querySelectorAll('[data-testid="atlas-3d-canvas"] canvas').length,
  }));
  snapshot = { ...snapshot, ...frame };
  diagnostics.page = { ...snapshot, canvasScreenshot: undefined };
  if (frame.canvasScreenshot) {
    await fs.writeFile('artifacts/advanced-rendering-canvas.png', frame.canvasScreenshot);
  }
  diagnostics.gameplayStarted = !/\bNew Game\b/.test(snapshot?.bodyText || '');
  diagnostics.consoleErrors = diagnostics.consoleErrors.slice(0, 60);
  diagnostics.pageErrors = diagnostics.pageErrors.slice(0, 40);
  diagnostics.requestFailures = diagnostics.requestFailures.slice(0, 40);

  await page.screenshot({
    path: 'artifacts/advanced-rendering-preview.png',
    fullPage: false,
    animations: 'disabled',
  });

  const shaderOrRuntimeErrors = diagnostics.consoleErrors.filter((message) =>
    /shader error|glsl|webglrenderer.*error|three\.webgl.*error|gl_invalid|context lost/i.test(message)
  );

  const passed =
    diagnostics.httpStatus === 200 &&
    snapshot?.canvasCount > 0 &&
    snapshot.webgl2 === true &&
    snapshot.contextLost === false &&
    (snapshot.glErrors?.length ?? 1) === 0 &&
    (snapshot.canvasVisual?.nonDarkPixelRatio ?? 0) > 0.08 &&
    (snapshot.canvasVisual?.uniqueColorBins ?? 0) >= 12 &&
    (snapshot.canvasVisual?.meanLuma ?? 0) > 12 &&
    diagnostics.gameplayStarted === true &&
    shaderOrRuntimeErrors.length === 0 &&
    diagnostics.pageErrors.length === 0;

  diagnostics.result = passed ? 'PASS' : 'FAIL';
  diagnostics.shaderOrRuntimeErrors = shaderOrRuntimeErrors;

  await fs.writeFile(
    'artifacts/advanced-rendering-webgl-smoke.json',
    JSON.stringify(diagnostics, null, 2),
    'utf8',
  );

  console.log(JSON.stringify(diagnostics, null, 2));
  if (!passed) process.exitCode = 1;
} finally {
  await browser.close();
}
