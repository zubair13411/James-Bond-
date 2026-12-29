import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';

const previewUrl =
  process.env.PREVIEW_URL ||
  'https://feature-advanced-rendering-g.jamesbond-game.pages.dev';

const diagnostics = {
  previewUrl,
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
      response = await page.goto(previewUrl, {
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

  // Enter the actual 3D world so the custom post-processing shaders execute
  // against streamed buildings, street surfaces, the player and live vehicles.
  const newGame = page.getByText('New Game', { exact: true }).first();
  if (await newGame.count()) {
    await newGame.click({ timeout: 12000 });
    await page.waitForTimeout(18000);
  }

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
      bodyText: (document.body?.innerText || '').slice(0, 1600),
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
        ? Array.from({ length: 8 }, () => gl.getError()).filter((code) => code !== gl.NO_ERROR)
        : [],
    };
  });

  diagnostics.page = snapshot;
  diagnostics.gameplayStarted = !/\\bNew Game\\b/.test(snapshot?.bodyText || '');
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
