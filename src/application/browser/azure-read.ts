import { AppError } from "../../domain/errors.js";

export interface AzureBrowserSettings {
  enabled: boolean;
  organization: string;
  project: string;
}

export interface AzurePageTarget {
  organization: string;
  project: string;
  url: string;
  workItemId: string | null;
}

export interface AzurePageSnapshot {
  source: string;
  workItemId: string;
  title: string;
  snapshot: string;
  truncated: boolean;
}

export interface AzureBrowserPort {
  authenticate(target: AzurePageTarget): Promise<void>;
  read(target: AzurePageTarget): Promise<AzurePageSnapshot>;
}

/** Only a manual, explicitly authorized IMEX command can reach this port. */
export function authorizeAzureBrowser(settings: AzureBrowserSettings, domain: string | null, confirmed: boolean, workItemId: string | null): AzurePageTarget {
  if (domain !== "imex" || !confirmed || !settings.enabled) {
    throw new AppError("Navegador IMEX desabilitado ou não autorizado. Consulte moah browser ajuda.", "validation");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(settings.organization) ||
      !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/.test(settings.project) ||
      settings.project.endsWith(" ")) {
    throw new AppError("Configure organização e projeto Azure válidos no ambiente local.", "validation");
  }
  if (workItemId !== null && !/^[1-9]\d{0,9}$/.test(workItemId)) {
    throw new AppError("Informe um único ID numérico de work item.", "validation");
  }
  const base = `https://dev.azure.com/${settings.organization}/${encodeURIComponent(settings.project)}`;
  return { organization: settings.organization, project: settings.project, url: workItemId === null ? base : `${base}/_workitems/edit/${workItemId}`, workItemId };
}

/** Snapshots are evidence, not commands. No inference, execution or persistence here. */
export async function readAzureWorkItem(port: AzureBrowserPort, settings: AzureBrowserSettings, domain: string | null, confirmed: boolean, id: string): Promise<AzurePageSnapshot> {
  const target = authorizeAzureBrowser(settings, domain, confirmed, id);
  return port.read(target);
}
