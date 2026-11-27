import { AppError } from "../domain/errors.js";
import { loadConfig } from "../infrastructure/config.js";
import {
  connectGoogle,
  describeGoogleAccounts,
  disconnectGoogle,
  GOOGLE_CONNECT_SCOPES,
  type GoogleAccountDomain,
} from "../infrastructure/google/oauth.js";
import { resolveDirs } from "../infrastructure/paths.js";
import { one, rejectUnknown, type ParsedArgs } from "./parse-args.js";
import { printJson } from "./present.js";

const USAGE = "Uso: moah conta google conectar --dominio imex | estado | desconectar --dominio imex.";

export async function handleAccount(parsed: ParsedArgs): Promise<boolean> {
  if (parsed.positionals[0] !== "conta") {
    return false;
  }
  if (parsed.positionals[1] !== "google") {
    throw new AppError(USAGE, "validation");
  }
  const action = parsed.positionals[2] ?? "estado";
  const dirs = resolveDirs();
  const config = loadConfig(dirs.configDir);
  if (action === "estado") {
    rejectUnknown(parsed.options, []);
    printJson({
      ...describeGoogleAccounts(dirs.dataDir),
      clientId: Boolean(config.google.clientId),
      calendarios: config.google.calendarios,
    });
    return true;
  }
  if (action === "desconectar") {
    const domain = requireImex(parsed);
    await disconnectGoogle(dirs.dataDir, domain);
    printJson({ dominio: domain, conectada: false });
    return true;
  }
  if (action === "conectar") {
    const domain = requireImex(parsed);
    if (!config.google.clientId) {
      throw new AppError(
        "Informe google.clientId em config.json. O cliente OAuth precisa ser do tipo computador, com retorno http://127.0.0.1.",
        "validation",
      );
    }
    const email = await connectGoogle(
      { clientId: config.google.clientId, clientSecret: config.google.clientSecret },
      dirs.dataDir,
      domain,
    );
    printJson({
      dominio: domain,
      conectada: true,
      email,
      escopo: GOOGLE_CONNECT_SCOPES.join(" "),
      calendarios: config.google.calendarios,
    });
    return true;
  }
  throw new AppError(USAGE, "validation");
}

function requireImex(parsed: ParsedArgs): GoogleAccountDomain {
  rejectUnknown(parsed.options, ["dominio"]);
  const domain = one(parsed.options, "dominio");
  if (domain === "pessoal") {
    throw new AppError("A conexão da conta pessoal ainda não está disponível.", "validation");
  }
  if (domain !== "imex") {
    throw new AppError("Informe --dominio imex.", "validation");
  }
  return "imex";
}
