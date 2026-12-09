// UNIFY worker, internal read-only UI. Plain JS, no build step.
// Polls /api/state (this process) and /api/queue + /api/jobs (database).
"use strict";

const STAGES = ["claimed", "criterion_loaded", "evidence_enrichment", "evidence_loaded", "packet_built", "verifier_loop", "gate", "persisted", "finished"];
const STAGE_LABEL = {
  claimed: "claimed", criterion_loaded: "criterion", evidence_enrichment: "analyse repo", evidence_loaded: "evidence",
  packet_built: "packet", verifier_loop: "verifier passes", gate: "gate", persisted: "persisted", finished: "finished",
};

const $ = (id) => document.getElementById(id);
const openKeys = new Set();          // which <details> the reader opened, kept across refreshes
let selected = null;                 // { kind: "trace", id } | { kind: "db", id }
let lastState = null;
let timer = null;

// ---------- small helpers ----------
function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function short(sha, n = 8) { return sha ? esc(String(sha).slice(0, n)) : "—"; }
function time(iso) { return iso ? esc(new Date(iso).toLocaleTimeString()) : "—"; }
function dateTime(iso) { return iso ? esc(new Date(iso).toLocaleString()) : "—"; }
function ago(iso, now = Date.now()) {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}
function ms(v) { return v == null ? "—" : v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(1)} s`; }
function chip(text, cls) { return text == null ? "—" : `<span class="chip ${esc(cls ?? text)}">${esc(text)}</span>`; }
function json(v) { return `<pre>${esc(typeof v === "string" ? v : JSON.stringify(v, null, 2))}</pre>`; }
function details(key, summary, body) {
  return `<details data-k="${esc(key)}"${openKeys.has(key) ? " open" : ""}><summary>${summary}</summary>${body}</details>`;
}
function kv(pairs) {
  return `<dl class="kv">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
}
function table(rows, cols, rowAttrs) {
  if (!rows || rows.length === 0) return `<div class="empty">none</div>`;
  const head = cols.map((c) => `<th>${esc(c.label)}</th>`).join("");
  const body = rows.map((r, i) => `<tr ${rowAttrs ? rowAttrs(r, i) : ""}>${cols.map((c) => `<td class="${c.mono ? "mono" : ""}">${c.render(r)}</td>`).join("")}</tr>`).join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}
async function getJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `${res.status} ${res.statusText}`);
  return body;
}
document.addEventListener("toggle", (e) => {
  const k = e.target?.dataset?.k;
  if (!k) return;
  if (e.target.open) openKeys.add(k); else openKeys.delete(k);
}, true);

// ---------- worker ----------
function renderWorker(s) {
  const w = s.worker;
  const busy = !!s.current;
  $("status").className = `chip ${busy ? "busy" : "idle"}`;
  $("status").textContent = busy ? `busy: ${STAGE_LABEL[s.current.currentStage] ?? s.current.currentStage}` : "idle";
  if (!w) { $("worker").innerHTML = `<div class="empty">worker has not reported yet</div>`; return; }
  const m = w.model || {};
  $("worker").innerHTML = `<div class="grid2">${kv([
    ["pid", esc(w.pid)],
    ["up since", `${dateTime(w.startedAt)} (${ago(w.startedAt)})`],
    ["model provider", esc(w.provider)],
    ["model", `<span class="mono">${esc(m.modelId)}</span> ${esc(m.modelVersion ?? "")} ${esc(m.quantisation ?? "")}`],
    ["model settings", `<span class="mono">${esc(JSON.stringify(m.settings ?? {}))}</span>`],
    ["evidence provider", esc(w.evidenceProvider)],
  ])}${kv([
    ["last claim", `${time(s.loop.lastClaimAt)} (${ago(s.loop.lastClaimAt)} ago), ${s.loop.lastClaimEmpty === null ? "—" : s.loop.lastClaimEmpty ? "queue empty" : "got a job"}`],
    ["jobs claimed", esc(s.loop.claims)],
    ["empty polls", esc(s.loop.emptyClaims)],
    ["last loop error", s.loop.lastError ? `<span class="err">${esc(s.loop.lastError)}</span>` : "none"],
  ])}</div>${details("worker-settings", "Fixed settings (config.ts)", json(w.settings))}`;
}

// ---------- a trace held in this process's memory ----------
function stageData(trace, name) {
  const hit = [...trace.stages].reverse().find((s) => s.stage === name);
  return hit ? hit.data : undefined;
}

function renderStages(trace) {
  const reached = new Map(trace.stages.map((s) => [s.stage, s]));
  const nowIdx = STAGES.indexOf(trace.currentStage);
  return `<ol class="stages">${STAGES.map((name, i) => {
    const hit = reached.get(name);
    let cls = "";
    if (hit && trace.state === "running" && name === trace.currentStage) cls = "now";
    else if (hit) cls = "done";
    else if (i < nowIdx) cls = "skipped";
    const t = hit ? ` <span class="muted">${ms(hit.sinceStartMs)}</span>` : "";
    return `<li class="${cls}">${esc(STAGE_LABEL[name])}${t}</li>`;
  }).join("")}</ol>`;
}

function renderSources(key, sources) {
  if (!sources) return `<div class="empty">not loaded yet</div>`;
  const slots = Object.entries(sources);
  if (slots.length === 0) return `<div class="empty">no evidence items</div>`;
  return slots.map(([slot, items]) => details(`${key}-slot-${slot}`, `${esc(slot)} <span class="muted">${items.length} item(s)</span>`,
    table(items, [
      { label: "id", mono: true, render: (it) => esc(it.id ?? it.handle ?? "") },
      { label: "kind", render: (it) => esc(it.kind ?? it.type ?? "") },
      { label: "source", mono: true, render: (it) => esc(it.sourceRef ?? it.path ?? it.ref ?? "") },
      { label: "content", render: (it) => details(`${key}-item-${slot}-${it.id}`, "show", json(it.content ?? it)) },
    ]))).join("");
}

function renderModelCalls(key, calls) {
  if (!calls || calls.length === 0) return `<div class="empty">no model calls yet</div>`;
  return calls.map((c) => {
    const status = c.error ? `<span class="err">error</span>` : c.durationMs == null ? chip("running", "running") : "ok";
    return details(`${key}-call-${c.index}`,
      `Call ${c.index + 1} <span class="muted">started ${time(c.startedAt)}, ${ms(c.durationMs)} of ${ms(c.timeoutMs)}</span> ${status}`,
      `${c.error ? `<div class="err">${esc(c.error)}</div>` : ""}<h3>Prompt sent</h3>${json(c.prompt)}<h3>Raw output</h3>${c.rawOutput == null ? `<div class="empty">${c.error ? "no output" : "waiting for the model"}</div>` : json(c.rawOutput)}`);
  }).join("");
}

function renderGate(key, g) {
  if (!g) return `<div class="empty">gate has not run yet</div>`;
  const r = g.result || {};
  const checks = Array.isArray(r.checks) ? r.checks : [];
  return `${kv([
    ["outcome", chip(r.outcome)],
    ["stored status", chip(r.verdict?.status)],
    ["reasons", esc((r.reasons || []).join("; ") || "none")],
  ])}
  <h3>Checks, in order</h3>
  ${table(checks, [
    { label: "check", mono: true, render: (c) => esc(c.name) },
    { label: "result", render: (c) => chip(c.passed === false || c.ok === false ? "fail" : c.passed === true || c.ok === true ? "pass" : (c.result ?? "—"), c.passed === false || c.ok === false ? "failed" : "succeeded") },
    { label: "detail", render: (c) => esc(c.detail ?? c.reason ?? c.message ?? "") },
  ])}
  ${details(`${key}-gate-inputs`, "Gate inputs (applicability, eligibility, freshness, thresholds, link policy)", json({ inputs: g.inputs, policy: g.policy }))}
  ${details(`${key}-verdict`, "Verdict as stored", json(r.verdict))}`;
}

function renderLoop(key, loop) {
  if (!loop) return `<div class="empty">verifier loop has not finished yet</div>`;
  return `${kv([
    ["passes", esc(loop.passCount)],
    ["stop reason", `<span class="mono">${esc(loop.stopReason)}</span>`],
    ["parsed output", loop.output ? "valid" : `<span class="err">none (gate will reject)</span>`],
  ])}
  ${table(loop.passes || [], [
    { label: "pass", render: (p) => esc(p.passNo) },
    { label: "parsed", render: (p) => (p.parsedOk ? "yes" : `<span class="err">no</span>`) },
    { label: "stop reason", mono: true, render: (p) => esc(p.stopReason ?? "") },
    { label: "duration", render: (p) => ms(p.durationMs) },
    { label: "prompt hash", mono: true, render: (p) => short(p.promptHash, 12) },
    { label: "inputs / output", render: (p) => details(`${key}-pass-${p.passNo}`, "show", `<h3>Input refs</h3>${json(p.inputRefs)}<h3>Raw output</h3>${json(p.rawOutput)}<h3>Model and run</h3>${json(p.modelAndRun)}`) },
  ])}
  ${details(`${key}-output`, "Final parsed output (what the gate received)", json(loop.output ?? loop.gateInput))}`;
}

function renderTrace(trace, key) {
  const job = trace.job || {};
  const crit = stageData(trace, "criterion_loaded");
  const enrich = stageData(trace, "evidence_enrichment");
  const evidence = stageData(trace, "evidence_loaded");
  const packet = stageData(trace, "packet_built");
  const loop = stageData(trace, "verifier_loop");
  const gate = stageData(trace, "gate");
  const persisted = stageData(trace, "persisted");
  const end = trace.finishedAt ? new Date(trace.finishedAt).getTime() : Date.now();

  return `
  ${kv([
    ["job", `<span class="mono">${esc(trace.jobId)}</span> ${chip(trace.state)}`],
    ["criterion", `${esc(crit?.criterion?.externalId ?? "")} <span class="muted">${esc(job.criterion_text ?? "")}</span>`],
    ["revision pair", `<span class="mono">${short(job.base_commit, 12)} → ${short(job.head_commit, 12)}</span>`],
    ["workspace", `<span class="mono">${esc(job.workspace_id)}</span>`],
    ["attempts", esc(job.attempts)],
    ["started", `${dateTime(trace.startedAt)}, running for ${ms(end - new Date(trace.startedAt).getTime())}`],
    ...(trace.error ? [["error", `<span class="err">${esc(trace.error)}</span>`]] : []),
  ])}
  ${renderStages(trace)}

  <h3>Inputs</h3>
  ${details(`${key}-job`, "Job row as claimed", json(job))}
  ${details(`${key}-criterion`, "Criterion (from the graph)", crit ? json(crit) : `<div class="empty">not loaded yet</div>`)}
  ${details(`${key}-enrich`, `Repository analysis ${enrich ? chip(enrich.status, enrich.status === "published" ? "succeeded" : "queued") : ""}`, enrich ? json(enrich) : `<div class="empty">not run (yet)</div>`)}
  ${details(`${key}-evidence`, `Evidence from ${esc(evidence?.provider ?? "provider")} ${evidence ? `<span class="muted">${esc(evidence.summary?.nodesRead ?? 0)} nodes, ${esc(evidence.summary?.edgesRead ?? 0)} edges, freshness ${esc(evidence.summary?.freshnessState ?? "")}</span>` : ""}`,
    evidence ? `${details(`${key}-evsum`, "Provider summary (gate inputs, supporting edges)", json(evidence.summary))}${renderSources(key, evidence.sources)}` : `<div class="empty">not loaded yet</div>`)}
  ${details(`${key}-packet`, `Context packet ${packet ? `<span class="mono muted">${short(packet.packet?.packetHash, 16)}</span>` : ""}`,
    packet ? `${kv([
      ["packet id", `<span class="mono">${esc(packet.packet?.id)}</span>`],
      ["packet hash", `<span class="mono">${esc(packet.packet?.packetHash)}</span>`],
      ["prompt hash", `<span class="mono">${esc(packet.packet?.promptHash)}</span>`],
      ["admitted items", esc((packet.itemIds || []).length)],
      ["token budget", esc(packet.packet?.tokenBudget)],
    ])}
    ${details(`${key}-manifest`, "Manifest", json(packet.packet?.manifest ?? packet.packet))}
    ${details(`${key}-contents`, "Admitted content by citation handle", json(packet.contentById))}
    ${details(`${key}-prompt`, "Rendered packet (what every pass sees)", json(packet.promptText))}` : `<div class="empty">not built yet</div>`)}

  <h3>Model calls <span class="muted">(live, as they happen)</span></h3>
  ${renderModelCalls(key, trace.modelCalls)}

  <h3>Outputs</h3>
  ${details(`${key}-loop`, `Verifier loop ${loop ? `<span class="muted">${esc(loop.passCount)} pass(es), ${esc(loop.stopReason)}</span>` : ""}`, renderLoop(key, loop))}
  ${details(`${key}-gate`, `Gate ${gate ? chip(gate.result?.outcome) : ""}`, renderGate(key, gate))}
  ${details(`${key}-persisted`, "Persisted (verdict id, finding id)", persisted ? json(persisted) : `<div class="empty">not written yet</div>`)}
  ${trace.outcome ? details(`${key}-outcome`, "Job outcome", json(trace.outcome)) : ""}`;
}

function renderCurrent(s) {
  const c = s.current;
  $("current-sub").textContent = c ? `stage: ${STAGE_LABEL[c.currentStage] ?? c.currentStage}` : "";
  $("current").innerHTML = c ? renderTrace(c, `cur-${c.jobId}`) : `<div class="empty">Idle. Waiting for the next queued job.</div>`;
}

function renderRecent(s) {
  $("recent").innerHTML = table(s.recent, [
    { label: "finished", render: (t) => time(t.finishedAt) },
    { label: "state", render: (t) => chip(t.state) },
    { label: "job", mono: true, render: (t) => short(t.jobId) },
    { label: "criterion", render: (t) => esc(stageData(t, "criterion_loaded")?.criterion?.externalId ?? t.job?.criterion_text ?? "") },
    { label: "verdict", render: (t) => chip(stageData(t, "gate")?.result?.verdict?.status) },
    { label: "gate", render: (t) => chip(stageData(t, "gate")?.result?.outcome) },
    { label: "model calls", render: (t) => esc(t.modelCalls.length) },
    { label: "took", render: (t) => ms(new Date(t.finishedAt) - new Date(t.startedAt)) },
    { label: "error", render: (t) => (t.error ? `<span class="err">${esc(t.error)}</span>` : "") },
  ], (t) => `class="click${selected?.kind === "trace" && selected.id === t.jobId ? " selected" : ""}" data-trace="${esc(t.jobId)}"`);
}

// ---------- database views ----------
function jobCols() {
  return [
    { label: "state", render: (j) => chip(j.state) },
    { label: "job", mono: true, render: (j) => short(j.id) },
    { label: "workspace", render: (j) => esc(j.workspace?.slug ?? short(j.workspace_id)) },
    { label: "criterion", render: (j) => `${esc(j.criterion?.external_id ?? "")} <span class="muted">${esc((j.criterion_text ?? "").slice(0, 90))}</span>` },
    { label: "base → head", mono: true, render: (j) => `${short(j.base_commit)} → ${short(j.head_commit)}` },
    { label: "attempts", render: (j) => esc(j.attempts) },
  ];
}

function renderQueue(q) {
  const now = new Date(q.now).getTime();
  const queued = q.jobs.filter((j) => j.state === "queued").length;
  const running = q.jobs.length - queued;
  $("queue-count").textContent = `${queued} queued, ${running} running`;
  $("queue").innerHTML = table(q.jobs, [
    ...jobCols(),
    { label: "priority", render: (j) => esc(j.priority) },
    { label: "enqueued", render: (j) => `${time(j.enqueued_at)} <span class="muted">(${ago(j.enqueued_at, now)} ago)</span>` },
    { label: "started", render: (j) => time(j.started_at) },
  ], (j) => `class="click${selected?.kind === "db" && selected.id === j.id ? " selected" : ""}" data-job="${esc(j.id)}"`);
}

function renderHistory(h) {
  $("history").innerHTML = table(h.jobs, [
    ...jobCols(),
    { label: "finished", render: (j) => dateTime(j.finished_at) },
    { label: "took", render: (j) => (j.started_at && j.finished_at ? ms(new Date(j.finished_at) - new Date(j.started_at)) : "—") },
    { label: "stop reason", mono: true, render: (j) => esc(j.last_stop_reason ?? "") },
    { label: "error", render: (j) => (j.last_error ? `<span class="err">${esc(j.last_error)}</span>` : "") },
  ], (j) => `class="click${selected?.kind === "db" && selected.id === j.id ? " selected" : ""}" data-job="${esc(j.id)}"`);
}

function renderDbDetail(d) {
  const j = d.job;
  const key = `db-${j.id}`;
  return `${kv([
    ["job", `<span class="mono">${esc(j.id)}</span> ${chip(j.state)}`],
    ["criterion", `${esc(j.criterion?.external_id ?? "")} <span class="muted">${esc(j.criterion_text ?? "")}</span>`],
    ["revision pair", `<span class="mono">${esc(j.base_commit)} → ${esc(j.head_commit)}</span>`],
    ["workspace", esc(j.workspace?.slug ?? j.workspace_id)],
    ["enqueued / started / finished", `${dateTime(j.enqueued_at)} / ${dateTime(j.started_at)} / ${dateTime(j.finished_at)}`],
    ["attempts", esc(j.attempts)],
    ["stop reason", `<span class="mono">${esc(j.last_stop_reason ?? "—")}</span>`],
    ...(j.last_error ? [["error", `<span class="err">${esc(j.last_error)}</span>`]] : []),
  ])}
  ${details(`${key}-row`, "Job row", json(j))}
  <h3>Verifier passes <span class="muted">(stored after the loop ends)</span></h3>
  ${table(d.passes, [
    { label: "pass", render: (p) => esc(p.pass_no) },
    { label: "parsed", render: (p) => (p.parsed_ok ? "yes" : `<span class="err">no</span>`) },
    { label: "stop reason", mono: true, render: (p) => esc(p.stop_reason ?? "") },
    { label: "duration", render: (p) => ms(p.duration_ms) },
    { label: "started", render: (p) => time(p.started_at) },
    { label: "inputs / output", render: (p) => details(`${key}-pass-${p.pass_no}`, "show", `<h3>Input refs</h3>${json(p.input_refs)}<h3>Raw output</h3>${json(p.raw_output)}<h3>Model and run</h3>${json(p.model_and_run)}`) },
  ])}
  <h3>Verdict</h3>
  ${d.verdicts.length === 0 ? `<div class="empty">no verdict stored</div>` : d.verdicts.map((v) => `${kv([
    ["status", chip(v.status)],
    ["gate outcome", chip(v.gate_outcome)],
    ["reason", esc(v.reason)],
    ["missing evidence", esc(v.missing_evidence ?? "—")],
    ["freshness", esc(v.freshness_state)],
    ["review required", esc(v.review_required)],
    ["reason code", `<span class="mono">${esc(v.reason_code ?? "—")}</span>`],
    ["passes / stop", `${esc(v.pass_count)} / <span class="mono">${esc(v.stop_reason)}</span>`],
  ])}${details(`${key}-ev-${v.id}`, `Cited evidence <span class="muted">${(v.evidence || []).length} span(s)</span>`, json(v.evidence))}${details(`${key}-v-${v.id}`, "Verdict row", json(v))}`).join("")}
  <h3>Context packet</h3>
  ${d.packets.length === 0 ? `<div class="empty">no packet linked</div>` : d.packets.map((p) => `${kv([
    ["packet hash", `<span class="mono">${esc(p.packet_hash)}</span>`],
    ["prompt hash", `<span class="mono">${esc(p.prompt_hash)}</span>`],
    ["token budget", esc(p.token_budget)],
  ])}${details(`${key}-man-${p.id}`, "Manifest", json(p.manifest))}${details(`${key}-slots-${p.id}`, "Slot budgets", json(p.slot_budgets))}`).join("")}
  <h3>Finding</h3>
  ${table(d.findings, [
    { label: "kind", render: (f) => esc(f.kind) },
    { label: "state", render: (f) => esc(f.state) },
    { label: "severity", render: (f) => esc(f.severity) },
    { label: "annotation", render: (f) => esc(f.annotation) },
    { label: "created", render: (f) => dateTime(f.created_at) },
  ])}`;
}

async function showSelected() {
  const box = $("detail-section");
  if (!selected) { box.hidden = true; return; }
  box.hidden = false;
  try {
    if (selected.kind === "trace") {
      const t = lastState?.recent.find((r) => r.jobId === selected.id);
      $("detail-sub").textContent = "full trace from this process";
      $("detail").innerHTML = t ? renderTrace(t, `sel-${t.jobId}`) : `<div class="empty">no longer in memory</div>`;
    } else {
      $("detail-sub").textContent = "from the database";
      $("detail").innerHTML = renderDbDetail(await getJson(`/api/job/${encodeURIComponent(selected.id)}`));
    }
  } catch (e) {
    $("detail").innerHTML = `<div class="err">${esc(e.message)}</div>`;
  }
}

// ---------- refresh loop ----------
async function refresh() {
  const results = await Promise.allSettled([
    getJson("/api/state"),
    getJson("/api/queue"),
    getJson(`/api/jobs?limit=${$("history-limit").value}${$("history-state").value ? `&state=${$("history-state").value}` : ""}`),
  ]);
  const [state, q, hist] = results;
  if (state.status === "fulfilled") {
    lastState = state.value;
    renderWorker(lastState); renderCurrent(lastState); renderRecent(lastState);
  } else {
    $("status").className = "chip down"; $("status").textContent = "worker unreachable";
    $("current").innerHTML = `<div class="err">${esc(state.reason.message)}</div>`;
  }
  if (q.status === "fulfilled") renderQueue(q.value);
  else $("queue").innerHTML = `<div class="err">${esc(q.reason.message)}</div>`;
  if (hist.status === "fulfilled") renderHistory(hist.value);
  else $("history").innerHTML = `<div class="err">${esc(hist.reason.message)}</div>`;
  if (selected?.kind === "trace" || (selected?.kind === "db" && !$("detail").dataset.loaded)) await showSelected();
  $("updated").textContent = `updated ${new Date().toLocaleTimeString()}`;
}

function schedule() {
  clearInterval(timer);
  if ($("auto").checked) timer = setInterval(() => refresh().catch(() => {}), Number($("interval").value));
}

document.addEventListener("click", async (e) => {
  const row = e.target.closest("tr.click");
  if (!row || e.target.closest("details")) return;
  if (row.dataset.trace) selected = { kind: "trace", id: row.dataset.trace };
  else if (row.dataset.job) selected = { kind: "db", id: row.dataset.job };
  $("detail").dataset.loaded = "";
  await showSelected();
  $("detail").dataset.loaded = selected?.kind === "db" ? "1" : "";
  $("detail-section").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("detail-close").addEventListener("click", () => { selected = null; showSelected(); });
$("refresh").addEventListener("click", () => refresh());
$("auto").addEventListener("change", schedule);
$("interval").addEventListener("change", schedule);
$("history-state").addEventListener("change", () => refresh());
$("history-limit").addEventListener("change", () => refresh());

refresh().catch(() => {});
schedule();
