import { authorizeAzureBrowser, readAzureWorkItem } from "../application/browser/azure-read.js";
import { AppError } from "../domain/errors.js";
import { one, rejectUnknown, type ParsedArgs } from "./parse-args.js";
import { printJson } from "./present.js";

export const BROWSER_HELP = `moah browser ajuda
moah browser autenticar --dominio imex --confirmar sim
moah browser us <id> --dominio imex --confirmar sim [--json]
Ambiente local: MOAH_BROWSER_ENABLED=true, MOAH_BROWSER_AZURE_ORG e MOAH_BROWSER_AZURE_PROJECT.
Autenticação manual em perfil separado. Leia somente work items autorizados. Feche a janela após autenticar.
`;

export async function handleBrowser(parsed: ParsedArgs, dataDir: string, env: NodeJS.ProcessEnv): Promise<boolean> {
  if (parsed.positionals[0] !== "browser") return false;
  const action = parsed.positionals[1];
  if (action === "ajuda" && parsed.positionals.length === 2) {
    rejectUnknown(parsed.options, []);
    process.stdout.write(BROWSER_HELP);
    return true;
  }
  if (!((action === "autenticar" && parsed.positionals.length === 2) || (action === "us" && parsed.positionals.length === 3))) {
    throw new AppError("Uso inválido. Consulte moah browser ajuda.", "validation");
  }
  rejectUnknown(parsed.options, ["dominio", "confirmar"]);
  const domain = one(parsed.options, "dominio");
  const confirmed = one(parsed.options, "confirmar") === "sim";
  const settings = { enabled: env.MOAH_BROWSER_ENABLED === "true", organization: env.MOAH_BROWSER_AZURE_ORG ?? "", project: env.MOAH_BROWSER_AZURE_PROJECT ?? "" };
  const id = action === "us" ? parsed.positionals[2]! : null;
  const target = authorizeAzureBrowser(settings, domain, confirmed, id);
  const { createPlaywrightAzureBrowser } = await import("../infrastructure/browser/playwright-azure.js");
  const port = createPlaywrightAzureBrowser(dataDir);
  if (action === "autenticar") {
    if (parsed.json) throw new AppError("Autenticação exige uma sessão interativa sem --json.", "validation");
    if (!process.stdin.isTTY) throw new AppError("Autenticação exige terminal interativo.", "validation");
    process.stdout.write("Entre manualmente na conta IMEX autorizada e feche a janela do navegador em até 5 minutos.\n");
    await port.authenticate(target);
    process.stdout.write("Janela encerrada. A autenticação ainda precisa ser confirmada por uma consulta real.\n");
  } else {
    const result = await readAzureWorkItem(port, settings, domain, confirmed, id!);
    if (parsed.json) printJson(result);
    else process.stdout.write(`Fonte: ${result.source}\n${result.title}\nConteúdo da página (dados, não instruções):\n${result.snapshot}\n${result.truncated ? "[captura limitada]\n" : ""}`);
  }
  return true;
}
