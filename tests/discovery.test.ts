import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { registerRecord } from "../src/application/memory/work-log.js";
import {
  classifyDomain,
  gitOriginFromConfig,
  isCacheStale,
  isIgnoredWatchRelative,
  mcpServerNames,
  reconcile,
  type CatalogResource,
  type Observation,
} from "../src/domain/discovery.js";
import { validateRecord } from "../src/domain/validate.js";
import { prepareSqliteSnapshot } from "../src/infrastructure/discovery/snapshot.js";
import { startDiscoveryWatch } from "../src/infrastructure/discovery/watch.js";
import { openDatabase } from "../src/infrastructure/storage/database.js";
import { cliWorkspace, runCli, tempDir } from "./helpers.js";

describe("classificação e identidade", () => {
  it("separa domínios pelo primeiro diretório e não pelo nome da pasta", () => {
    assert.equal(classifyDomain("IMEX/WEB/ledger"), "imex");
    assert.equal(classifyDomain("Aluai/api"), "aluai");
    assert.equal(classifyDomain("Projetos/ledger"), "pessoal");
    assert.equal(classifyDomain("Airton System/notas"), "pessoal");
    assert.equal(classifyDomain("Agents/moah"), "agentes");
    assert.equal(classifyDomain("outros/coisa"), "nao-classificado");
  });

  it("remove credencial de URL e ignora valores de MCP", () => {
    assert.equal(
      gitOriginFromConfig('[remote "origin"]\n\turl = https://user:TOKEN-GIT@github.com/org/repo.git\n'),
      "https://github.com/org/repo.git",
    );
    assert.deepEqual(mcpServerNames({ mcpServers: { "devops-imex": { env: { TOKEN: "TOKEN-SECRETO" } }, outro: {} } }), [
      "devops-imex",
      "outro",
    ]);
  });

  it("preserva identidade ao mover, renomear, remover e restaurar sem fundir clones", () => {
    const now = "2026-12-15T12:00:00.000Z";
    const later = "2026-12-15T13:00:00.000Z";
    let sequence = 0;
    const createId = (): string => `res_${++sequence}`;
    const first = reconcile([], [observation("a", "1", "projeto-node"), observation("b", "2", "projeto-node")], now, createId);
    assert.equal(first.inserts.length, 2);
    const stored = materialize(first.inserts, "root");
    const renamed = reconcile(stored, [observation("a-novo", "1", "projeto-node"), observation("b", "2", "projeto-node")], later, createId);
    assert.equal(renamed.inserts.length, 0);
    assert.equal(renamed.updates.find((item) => item.observation.inodeKey === "1")?.renamed, true);
    const moved = reconcile(stored, [observation("outro/a", "1", "projeto-node"), observation("b", "2", "projeto-node")], later, createId);
    assert.equal(moved.updates.find((item) => item.observation.inodeKey === "1")?.moved, true);
    const removed = reconcile(stored, [observation("b", "2", "projeto-node")], later, createId);
    assert.deepEqual(removed.unavailableIds, [stored.find((item) => item.inodeKey === "1")?.id]);
    const unavailable = stored.map((item) => (item.inodeKey === "1" ? { ...item, status: "indisponivel" as const } : item));
    const restored = reconcile(unavailable, [observation("a", "1", "projeto-node"), observation("b", "2", "projeto-node")], later, createId);
    assert.equal(restored.updates.find((item) => item.observation.inodeKey === "1")?.restored, true);
    assert.equal(restored.inserts.length, 0);
    const clones = reconcile(
      [],
      [
        observation("clone-1", "3", "repositorio-git", "https://github.com/org/repo.git"),
        observation("clone-2", "4", "repositorio-git", "https://github.com/org/repo.git"),
      ],
      now,
      createId,
    );
    assert.equal(clones.inserts.length, 2);
    assert.notEqual(clones.inserts[0]?.id, clones.inserts[1]?.id);
  });

  it("marca cache ausente ou velho como desatualizado", () => {
    assert.equal(isCacheStale(null, Date.parse("2026-12-15T00:00:00.000Z")), true);
    assert.equal(isCacheStale("2026-12-14T00:00:00.000Z", Date.parse("2026-12-15T12:00:00.000Z")), true);
    assert.equal(isCacheStale("2026-12-15T11:00:00.000Z", Date.parse("2026-12-15T12:00:00.000Z")), false);
    assert.equal(isIgnoredWatchRelative("IMEX/web/node_modules/pacote"), true);
    assert.equal(isIgnoredWatchRelative("IMEX/web/src/app.ts"), false);
  });
});

describe("descoberta no sistema de arquivos", () => {
  it("varre, não duplica e acompanha mudança, espaço, segredo, domínio e cache", () => {
    const workspace = cliWorkspace();
    const fixture = tempDir("moah-discovery-");
    try {
      writeFixture(fixture.dir);
      const first = scan(fixture.dir, workspace.env);
      assert.equal(first.status, 0, first.stderr);
      const body = JSON.parse(first.stdout) as { inseridos: number; diretoriosAnalisados: number };
      assert.ok(body.inseridos > 0);
      assert.ok(body.diretoriosAnalisados > 0);
      const listed = list(fixture.dir, workspace.env);
      const resources = resourcesOf(listed.stdout);
      const ids = resources.map((item) => item.id);
      assert.equal(new Set(ids).size, ids.length);
      const second = scan(fixture.dir, workspace.env);
      const again = JSON.parse(second.stdout) as { inseridos: number };
      assert.equal(again.inseridos, 0);
      const listedAgain = resourcesOf(list(fixture.dir, workspace.env).stdout);
      assert.deepEqual(listedAgain.map((item) => item.id).sort(), ids.sort());
      assert.equal(resources.some((item) => item.caminhoRelativo === "Projetos/meu ledger" && item.nome === "ledger"), true);
      assert.equal(resources.some((item) => item.dominio === "imex" && item.caminhoRelativo.startsWith("Aluai/")), false);
      assert.equal(resources.some((item) => item.dominio === "aluai" && item.nome === "aluai-api"), true);
      assert.equal(resources.some((item) => item.dominio === "pessoal" && item.caminhoRelativo.startsWith("Projetos/")), true);
      assert.equal(resources.some((item) => item.dominio === "agentes"), true);
      assert.equal(resources.some((item) => String(item.nome).includes("segredo-interno")), false);
      assert.equal(resources.some((item) => item.nome === "nao-indexar"), false);
      const catalog = fs.readFileSync(path.join(workspace.dataDir, "moah.sqlite"));
      const wal = path.join(workspace.dataDir, "moah.sqlite-wal");
      const blob = Buffer.concat([catalog, fs.existsSync(wal) ? fs.readFileSync(wal) : Buffer.alloc(0)]).toString("utf8");
      assert.equal(blob.includes("TOKEN-SECRETO"), false);
      assert.equal(blob.includes("TOKEN-GIT"), false);
      assert.equal(blob.includes("SENHA-UNICA-XYZ"), false);
      assert.equal(blob.includes("segredo-pkg"), false);
      fs.mkdirSync(path.join(fixture.dir, "Projetos", "novo-app"), { recursive: true });
      fs.writeFileSync(path.join(fixture.dir, "Projetos", "novo-app", "package.json"), JSON.stringify({ name: "novo-app" }));
      const refreshed = runCli(["--json", "discovery", "refresh", "--raiz", fixture.dir], workspace.env);
      assert.equal(refreshed.status, 0, refreshed.stderr);
      assert.equal((JSON.parse(refreshed.stdout) as { inseridos: number }).inseridos >= 1, true);
      const status = runCli(["--json", "discovery", "status", "--raiz", fixture.dir], workspace.env);
      assert.equal(status.status, 0, status.stderr);
      assert.equal((JSON.parse(status.stdout) as { cacheDesatualizado: boolean }).cacheDesatualizado, false);
    } finally {
      fixture.cleanup();
      workspace.cleanup();
    }
  });

  it("reconcilia renomeação, movimento, remoção e restauração no disco", () => {
    const workspace = cliWorkspace();
    const fixture = tempDir("moah-move-");
    const hold = tempDir("moah-hold-");
    try {
      const project = path.join(fixture.dir, "Projetos", "alpha");
      fs.mkdirSync(project, { recursive: true });
      fs.writeFileSync(path.join(project, "package.json"), JSON.stringify({ name: "alpha" }));
      assert.equal(scan(fixture.dir, workspace.env).status, 0);
      const original = resourcesOf(list(fixture.dir, workspace.env).stdout).find((item) => item.nome === "alpha");
      assert.ok(original);
      const renamed = path.join(fixture.dir, "Projetos", "alpha novo");
      fs.renameSync(project, renamed);
      assert.equal(scan(fixture.dir, workspace.env).status, 0);
      const afterRename = resourcesOf(list(fixture.dir, workspace.env, "todos").stdout).find((item) => item.id === original.id);
      assert.equal(afterRename?.caminhoRelativo, "Projetos/alpha novo");
      assert.equal(afterRename?.status, "disponivel");
      const moved = path.join(fixture.dir, "IMEX", "alpha novo");
      fs.mkdirSync(path.join(fixture.dir, "IMEX"), { recursive: true });
      fs.renameSync(renamed, moved);
      assert.equal(scan(fixture.dir, workspace.env).status, 0);
      const afterMove = resourcesOf(list(fixture.dir, workspace.env, "todos").stdout).find((item) => item.id === original.id);
      assert.equal(afterMove?.caminhoRelativo, "IMEX/alpha novo");
      fs.renameSync(moved, path.join(hold.dir, "alpha novo"));
      assert.equal(scan(fixture.dir, workspace.env).status, 0);
      const removed = resourcesOf(list(fixture.dir, workspace.env, "todos").stdout).find((item) => item.id === original.id);
      assert.equal(removed?.status, "indisponivel");
      fs.renameSync(path.join(hold.dir, "alpha novo"), moved);
      assert.equal(scan(fixture.dir, workspace.env).status, 0);
      const restored = resourcesOf(list(fixture.dir, workspace.env, "todos").stdout).find((item) => item.id === original.id);
      assert.equal(restored?.status, "disponivel");
      const ids = resourcesOf(list(fixture.dir, workspace.env, "todos").stdout).filter((item) => item.nome === "alpha").map((item) => item.id);
      assert.deepEqual(ids, [original.id]);
    } finally {
      hold.cleanup();
      fixture.cleanup();
      workspace.cleanup();
    }
  });

  it("mantém clones separados e não segue link para fora", () => {
    const workspace = cliWorkspace();
    const fixture = tempDir("moah-link-");
    const outside = tempDir("moah-outside-");
    try {
      for (const name of ["clone a", "clone b"]) {
        const dir = path.join(fixture.dir, "IMEX", name);
        fs.mkdirSync(path.join(dir, ".git"), { recursive: true });
        fs.writeFileSync(path.join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");
        fs.writeFileSync(path.join(dir, ".git", "config"), '[remote "origin"]\n\turl = https://github.com/org/repo.git\n');
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "mesmo-repo" }));
      }
      fs.writeFileSync(path.join(outside.dir, "package.json"), JSON.stringify({ name: "fora-da-raiz" }));
      fs.symlinkSync(outside.dir, path.join(fixture.dir, "atalho fora"));
      fs.symlinkSync(path.join(fixture.dir, "IMEX", "clone a"), path.join(fixture.dir, "IMEX", "atalho interno"));
      const result = scan(fixture.dir, workspace.env);
      assert.equal(result.status, 0, result.stderr);
      const summary = JSON.parse(result.stdout) as { linksForaDaRaiz: number };
      assert.ok(summary.linksForaDaRaiz >= 1);
      const resources = resourcesOf(list(fixture.dir, workspace.env).stdout);
      const clones = resources.filter((item) => item.nome === "mesmo-repo" && item.tipo === "projeto-node");
      assert.equal(clones.length, 2);
      assert.notEqual(clones[0]?.id, clones[1]?.id);
      assert.equal(resources.some((item) => item.nome === "fora-da-raiz"), false);
    } finally {
      outside.cleanup();
      fixture.cleanup();
      workspace.cleanup();
    }
  });

  it("registra permissão insuficiente e preserva o banco já existente", () => {
    const workspace = cliWorkspace();
    const fixture = tempDir("moah-perm-");
    const blocked = path.join(fixture.dir, "bloqueado");
    try {
      registerRecord(
        { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-15T12:00:00.000Z") },
        validateRecord({
          type: "atividade",
          domain: "pessoal",
          project: "ledger",
          text: "registro que precisa sobreviver à descoberta",
          origin: null,
          agent: null,
          occurredAt: "2026-12-15T12:00:00.000Z",
          nextStep: null,
          decisions: [],
          actions: [],
          refs: [],
        }),
      );
      fs.mkdirSync(blocked);
      fs.writeFileSync(path.join(fixture.dir, "package.json"), JSON.stringify({ name: "visivel" }));
      if (typeof process.getuid === "function" && process.getuid() !== 0) {
        fs.chmodSync(blocked, 0);
      }
      const result = scan(fixture.dir, workspace.env);
      assert.equal(result.status, 0, result.stderr);
      if (typeof process.getuid === "function" && process.getuid() !== 0) {
        assert.ok((JSON.parse(result.stdout) as { errosDePermissao: number }).errosDePermissao >= 1);
      }
      const db = openDatabase(path.join(workspace.dataDir, "moah.sqlite"));
      try {
        const version = db.prepare("SELECT MAX(version) AS version FROM schema_migrations").get() as { version: number };
        const records = db.prepare("SELECT COUNT(*) AS total FROM records").get() as { total: number };
        assert.equal(version.version, 6);
        assert.equal(records.total, 1);
      } finally {
        db.close();
      }
    } finally {
      fs.chmodSync(blocked, 0o755);
      fixture.cleanup();
      workspace.cleanup();
    }
  });

  it("não cria banco quando o SSD exigido está desconectado e não substitui destino", async () => {
    const source = tempDir("moah-source-");
    const destination = tempDir("moah-dest-");
    try {
      fs.mkdirSync(path.join(source.dir, "contas"), { recursive: true });
      fs.writeFileSync(path.join(source.dir, "contas", "segredo.json"), "{\"token\":\"NAO-COPIAR\"}\n");
      const database = openDatabase(path.join(source.dir, "moah.sqlite"));
      database.close();
      await assert.rejects(
        () => prepareSqliteSnapshot({
          sourceFile: path.join(source.dir, "moah.sqlite"),
          destinationDir: destination.dir,
          mounts: [],
          enforceSsd: true,
          now: "2026-12-15T12:00:00.000Z",
        }),
        /SSD não está montado/,
      );
      assert.equal(fs.existsSync(path.join(destination.dir, "moah.sqlite")), false);
      const copied = await prepareSqliteSnapshot({
        sourceFile: path.join(source.dir, "moah.sqlite"),
        destinationDir: destination.dir,
        mounts: [],
        enforceSsd: false,
        now: "2026-12-15T12:00:00.000Z",
      });
      assert.equal(copied.origemPreservada, true);
      assert.equal(copied.credenciaisCopiadas, false);
      assert.equal(copied.integridadeOrigem, "ok");
      assert.equal(copied.integridadeDestino, "ok");
      assert.equal(copied.versaoOrigemAntes, copied.versaoOrigemDepois);
      assert.equal(fs.existsSync(path.join(destination.dir, "contas")), false);
      assert.equal(fs.existsSync(path.join(source.dir, "moah.sqlite")), true);
      const before = fs.readFileSync(path.join(destination.dir, "moah.sqlite"));
      await assert.rejects(
        () => prepareSqliteSnapshot({
          sourceFile: path.join(source.dir, "moah.sqlite"),
          destinationDir: destination.dir,
          mounts: [],
          enforceSsd: false,
          now: "2026-12-15T13:00:00.000Z",
        }),
        /não substitui/,
      );
      assert.equal(fs.readFileSync(path.join(destination.dir, "moah.sqlite")).equals(before), true);
    } finally {
      destination.cleanup();
      source.cleanup();
    }
  });

  it("diferencia workspaces equivalentes e pede seleção sem gravar configuração", () => {
    const workspace = cliWorkspace();
    const fixture = tempDir("moah-agents-");
    const cursor = path.join(fixture.dir, "cursor-fixture");
    try {
      fs.writeFileSync(cursor, "#!/bin/sh\ncase \"$2\" in\n--version) echo fixture ;;\nstatus) echo ok ;;\n*) echo \"devops-imex: ready\" ;;\nesac\n", { mode: 0o755 });
      for (const name of ["um", "dois"]) {
        const root = path.join(fixture.dir, "IMEX", name);
        fs.mkdirSync(path.join(root, ".cursor", "skills", "review-us-imex"), { recursive: true });
        fs.writeFileSync(path.join(root, ".cursor", "skills", "review-us-imex", "SKILL.md"), "# skill\n");
        fs.writeFileSync(path.join(root, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { "devops-imex": { command: "noop" } } }));
        fs.writeFileSync(path.join(root, "AGENTS.md"), "# agente\n");
        fs.writeFileSync(path.join(root, "app.code-workspace"), "{}\n");
      }
      const config = fs.readFileSync(path.join(workspace.configDir, "config.json"), "utf8");
      const env = { ...workspace.env, MOAH_REVIEW_COMANDO: cursor, MOAH_REVIEW_WORKSPACE: path.join(fixture.dir, "ausente") };
      assert.equal(runCli(["discovery", "scan", "--raiz", fixture.dir], env).status, 0);
      const diagnosis = runCli(["--json", "agentes", "diagnostico", "--raiz", fixture.dir], env);
      assert.equal(diagnosis.status, 0, diagnosis.stderr);
      const body = JSON.parse(diagnosis.stdout) as {
        cursor: {
          selecaoNecessaria: boolean;
          workspaceConfiguradoExiste: boolean;
          cursorInstalado: boolean;
          skillEncontrada: boolean;
          skillDisponivelNaCli: boolean;
          mcpConfigurado: string[];
          mcpOperacional: string[];
          workspaceDescoberto: Array<{ id: string }>;
        };
      };
      assert.equal(body.cursor.selecaoNecessaria, true);
      assert.equal(body.cursor.workspaceConfiguradoExiste, false);
      assert.equal(body.cursor.cursorInstalado, true);
      assert.equal(body.cursor.skillEncontrada, true);
      assert.equal(typeof body.cursor.skillDisponivelNaCli, "boolean");
      assert.deepEqual(body.cursor.mcpConfigurado, ["devops-imex"]);
      assert.deepEqual(body.cursor.mcpOperacional, []);
      assert.equal(fs.readFileSync(path.join(workspace.configDir, "config.json"), "utf8"), config);
      const chosen = body.cursor.workspaceDescoberto[0]?.id;
      assert.ok(chosen);
      const selected = runCli(["--json", "agentes", "selecionar", "--raiz", fixture.dir, "--id", chosen], env);
      assert.equal(selected.status, 0, selected.stderr);
      assert.equal((JSON.parse(selected.stdout) as { workspaceAplicado: string | null }).workspaceAplicado, null);
      const projects = runCli(["--json", "projetos", "buscar", "--raiz", fixture.dir, "--nome", "inexistente"], env);
      assert.equal(projects.status, 0, projects.stderr);
      assert.equal((JSON.parse(projects.stdout) as { total: number }).total, 0);
    } finally {
      fixture.cleanup();
      workspace.cleanup();
    }
  });

  it("observa alteração fora de diretório ignorado", async () => {
    const fixture = tempDir("moah-watch-");
    const seen: string[] = [];
    const watcher = startDiscoveryWatch(fixture.dir, (relative) => seen.push(relative));
    try {
      fs.writeFileSync(path.join(fixture.dir, "novo arquivo.txt"), "a");
      fs.mkdirSync(path.join(fixture.dir, "node_modules"));
      fs.writeFileSync(path.join(fixture.dir, "node_modules", "x.js"), "b");
      await new Promise((resolve) => setTimeout(resolve, 800));
    } finally {
      watcher.stop();
      fixture.cleanup();
    }
    assert.equal(seen.some((item) => item.includes("novo arquivo.txt")), true);
    assert.equal(seen.some((item) => item.includes("node_modules")), false);
  });
});

function scan(root: string, env: NodeJS.ProcessEnv) {
  return runCli(["--json", "discovery", "scan", "--raiz", root], env);
}

function list(root: string, env: NodeJS.ProcessEnv, availability = "sim") {
  return runCli(["--json", "discovery", "list", "--raiz", root, "--disponivel", availability], env);
}

function resourcesOf(stdout: string): Array<{ id: string; nome: string; tipo: string; dominio: string; caminhoRelativo: string; status: string }> {
  return (JSON.parse(stdout) as { recursos: Array<{ id: string; nome: string; tipo: string; dominio: string; caminhoRelativo: string; status: string }> }).recursos;
}

function writeFixture(root: string): void {
  const ledger = path.join(root, "Projetos", "meu ledger");
  fs.mkdirSync(ledger, { recursive: true });
  fs.writeFileSync(path.join(ledger, "package.json"), JSON.stringify({ name: "ledger", description: "password=segredo-pkg", dependencies: { typescript: "1.0.0" } }));
  fs.writeFileSync(path.join(ledger, ".env"), "SENHA-UNICA-XYZ=1\n");
  fs.writeFileSync(path.join(ledger, "tsconfig.json"), "{}\n");
  const aluai = path.join(root, "Aluai", "api");
  fs.mkdirSync(aluai, { recursive: true });
  fs.writeFileSync(path.join(aluai, "pyproject.toml"), "name = \"aluai-api\"\n");
  const agent = path.join(root, "Agents", "assistente");
  fs.mkdirSync(path.join(agent, ".cursor", "skills", "review-us-imex"), { recursive: true });
  fs.writeFileSync(path.join(agent, "AGENTS.md"), "# agente\n");
  fs.writeFileSync(path.join(agent, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { "devops-imex": { env: { TOKEN: "TOKEN-SECRETO" } } } }));
  fs.writeFileSync(path.join(agent, ".cursor", "skills", "review-us-imex", "SKILL.md"), "# skill\n");
  fs.mkdirSync(path.join(agent, ".git"), { recursive: true });
  fs.writeFileSync(path.join(agent, ".git", "HEAD"), "ref: refs/heads/main\n");
  fs.writeFileSync(path.join(agent, ".git", "config"), "[remote \"origin\"]\n\turl = https://user:TOKEN-GIT@github.com/org/agente.git\n");
  fs.mkdirSync(path.join(root, "Agents", "moah-data", "interno"), { recursive: true });
  fs.writeFileSync(path.join(root, "Agents", "moah-data", "interno", "package.json"), JSON.stringify({ name: "segredo-interno" }));
  fs.mkdirSync(path.join(root, "IMEX", "web", "node_modules", "pacote"), { recursive: true });
  fs.writeFileSync(path.join(root, "IMEX", "web", "node_modules", "pacote", "package.json"), JSON.stringify({ name: "nao-indexar" }));
  fs.writeFileSync(path.join(root, "IMEX", "web", "package.json"), JSON.stringify({ name: "web", dependencies: { react: "1.0.0" } }));
  fs.mkdirSync(path.join(root, "Airton System"), { recursive: true });
}

function observation(relativePath: string, inodeKey: string, type: Observation["type"], origin: string | null = null): Observation {
  return {
    name: relativePath.split("/").at(-1) ?? relativePath,
    type,
    domain: classifyDomain(relativePath),
    relativePath,
    capabilities: ["git"],
    metadata: {
      gitOrigin: origin,
      gitHead: null,
      packageName: null,
      indicators: [],
      mcpServers: [],
      devopsImex: false,
      reviewSkill: false,
      envPresent: false,
      permissionDenied: false,
      symlink: false,
      symlinkOutside: false,
      symlinkTarget: null,
      modelFormats: [],
      modelCount: 0,
      signals: [],
      ambiguousCandidates: [],
    },
    inodeKey,
    fingerprint: `${type}:${origin ?? ""}:${inodeKey}`,
  };
}

function materialize(inserts: Array<{ id: string; observation: Observation; discoveredAt: string }>, rootId: string): CatalogResource[] {
  return inserts.map((item) => ({
    id: item.id,
    rootId,
    name: item.observation.name,
    type: item.observation.type,
    domain: item.observation.domain,
    detectedDomain: item.observation.domain,
    relativePath: item.observation.relativePath,
    fingerprint: item.observation.fingerprint,
    capabilities: item.observation.capabilities,
    metadata: item.observation.metadata,
    status: "disponivel",
    discoveredAt: item.discoveredAt,
    updatedAt: item.discoveredAt,
    verifiedAt: item.discoveredAt,
    inodeKey: item.observation.inodeKey,
    authorized: false,
  }));
}
