import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WORKER_SETTINGS, type Config } from "../../config.js";

/**
 * Shared plumbing for the three evidence scripts (`verifier-run`,
 * `repeat-agreement`, `gate-demonstration`).
 *
 * The scripts exist to produce a *recorded run*, not to add behaviour: they
 * drive the same client, loop, packet builder and gate the worker uses, then
 * write down what happened. Nothing here may summarise, round or infer a
 * measurement — if a value was not observed it is recorded as `null` with the
 * error beside it (docs/model-runtime.md, rule 1).
 */

/** Ollama's fixed local endpoint — the same default as `model/ollama.ts:22`. */
export const OLLAMA_BASE_URL = "http://127.0.0.1:11434";

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

export function requireArg(name: string): string {
  const value = arg(name);
  if (!value || value.startsWith("--")) {
    console.error(`missing --${name}`);
    process.exit(2);
  }
  return value;
}

/** `context_packets` checks `^[0-9a-f]{40}$`; fail here with a better message. */
export function requireSha(name: string): string {
  const value = requireArg(name);
  if (!/^[0-9a-f]{40}$/.test(value)) {
    console.error(`--${name} must be a full 40-character lowercase commit sha, got ${JSON.stringify(value)}`);
    process.exit(2);
  }
  return value;
}

/**
 * Create the evidence directory. Refuses to write into a directory that
 * already holds files: evidence is append-only in this repository, so a second
 * run gets a second dated directory rather than overwriting the first.
 */
export function makeOutDir(raw: string): string {
  const dir = resolve(raw);
  mkdirSync(dir, { recursive: true });
  if (readdirSync(dir).length > 0) {
    console.error(`refusing to write into non-empty ${dir} — pick a new directory for this run`);
    process.exit(2);
  }
  return dir;
}

function repoRoot(): string {
  return fileURLToPath(new URL("../../../../../", import.meta.url));
}

export function writeJson(dir: string, name: string, value: unknown): void {
  writeFileSync(resolve(dir, name), `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

/**
 * The repository state the run happened in. A dirty tree is recorded rather
 * than refused — it is a fact about the run, and refusing would push someone
 * to commit a half-finished change to get evidence out.
 */
export function gitState(): Record<string, unknown> {
  const root = repoRoot();
  const run = (args: string[]): string | null => {
    try {
      return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
    } catch {
      return null;
    }
  };
  const dirty = run(["status", "--porcelain"]);
  return {
    root,
    sha: run(["rev-parse", "HEAD"]),
    branch: run(["rev-parse", "--abbrev-ref", "HEAD"]),
    dirty: dirty === null ? null : dirty.length > 0,
    dirtyPaths: dirty === null ? null : dirty.split("\n").filter(Boolean),
  };
}

/**
 * What the serving stack actually had loaded. `/api/tags` carries the blob
 * digest, which — unlike a tag name — identifies the weights that answered.
 */
export async function probeOllama(model: string): Promise<Record<string, unknown>> {
  const timeout = AbortSignal.timeout(10_000);
  try {
    const versionRes = await fetch(`${OLLAMA_BASE_URL}/api/version`, { signal: timeout });
    const version = versionRes.ok
      ? ((await versionRes.json()) as { version?: string }).version ?? null
      : null;

    const tagsRes = await fetch(`${OLLAMA_BASE_URL}/api/tags`, { signal: timeout });
    if (!tagsRes.ok) {
      return { reachable: true, version, modelLoaded: false, error: `tags: HTTP ${tagsRes.status}` };
    }
    const tags = (await tagsRes.json()) as {
      models?: { name?: string; digest?: string; size?: number; modified_at?: string }[];
    };
    const entry = (tags.models ?? []).find(
      (m) => m.name === model || m.name === `${model}:latest` || m.name === model.replace(/:latest$/, ""),
    );
    return {
      reachable: true,
      version,
      modelRequested: model,
      modelLoaded: entry !== undefined,
      loaded: entry ?? null,
      tags: (tags.models ?? []).map((m) => ({ name: m.name, digest: m.digest })),
    };
  } catch (error) {
    return {
      reachable: false,
      modelRequested: model,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Everything a reader needs to know what produced the numbers: the commit, the
 * tree state, the pinned settings (from `config.ts`, which is the recorded
 * decision) and the serving stack. Written before any model call, so a run
 * that dies halfway still says what it was attempting.
 */
export async function environment(
  config: Config,
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  return {
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    git: gitState(),
    workerSettings: {
      ...WORKER_SETTINGS,
      slotBudgets: { ...WORKER_SETTINGS.slotBudgets },
    },
    // The value `createModelClient` will use, not a guess about it.
    providerInUse: config.modelProvider,
    modelInUse: config.model,
    ollama: await probeOllama(config.model),
    ...extra,
  };
}

/** Log one JSON object per event, to stdout and to `run-output.txt` in the out dir. */
export function teeLogger(dir: string): (message: string, fields?: Record<string, unknown>) => void {
  const lines: string[] = [];
  return (message, fields = {}) => {
    const line = JSON.stringify({ at: new Date().toISOString(), message, ...fields });
    lines.push(line);
    console.log(line);
    // Rewritten each call: a crash mid-run still leaves the log on disk.
    writeFileSync(resolve(dir, "run-output.txt"), `${lines.join("\n")}\n`, "utf8");
  };
}
