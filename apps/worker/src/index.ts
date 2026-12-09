#!/usr/bin/env node
/**
 * UNIFY verification worker entry point.
 *
 * Polls the criterion queue forever: claim → packet → bounded verifier loop →
 * gate → verdict. Runs on the service-role key, so it can see every workspace
 * it serves; every table it writes is still append-only by trigger.
 *
 * Configuration lives in `src/config.ts`: the operational values are
 * hardcoded there (a recorded decision), and the environment holds only the
 * Supabase URL and service-role key. There is no built-in fallback from the
 * real model to the stub: if the configured provider is unavailable, jobs
 * finish `failed` with `MODEL_UNAVAILABLE`, which is the honest outcome.
 */
import { loadConfig, MONITOR_SETTINGS } from "./config.js";
import { createServiceClient } from "./db.js";
import { createModelClient } from "./model/index.js";
import { GraphEvidenceProvider } from "./packet/providers/graph.js";
import { observeModel } from "./monitor/observe-model.js";
import { startMonitorServer } from "./monitor/server.js";
import { WorkerMonitor } from "./monitor/state.js";
import { pollForever } from "./runner.js";

const config = loadConfig();
const client = createServiceClient(config);
const monitor = new WorkerMonitor();
// The monitor wrapper only records calls; the model behaves exactly as before.
const model = observeModel(createModelClient(config), monitor);
const provider = new GraphEvidenceProvider(client);

const logger = (message: string, fields: Record<string, unknown> = {}) => {
  console.log(JSON.stringify({ at: new Date().toISOString(), message, ...fields }));
};

const { serviceRoleKey: _key, gitToken: _git, encryptionKey: _enc, supabaseUrl, ...settings } = config;
monitor.setWorker({
  model: model.describe(),
  provider: model.provider,
  evidenceProvider: provider.name,
  settings: { ...settings, supabaseHost: new URL(supabaseUrl).host },
});
if (MONITOR_SETTINGS.enabled) {
  startMonitorServer({ client, monitor, port: MONITOR_SETTINGS.port, host: MONITOR_SETTINGS.host, logger });
}
await pollForever({ client, config, model, provider, logger, monitor });
