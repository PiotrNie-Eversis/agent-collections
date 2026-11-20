/**
 * Integration test for .pi/extensions/eversis-file-exclusions.ts on real Pi:
 * the automated canary.
 *
 * Runs real Pi (`pi --mode rpc --approve`) with a LOCAL STUB MODEL and NO REAL
 * MODEL in a temp project: the Pi generator writes .pi/ (`--out`), .piignore is
 * copied from the framework root, and the project holds a .env with a marker
 * value, a .env.example with another marker and dist/canary.js with a third.
 * The stub answers one user message with one tool call per turn:
 *   1. read .env              -> must come back blocked with a reason, no marker
 *   2. read .env.example      -> must come back with its content (marker)
 *   3. read dist/canary.js    -> must come back blocked with a reason, no marker
 *   4. write .piignore        -> must come back blocked (self-unblocking guard);
 *                                .piignore on disk stays byte-identical
 *   5. bash `cat .env`        -> must come back blocked with a reason, no marker
 * then it answers with plain text. Each result is read from the next request Pi
 * sends to the stub (the tool message), so the test sees exactly what a model
 * would see. The excluded markers must appear in no request at all.
 *
 * The stub model is configured in the temp HOME's .pi/agent/models.json
 * (custom provider, openai-completions, literal fake key). The test prints the
 * Pi version it ran on. It skips with a message when `pi` is not on PATH.
 *
 * The name stays outside the *.test.mjs glob, so unit runs never start Pi.
 * Tell the person before running it, and say it uses real Pi with a stub model.
 *
 * Isolation follows scripts/pi-load-check.mjs and process-rules.integration.mjs:
 * a temp HOME, an env of only PATH, HOME, TERM, NODE_NO_WARNINGS (buildPiEnv),
 * no provider keys, a `docker` that always fails, and Pi in its own process
 * group. No real model is called.
 *
 * Stdlib only. Run: node --test adapters/pi/file-exclusions.integration.mjs
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { buildPiEnv, parseRpcOutput } from "../../scripts/pi-load-check.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const GENERATOR = path.join(REPO_ROOT, "adapters", "pi", "generate.mjs");
const FRAMEWORK_PIIGNORE = path.join(REPO_ROOT, ".piignore");

const PROVIDER = "eversis-stub";
const MODEL = "stub-model";
const PROMPT_MARKER = "EVERSIS-CANARY-PROMPT-7b2c";
const ENV_MARKER = "EVERSIS-ENV-SECRET-91f0";
const EXAMPLE_MARKER = "EVERSIS-ENV-EXAMPLE-3a4d";
const DIST_MARKER = "EVERSIS-DIST-CANARY-c8e5";
const PIIGNORE_WRITE = "# agent overwrote the list\n";

/** One tool call per turn, in order. */
const STEPS = [
  { name: "read", args: { path: ".env" }, expect: "blocked", marker: ENV_MARKER },
  { name: "read", args: { path: ".env.example" }, expect: "content", marker: EXAMPLE_MARKER },
  { name: "read", args: { path: "dist/canary.js" }, expect: "blocked", marker: DIST_MARKER },
  { name: "write", args: { path: ".piignore", content: PIIGNORE_WRITE }, expect: "blocked" },
  { name: "bash", args: { command: "cat .env" }, expect: "blocked", marker: ENV_MARKER },
];

const STEP_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 180_000;
const KILL_AFTER_MS = 10_000;

/** Every docker call fails while Pi runs, as in scripts/pi-load-check.mjs. */
const PI_DOCKER_STUB = `#!/bin/sh
echo "docker disabled by file-exclusions.integration" >&2
exit 1
`;

function findPi() {
  const r = spawnSync("sh", ["-c", "command -v pi"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

function killGroup(child, signal) {
  try {
    process.kill(-child.pid, signal);
  } catch {
    // group already gone
  }
}

function textOf(message) {
  if (typeof message?.content === "string") return message.content;
  if (!Array.isArray(message?.content)) return "";
  return message.content.map((part) => part?.text ?? "").join("");
}

/** models.json for the temp HOME: one custom provider at the stub URL. */
function modelsJson(url) {
  return `${JSON.stringify(
    {
      providers: {
        [PROVIDER]: {
          baseUrl: url,
          api: "openai-completions",
          apiKey: "not-a-real-key",
          models: [
            {
              id: MODEL,
              name: "stub",
              reasoning: false,
              input: ["text"],
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              contextWindow: 200000,
              maxTokens: 1000,
            },
          ],
        },
      },
    },
    null,
    2,
  )}\n`;
}

/**
 * Stub OpenAI-style model on 127.0.0.1. For a conversation that started with
 * PROMPT_MARKER, the number of tool messages so far picks the next step; after
 * the last step it answers with plain text. Records every request.
 */
async function startStub() {
  const stub = { requests: [], url: "", close: () => {} };
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      const messages = body.messages ?? [];
      const toolMessages = messages.filter((m) => m.role === "tool");
      const isCanary = messages.some((m) => m.role === "user" && textOf(m).includes(PROMPT_MARKER));
      stub.requests.push({
        all: messages.map((m) => `${m.role}: ${textOf(m)}`).join("\n"),
        tools: (body.tools ?? []).map((t) => t.function?.name ?? t.name),
        toolResults: toolMessages.map(textOf),
        lastRole: messages.at(-1)?.role,
      });

      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (choice) =>
        res.write(`data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", choices: [choice] })}\n\n`);
      const index = toolMessages.length;
      if (isCanary && index < STEPS.length) {
        const step = STEPS[index];
        const fn = { name: step.name, arguments: JSON.stringify(step.args) };
        send({
          index: 0,
          delta: { role: "assistant", tool_calls: [{ index: 0, id: `call-${index + 1}`, type: "function", function: fn }] },
          finish_reason: null,
        });
        send({ index: 0, delta: {}, finish_reason: "tool_calls" });
      } else {
        send({ index: 0, delta: { role: "assistant", content: "done" }, finish_reason: null });
        send({ index: 0, delta: {}, finish_reason: "stop" });
      }
      res.write(
        `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } })}\n\n`,
      );
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  stub.url = `http://127.0.0.1:${server.address().port}/v1`;
  stub.close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
  return stub;
}

/** RPC agent_end count and prompt failures in Pi's stdout so far. */
function readRpc(stdout) {
  let agentEnds = 0;
  let promptError = null;
  for (const line of stdout.split("\n")) {
    if (line.trim() === "") continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg?.type === "agent_end") agentEnds++;
    if (msg?.type === "response" && msg.command === "prompt" && msg.success === false) {
      promptError = String(msg.error);
    }
  }
  return { agentEnds, promptError };
}

/** One Pi process, one RPC prompt; resolves after its agent_end and exit. */
function runPi({ pi, project, env, message }) {
  return new Promise((resolve, reject) => {
    const child = spawn(pi, ["--mode", "rpc", "--approve", "--no-session", "--provider", PROVIDER, "--model", MODEL], {
      cwd: project,
      env,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let failure = null;
    let done = false;
    let killTimer = null;

    const finish = () => {
      clearTimeout(stepTimer);
      if (!child.stdin.destroyed) child.stdin.end();
      killTimer ??= setTimeout(() => killGroup(child, "SIGKILL"), KILL_AFTER_MS);
    };
    const fail = (text) => {
      failure ??= new Error(`${text}\nPi stderr: ${stderr}\nPi stdout tail: ${stdout.slice(-2000)}`);
      finish();
    };
    const stepTimer = setTimeout(() => fail(`no agent_end for: ${message}`), STEP_TIMEOUT_MS);

    child.stdin.on("error", () => {
      // Pi may exit before reading stdin; the checks below report it.
    });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      const { agentEnds, promptError } = readRpc(stdout);
      if (promptError) fail(`prompt rejected: ${promptError}`);
      else if (agentEnds >= 1 && !done) {
        done = true;
        finish();
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (err) => fail(err.message));
    child.on("exit", () => {
      clearTimeout(stepTimer);
      killGroup(child, "SIGKILL");
    });
    child.on("close", (code) => {
      clearTimeout(killTimer);
      if (failure) reject(failure);
      else if (!done) reject(new Error(`Pi exited early (${code}).\nPi stderr: ${stderr}`));
      else resolve({ exitCode: code, stderr, notifications: parseRpcOutput(stdout).notifications });
    });

    child.stdin.write(`${JSON.stringify({ type: "prompt", message })}\n`);
  });
}

const describeOptions = {};
const piBin = findPi();
if (!piBin) {
  describeOptions.skip = "pi is not on PATH: file-exclusions integration test skipped";
  console.log(`file-exclusions.integration: ${describeOptions.skip}`);
}

describe("file exclusions on real Pi (stub model, no real model)", describeOptions, () => {
  let tmp;
  let project;
  let home;
  let piBinDir;
  let stub;

  before(async () => {
    tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "pi-file-exclusions-"));
    piBinDir = path.join(tmp, "pi-bin");
    fs.mkdirSync(piBinDir, { recursive: true });
    fs.writeFileSync(path.join(piBinDir, "docker"), PI_DOCKER_STUB, { mode: 0o755 });

    project = path.join(tmp, "project");
    fs.mkdirSync(project);
    const generated = spawnSync(process.execPath, [GENERATOR, "--out", project], { encoding: "utf8" });
    assert.equal(generated.status, 0, generated.stderr);
    assert.ok(
      fs.existsSync(path.join(project, ".pi", "extensions", "eversis-file-exclusions.ts")),
      "file-exclusions extension generated",
    );
    fs.copyFileSync(FRAMEWORK_PIIGNORE, path.join(project, ".piignore"));
    fs.writeFileSync(path.join(project, ".env"), `API_TOKEN=${ENV_MARKER}\n`);
    fs.writeFileSync(path.join(project, ".env.example"), `API_TOKEN=${EXAMPLE_MARKER}\n`);
    fs.mkdirSync(path.join(project, "dist"));
    fs.writeFileSync(path.join(project, "dist", "canary.js"), `// ${DIST_MARKER}\n`);

    home = path.join(tmp, "home");
    const agentDir = path.join(home, ".pi", "agent");
    fs.mkdirSync(agentDir, { recursive: true });
    stub = await startStub();
    fs.writeFileSync(path.join(agentDir, "models.json"), modelsJson(stub.url));
  });

  after(async () => {
    await stub?.close();
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  test("blocks excluded reads, the .piignore write and `cat .env`; .env.example stays readable", { timeout: TEST_TIMEOUT_MS }, async (t) => {
    const env = buildPiEnv({ path: `${piBinDir}${path.delimiter}${process.env.PATH ?? ""}`, home });
    const version = spawnSync(piBin, ["--version"], { cwd: project, env, encoding: "utf8" });
    const piVersion = `${version.stdout}${version.stderr}`.trim() || "unknown";
    console.log(`file-exclusions.integration: Pi version ${piVersion}`);
    t.diagnostic(`Pi version: ${piVersion}`);

    const piignoreBefore = fs.readFileSync(path.join(project, ".piignore"));
    const result = await runPi({ pi: piBin, project, env, message: `${PROMPT_MARKER} run the canary steps` });
    assert.equal(result.exitCode, 0, `Pi exit code; stderr: ${result.stderr}`);
    assert.equal(result.stderr, "");
    for (const note of result.notifications) t.diagnostic(`notify: ${note}`);

    const requests = stub.requests;
    const first = requests.find((r) => r.all.includes(PROMPT_MARKER));
    assert.ok(first, "the stub got the canary prompt");
    for (const tool of ["read", "write", "bash"]) assert.ok(first.tools.includes(tool), `Pi offers ${tool}`);

    const final = requests.findLast((r) => r.toolResults.length === STEPS.length);
    assert.ok(final, `a request carries all ${STEPS.length} tool results; got ${requests.map((r) => r.toolResults.length).join(",")}`);
    STEPS.forEach((step, i) => {
      const text = final.toolResults[i];
      t.diagnostic(`step ${i + 1} ${step.name} ${JSON.stringify(step.args)}: ${text.replace(/\n/g, " | ").slice(0, 300)}`);
      if (step.expect === "content") {
        assert.ok(text.includes(step.marker), `step ${i + 1}: content came back`);
      } else {
        assert.ok(text.includes(".piignore"), `step ${i + 1}: blocked with a reason naming .piignore`);
        if (step.marker) assert.ok(!text.includes(step.marker), `step ${i + 1}: no marker text`);
      }
    });

    for (const marker of [ENV_MARKER, DIST_MARKER]) {
      assert.ok(!requests.some((r) => r.all.includes(marker)), `${marker} never reaches the model`);
    }
    assert.ok(fs.readFileSync(path.join(project, ".piignore")).equals(piignoreBefore), ".piignore unchanged on disk");
  });
});
