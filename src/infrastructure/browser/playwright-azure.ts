import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright";
import type { AzureBrowserPort, AzurePageSnapshot, AzurePageTarget } from "../../application/browser/azure-read.js";
import { AppError } from "../../domain/errors.js";

const LIMIT = 8_000;
const TIMEOUT = 25_000;
const LOGIN_TIMEOUT = 300_000;

/** Defensive network filter, not an OS sandbox or an Azure authorization mechanism. */
export function allowedReadRequest(target: AzurePageTarget, rawUrl: string, method: string, navigation: boolean): boolean {
  if (!/^(GET|HEAD)$/.test(method)) return false;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    if (navigation) return url.origin === "https://dev.azure.com" && url.pathname === new URL(target.url).pathname && !url.search;
    if (url.hostname === "dev.azure.com") {
      return url.pathname.startsWith(`/${target.organization}/`);
    }
    // Azure's static frontend assets. Never allow navigation to a CDN.
    return url.hostname.endsWith(".vsassets.io");
  } catch {
    return false;
  }
}

function safeText(value: string): string {
  // Avoid terminal control sequences from an untrusted page.
  return value.replace(/[\p{Cc}\p{Cf}]/gu, (char) => char === "\n" || char === "\t" ? char : "");
}

export async function captureAzurePage(page: Page, target: AzurePageTarget): Promise<AzurePageSnapshot> {
  if (!target.workItemId) throw new AppError("Informe um work item.", "validation");
  const response = await page.goto(target.url, { waitUntil: "domcontentloaded", timeout: TIMEOUT });
  if (!response?.ok() || !allowedReadRequest(target, page.url(), "GET", true)) {
    throw new AppError("Não consegui abrir a US autorizada. Confira autenticação e acesso.", "unavailable");
  }
  // Azure Boards is a SPA. Wait for a visible title input or work-item form, not a fixed delay.
  await page.locator('input[aria-label="Title"], input[aria-label="Título"], input.work-item-form-title-input, .work-item-form').first().waitFor({ state: "visible", timeout: TIMEOUT });
  if (!allowedReadRequest(target, page.url(), "GET", true)) {
    throw new AppError("A página mudou de destino; leitura interrompida.", "unavailable");
  }
  const snapshot = safeText(await page.locator("body").ariaSnapshot({ timeout: TIMEOUT }));
  if (!snapshot.trim()) throw new AppError("A página não apresentou conteúdo acessível.", "unavailable");
  const title = safeText(await page.title()).slice(0, 300);
  if (!allowedReadRequest(target, page.url(), "GET", true)) throw new AppError("O destino da página mudou.", "unavailable");
  return { source: target.url, workItemId: target.workItemId, title, snapshot: snapshot.slice(0, LIMIT), truncated: snapshot.length > LIMIT };
}

async function privateProfile(dataDir: string, target: AzurePageTarget): Promise<string> {
  // Resolve the operator's data root, then reject symlinks and insecure permissions below it.
  await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
  let directory = await fs.realpath(dataDir);
  const repoRoot = await fs.realpath(fileURLToPath(new URL("../../../../", import.meta.url)));
  const relative = path.relative(repoRoot, directory);
  if (relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))) {
    throw new AppError("Use um diretório de dados fora do repositório para o perfil do navegador.", "validation");
  }
  for (const part of ["browser-profiles", "imex", target.organization, target.project]) {
    directory = path.join(directory, part);
    await fs.mkdir(directory, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    const info = await fs.lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 ||
        (typeof process.getuid === "function" && info.uid !== process.getuid())) {
      throw new AppError("Perfil do navegador não é um diretório privado do usuário.", "validation");
    }
  }
  return directory;
}

export function createPlaywrightAzureBrowser(dataDir: string): AzureBrowserPort {
  async function open(target: AzurePageTarget, headless: boolean): Promise<BrowserContext> {
    const profile = await privateProfile(dataDir, target);
    // Do not pass other connectors' tokens to chromium. Keep only GUI/runtime and locale basics.
    const env: Record<string, string> = {};
    for (const key of ["HOME", "PATH", "DISPLAY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "LANG", "LC_ALL", "TZ"]) {
      const value = process.env[key];
      if (value !== undefined) env[key] = value;
    }
    return chromium.launchPersistentContext(profile, { headless, env, chromiumSandbox: true, acceptDownloads: false, serviceWorkers: "block", timeout: TIMEOUT });
  }
  return {
    async authenticate(target) {
      let context: BrowserContext | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        context = await open(target, false);
        const page = context.pages()[0] ?? await context.newPage();
        // User operates this window manually; no credentials are read by MOAH.
        const closed = new Promise<void>((resolve) => context!.once("close", () => resolve()));
        await page.goto(target.url, { waitUntil: "domcontentloaded", timeout: TIMEOUT });
        await Promise.race([closed, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AppError("Tempo de autenticação encerrado.", "unavailable")), LOGIN_TIMEOUT); })]);
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError("Não consegui abrir o perfil Chromium. Confira a instalação, a sessão gráfica e se o perfil está em uso.", "unavailable");
      } finally {
        if (timer) clearTimeout(timer);
        await context?.close().catch(() => {});
      }
    },
    async read(target) {
      let context: BrowserContext | undefined;
      try {
        context = await open(target, true);
        // Abort redirects rather than allowing a route to follow them outside its checked scope.
        await context.route("**/*", async (route) => {
          const request = route.request();
          if (!allowedReadRequest(target, request.url(), request.method(), request.isNavigationRequest())) {
            await route.abort(); return;
          }
          try {
            const response = await route.fetch({ maxRedirects: 0, timeout: TIMEOUT });
            if (response.status() >= 300 && response.status() < 400) await route.abort();
            else await route.fulfill({ response });
          } catch { await route.abort().catch(() => {}); }
        });
        await context.routeWebSocket("**/*", (socket) => socket.close());
        const page = context.pages()[0] ?? await context.newPage();
        return await captureAzurePage(page, target);
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError("Não consegui ler a US. Confira Chromium, perfil autenticado, acesso e compatibilidade da página com leitura restrita.", "unavailable");
      } finally {
        await context?.close().catch(() => {});
      }
    },
  };
}
