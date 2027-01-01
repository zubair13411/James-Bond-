import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import fs from 'node:fs/promises';

async function inspectCanvasFrame(page, mode) {
  const canvas = page.locator('[data-testid="atlas-3d-canvas"] canvas').first();
  if ((await canvas.count()) === 0) {
    return { canvasPresent: false, canvasVisual: null, canvasSize: null, webgl2: false };
  }

  const canvasSize = await canvas.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      width: element.width,
      height: element.height,
      cssWidth: element.clientWidth,
      cssHeight: element.clientHeight,
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
    };
  });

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
      glRenderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      contextLost: gl.isContextLost(),
      glErrors,
    };
  });

  // Do not screenshot the canvas locator directly: a live WebGL canvas is
  // never visually stable, so Playwright's element-screenshot stability wait
  // can time out even while frames are rendering correctly. Capture the viewport
  // once, then crop the canvas rectangle out of that single frame.
  const pageImage = await page.screenshot({
    path: `artifacts/advanced-rendering-${mode}-preview.png`,
    fullPage: false,
    animations: 'disabled',
    caret: 'hide',
    timeout: 120000,
  });
  const fullFrame = PNG.sync.read(pageImage);
  const viewport = page.viewportSize() ?? { width: fullFrame.width, height: fullFrame.height };
  const scaleX = fullFrame.width / Math.max(1, viewport.width);
  const scaleY = fullFrame.height / Math.max(1, viewport.height);
  const left = Math.max(0, Math.min(fullFrame.width - 1, Math.floor(canvasSize.left * scaleX)));
  const top = Math.max(0, Math.min(fullFrame.height - 1, Math.floor(canvasSize.top * scaleY)));
  const right = Math.max(left + 1, Math.min(fullFrame.width, Math.ceil(canvasSize.right * scaleX)));
  const bottom = Math.max(top + 1, Math.min(fullFrame.height, Math.ceil(canvasSize.bottom * scaleY)));
  const png = new PNG({ width: right - left, height: bottom - top });
  for (let y = 0; y < png.height; y++) {
    const sourceStart = ((top + y) * fullFrame.width + left) * 4;
    const sourceEnd = sourceStart + png.width * 4;
    fullFrame.data.copy(png.data, y * png.width * 4, sourceStart, sourceEnd);
  }
  const image = PNG.sync.write(png);
  const bins = new Set();
  let sampled = 0;
  let nonDark = 0;
  let lumaTotal = 0;
  const strideX = Math.max(1, Math.floor(png.width / 256));
  const strideY = Math.max(1, Math.floor(png.height / 144));

  for (let y = 0; y < png.height; y += strideY) {
    for (let x = 0; x < png.width; x += strideX) {
      const offset = (y * png.width + x) * 4;
      const red = png.data[offset];
      const green = png.data[offset + 1];
      const blue = png.data[offset + 2];
      const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      sampled++;
      lumaTotal += luma;
      if (Math.max(red, green, blue) > 28) nonDark++;
      bins.add(`${red >> 4},${green >> 4},${blue >> 4}`);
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

function hasVisibleWorld(frame) {
  return Boolean(
    frame.canvasPresent &&
    frame.canvasSize?.width > 1 &&
    frame.canvasSize?.height > 1 &&
    frame.webgl2 === true &&
    frame.contextLost === false &&
    (frame.glErrors?.length ?? 1) === 0 &&
    (frame.canvasVisual?.nonDarkPixelRatio ?? 0) > 0.08 &&
    (frame.canvasVisual?.uniqueColorBins ?? 0) >= 12 &&
    (frame.canvasVisual?.meanLuma ?? 0) > 12
  );
}

const previewUrl = process.env.PREVIEW_URL || 'http://127.0.0.1:4173';
const directUrl = new URL(previewUrl);
directUrl.searchParams.set('autostart', '1');
directUrl.searchParams.delete('cinematic');
directUrl.searchParams.set('debugPlayer', '1');

const cinematicUrl = new URL(previewUrl);
cinematicUrl.searchParams.set('autostart', '1');
cinematicUrl.searchParams.set('cinematic', '1');
cinematicUrl.searchParams.set('debugPlayer', '1');

const diagnostics = {
  checkedAt: new Date().toISOString(),
  browser: null,
  titleMenu: null,
  directRender: null,
  cinematicRender: null,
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

function attachDiagnostics(page, mode) {
  page.on('console', (message) => {
    if (message.type() === 'error') {
      diagnostics.consoleErrors.push({ mode, message: message.text().slice(0, 900) });
    }
  });
  page.on('pageerror', (error) => {
    diagnostics.pageErrors.push({ mode, message: String(error).slice(0, 1200) });
  });
  page.on('requestfailed', (request) => {
    diagnostics.requestFailures.push({
      mode,
      url: request.url().slice(0, 260),
      error: request.failure()?.errorText || 'unknown',
    });
  });
}

async function runTitleMenuCase(url) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  attachDiagnostics(page, 'title-menu');
  const titleUrl = new URL(url);
  titleUrl.searchParams.delete('autostart');
  titleUrl.searchParams.delete('cinematic');
  titleUrl.searchParams.delete('debugPlayer');

  let response = null;
  let menuState = null;
  try {
    response = await page.goto(titleUrl.toString(), {
      waitUntil: 'domcontentloaded',
      timeout: 45000,
    });
    await page.getByRole('heading', { name: 'James Bond' }).waitFor({ state: 'visible', timeout: 90000 });
    await page.getByRole('button', { name: /New game/i }).waitFor({ state: 'visible', timeout: 30000 });

    menuState = await page.evaluate(() => {
      const shell = document.querySelector('.main-menu-shell');
      const canvas = document.querySelector('[data-testid="atlas-3d-canvas"] canvas');
      const gl = canvas?.getContext('webgl2');
      return {
        title: document.querySelector('h1')?.getAttribute('aria-label') || document.querySelector('h1')?.innerText || '',
        hasNewGame: [...document.querySelectorAll('button')].some((button) => /new game/i.test(button.textContent || '')),
        dossierHeading: [...document.querySelectorAll('h2')].some((heading) => /open the dossier/i.test(heading.textContent || '')),
        navigationItems: document.querySelectorAll('.menu-index-item').length,
        hasCanvas: Boolean(canvas),
        webgl2: Boolean(gl && gl instanceof WebGL2RenderingContext),
        contextLost: gl ? gl.isContextLost() : null,
        scrollHeight: shell?.scrollHeight ?? 0,
        clientHeight: shell?.clientHeight ?? 0,
        staticHeroImageCount: document.querySelectorAll('img[src*="atlas_london_twilight"]').length,
      };
    });

    await page.screenshot({
      path: 'artifacts/title-menu-preview.png',
      fullPage: false,
      animations: 'disabled',
      caret: 'hide',
      timeout: 60000,
    });

    await page.locator('.main-menu-shell').evaluate((element) => {
      element.style.scrollBehavior = 'auto';
      element.scrollTop = element.scrollHeight;
      element.style.scrollBehavior = '';
    });
    await page.waitForFunction(() => {
      const shell = document.querySelector('.main-menu-shell');
      return shell && Number.parseFloat(getComputedStyle(shell).getPropertyValue('--menu-scroll-progress')) > 0.95;
    }, { timeout: 10000 });
    const scrollState = await page.locator('.main-menu-shell').evaluate((element) => ({
      scrollTop: element.scrollTop,
      scrollHeight: element.scrollHeight,
      progress: Number.parseFloat(getComputedStyle(element).getPropertyValue('--menu-scroll-progress')) || 0,
    }));
    await page.screenshot({
      path: 'artifacts/title-menu-dossier-preview.png',
      fullPage: false,
      animations: 'disabled',
      caret: 'hide',
      timeout: 60000,
    });

    const menuPassed = Boolean(
      response?.status() === 200 &&
      menuState?.hasNewGame &&
      menuState?.dossierHeading &&
      menuState?.navigationItems >= 7 &&
      menuState?.hasCanvas &&
      menuState?.webgl2 &&
      menuState?.contextLost === false &&
      menuState?.staticHeroImageCount === 0 &&
      scrollState.scrollTop > 0 &&
      scrollState.progress > 0.85
    );
    return {
      httpStatus: response?.status() ?? null,
      menuState,
      scrollState,
      menuPassed,
    };
  } catch (error) {
    return {
      httpStatus: response?.status() ?? null,
      menuState,
      error: String(error).slice(0, 1400),
      menuPassed: false,
    };
  } finally {
    await page.close();
  }
}

async function runCase(url, mode, forceSoftwareGpuAcceptance) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  attachDiagnostics(page, mode);

  if (forceSoftwareGpuAcceptance) {
    // The physical CI renderer remains SwiftShader. This test-only identity
    // override lets the app exercise the optional shader pipeline instead of
    // skipping it solely because the renderer identifies itself as software.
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
  }

  let response = null;
  let snapshot = null;
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      response = await page.goto(url.toString(), {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      });
    } catch (error) {
      diagnostics[`${mode}NavigationError`] = String(error).slice(0, 900);
    }

    await page.waitForTimeout(3000);
    snapshot = await page.evaluate(() => ({
      title: document.title,
      bodyText: (document.body?.innerText || '').slice(0, 1600),
      canvasCount: document.querySelectorAll('[data-testid="atlas-3d-canvas"] canvas').length,
    }));
    if (snapshot.canvasCount > 0) break;
  }

  await page.waitForTimeout(10000);
  const playerDebug = await Promise.race([
    page.evaluate(() => (window).__ATLAS_PLAYER_DEBUG ?? null)
      .catch((error) => ({ inspectionError: String(error).slice(0, 700) })),
    new Promise((resolve) => setTimeout(() => resolve({ inspectionTimedOut: true }), 5000)),
  ]);
  diagnostics[`${mode}PlayerDebug`] = playerDebug;
  const frame = await inspectCanvasFrame(page, mode);
  const pageState = await page.evaluate(() => ({
    title: document.title,
    bodyText: (document.body?.innerText || '').slice(0, 1600),
    canvasCount: document.querySelectorAll('[data-testid="atlas-3d-canvas"] canvas').length,
  }));

  if (frame.canvasScreenshot) {
    await fs.writeFile(`artifacts/advanced-rendering-${mode}-canvas.png`, frame.canvasScreenshot);
  }

  await page.close();
  return {
    httpStatus: response?.status() ?? null,
    gameplayStarted: !/\bNew Game\b/.test(pageState.bodyText || ''),
    bodyText: pageState.bodyText,
    playerDebug,
    ...frame,
    canvasScreenshot: undefined,
    visualPass: hasVisibleWorld(frame),
  };
}

async function persistDiagnostics() {
  await fs.writeFile(
    'artifacts/advanced-rendering-webgl-smoke.json',
    JSON.stringify(diagnostics, null, 2),
    'utf8',
  );
}

try {
  diagnostics.browser = await browser.version();
  diagnostics.titleMenu = await runTitleMenuCase(previewUrl);
  await persistDiagnostics();
  diagnostics.directRender = await runCase(directUrl, 'direct', false);
  await persistDiagnostics();
  diagnostics.cinematicRender = await runCase(cinematicUrl, 'cinematic', true);
  await persistDiagnostics();

  const shaderOrRuntimeErrors = diagnostics.consoleErrors.filter(({ message }) =>
    /shader error|glsl|webglrenderer.*error|three\.webgl.*error|gl_invalid|invalid_operation|program not valid|context lost/i.test(message)
  );

  const directPassed =
    diagnostics.directRender.httpStatus === 200 &&
    diagnostics.directRender.gameplayStarted &&
    diagnostics.directRender.visualPass;

  const cinematicPassed =
    diagnostics.cinematicRender.httpStatus === 200 &&
    diagnostics.cinematicRender.gameplayStarted &&
    diagnostics.cinematicRender.visualPass;

  diagnostics.shaderOrRuntimeErrors = shaderOrRuntimeErrors;
  diagnostics.result =
    diagnostics.titleMenu?.menuPassed === true &&
    directPassed &&
    cinematicPassed &&
    shaderOrRuntimeErrors.length === 0 &&
    diagnostics.pageErrors.length === 0
      ? 'PASS'
      : 'FAIL';

  await persistDiagnostics();
  console.log(JSON.stringify(diagnostics, null, 2));
  if (diagnostics.result !== 'PASS') process.exitCode = 1;
} finally {
  await browser.close();
}
