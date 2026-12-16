/**
 * Tests for the gate-state reader (assets/eversis-gate-state.cjs) that the
 * research gate guard loads.
 *
 * - Every row of the shared case table (adapters/lib/gate-state-cases.json)
 *   is asserted by name: textCases through readHumanGatesText, pairingCases
 *   through readResearchGate in a throwaway project built from the row. The
 *   Pi reader runs the same table, so the two readers cannot drift.
 * - Unit cases for taskKeyOf and pairFlatResearchNames.
 * - Folder-level cases through readResearchGate: no research file, one
 *   approved, one open, an unreadable research entry (a folder named
 *   *.research.md) in both layouts, a research file in a sub-folder of the
 *   task folder, a multi-line approved quote, and a project root given
 *   through a symlink.
 * - blockMessage content.
 * - The guard launcher (assets/eversis-research-gate-guard.cjs), spawned with
 *   hook input JSON on stdin: open, struck through with no quote, Edit and
 *   MultiEdit refused like Write; approved in every quote form, Quick Flow,
 *   research / code / outside-docs/specs writes allowed; the flat layout end
 *   to end; a plan under a symlinked task folder; raw "..", unparsable
 *   input; a launcher copied without its reader (non-plan write allowed,
 *   plan write "ask" in the main session, refused in a subagent).
 * - The hooks generator writes the launcher and the reader with the marker.
 *
 * Projects live under the OS temp dir and are removed afterwards. Later
 * tasks append the guard launcher tests to this file.
 *
 * Run: node --test adapters/claude/research-gate-guard.test.mjs
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const READER_ASSET = path.join(__dirname, "assets", "eversis-gate-state.cjs");
const CASES_FILE = path.join(__dirname, "..", "lib", "gate-state-cases.json");

const reader = require(READER_ASSET);
const CASES = JSON.parse(fs.readFileSync(CASES_FILE, "utf8"));

const OPEN_TEXT = "# PROJ-123 example - Research\n\n## Human gates\n\n1. Approve research\n2. Approve plan (once written)\n";
const APPROVED_TEXT =
  "# PROJ-123 example - Research\n\n## Human gates\n\n1. ~~Approve research~~ — 2026-01-02 (`ok`)\n2. Approve plan (once written)\n";

const CREATED_DIRS = [];
after(() => {
  for (const dir of CREATED_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

function tmpDir(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `eversis-${label}-`));
  CREATED_DIRS.push(dir);
  return dir;
}

function writeProjectFile(project, rel, text) {
  const abs = path.join(project, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
  return abs;
}

/** A throwaway project with docs/specs/ and the given files. */
function project(files) {
  const root = tmpDir("gate-state");
  fs.mkdirSync(path.join(root, "docs", "specs"), { recursive: true });
  for (const [rel, text] of Object.entries(files)) writeProjectFile(root, rel, text);
  return root;
}

function gate(root, planRel) {
  return reader.readResearchGate(root, path.join(root, planRel));
}

describe("gate-state case table", () => {
  it("has two arrays and unique row names", () => {
    assert.ok(Array.isArray(CASES.textCases) && CASES.textCases.length > 0);
    assert.ok(Array.isArray(CASES.pairingCases) && CASES.pairingCases.length > 0);
    const names = [...CASES.textCases, ...CASES.pairingCases].map((row) => row.name);
    assert.equal(new Set(names).size, names.length);
  });

  describe("textCases through readHumanGatesText", () => {
    for (const row of CASES.textCases) {
      it(row.name, () => {
        const result = reader.readHumanGatesText(row.text);
        assert.equal(result.state, row.expected.state);
        assert.equal(result.gateText, row.expected.gateText);
      });
    }
  });

  describe("pairingCases through readResearchGate", () => {
    for (const row of CASES.pairingCases) {
      it(row.name, () => {
        const files = { [row.plan]: "# PROJ-123 example - Implementation Plan\n" };
        for (const research of row.research) files[research.path] = research.text;
        const root = project(files);
        const result = gate(root, row.plan);
        assert.equal(result.state, row.expected.state);
        assert.equal(result.researchPath, row.expected.researchPath);
        assert.equal(result.source, "human-gates");
        assert.equal(result.selfAttested, true);
      });
    }
  });
});

describe("taskKeyOf", () => {
  const cases = [
    ["proj-123-close-out", "proj-123"],
    ["PROJ-123.v2", "proj-123"],
    ["proj-1230", "proj-1230"],
    ["proj-123.close-out", "proj-123"],
    ["my_proj-12-x", "my_proj-12"],
    ["notatki", ""],
    ["2026-12-15-notes", ""],
    ["proj-123abc", ""],
    ["", ""],
  ];
  for (const [stem, key] of cases) {
    it(`${JSON.stringify(stem)} -> ${JSON.stringify(key)}`, () => {
      assert.equal(reader.taskKeyOf(stem), key);
    });
  }
});

describe("pairFlatResearchNames", () => {
  it("ignores non-research names and *.plan-review.md", () => {
    const names = [
      "proj-123.plan.md",
      "proj-123.plan-review.md",
      "proj-123.md",
      "proj-123.research.md.bak",
      ".research.md",
      "proj-123.research.md",
    ];
    assert.deepEqual(reader.pairFlatResearchNames("proj-123", names), ["proj-123.research.md"]);
  });

  it("returns same-stem and same-key names in code-unit order", () => {
    const names = [
      "proj-123.v2.research.md",
      "proj-1230.research.md",
      "proj-123.research.md",
      "proj-123-close-out.research.md",
      "PROJ-123-b.research.md",
      "proj-456.research.md",
    ];
    assert.deepEqual(reader.pairFlatResearchNames("proj-123-close-out", names), [
      "PROJ-123-b.research.md",
      "proj-123-close-out.research.md",
      "proj-123.research.md",
      "proj-123.v2.research.md",
    ]);
  });

  it("pairs only the same stem when the stem has no task key", () => {
    const names = ["notatki.research.md", "proj-123.research.md", "Notatki.research.md"];
    assert.deepEqual(reader.pairFlatResearchNames("notatki", names), ["Notatki.research.md", "notatki.research.md"]);
  });
});

describe("readResearchGate in temp projects", () => {
  const PLAN = "docs/specs/proj-123-x/proj-123-x.plan.md";

  it("no research file -> no-gate", () => {
    const result = gate(project({ [PLAN]: "# plan\n" }), PLAN);
    assert.equal(result.state, "no-gate");
    assert.equal(result.researchPath, "");
    assert.equal(result.gateText, "");
  });

  it("plan not yet on disk in a missing task folder -> no-gate", () => {
    const result = gate(project({}), "docs/specs/proj-123-new/proj-123-new.plan.md");
    assert.equal(result.state, "no-gate");
  });

  it("one approved research file -> approved", () => {
    const root = project({ [PLAN]: "# plan\n", "docs/specs/proj-123-x/proj-123-x.research.md": APPROVED_TEXT });
    const result = gate(root, PLAN);
    assert.equal(result.state, "approved");
    assert.equal(result.researchPath, "docs/specs/proj-123-x/proj-123-x.research.md");
  });

  it("one open research file -> open, before the plan exists", () => {
    const root = project({ "docs/specs/proj-123-x/proj-123-x.research.md": OPEN_TEXT });
    const result = gate(root, PLAN);
    assert.equal(result.state, "open");
    assert.equal(result.researchPath, "docs/specs/proj-123-x/proj-123-x.research.md");
    assert.equal(result.gateText, "Approve research");
  });

  it("approved + unreadable research entry in the folder layout -> invalid", () => {
    const root = project({ [PLAN]: "# plan\n", "docs/specs/proj-123-x/proj-123-x.research.md": APPROVED_TEXT });
    fs.mkdirSync(path.join(root, "docs", "specs", "proj-123-x", "x.research.md"));
    const result = gate(root, PLAN);
    assert.equal(result.state, "invalid");
    assert.equal(result.researchPath, "docs/specs/proj-123-x/x.research.md");
    assert.ok(result.reason.length > 0);
  });

  it("approved + unreadable research entry in the flat layout -> invalid", () => {
    const root = project({ "docs/specs/proj-123.plan.md": "# plan\n", "docs/specs/proj-123-a.research.md": APPROVED_TEXT });
    fs.mkdirSync(path.join(root, "docs", "specs", "proj-123.research.md"));
    const result = gate(root, "docs/specs/proj-123.plan.md");
    assert.equal(result.state, "invalid");
    assert.equal(result.researchPath, "docs/specs/proj-123.research.md");
  });

  it("a research file in a sub-folder of the task folder is ignored", () => {
    const root = project({ [PLAN]: "# plan\n", "docs/specs/proj-123-x/sub/proj-123-x.research.md": OPEN_TEXT });
    assert.equal(gate(root, PLAN).state, "no-gate");
  });

  it("a multi-line approved quote -> approved, first line as gateText", () => {
    const multi = (CASES.textCases.find((row) => row.name === "quote form: multi-line backtick, approved") || {}).text;
    assert.ok(multi, "case table row missing");
    const root = project({ [PLAN]: "# plan\n", "docs/specs/proj-123-x/proj-123-x.research.md": multi });
    const result = gate(root, PLAN);
    assert.equal(result.state, "approved");
    assert.equal(result.gateText, "~~Approve research~~ — done (`Review notes");
  });

  it("a project root given through a symlink gives the same result as the real path", (t) => {
    const root = project({ [PLAN]: "# plan\n", "docs/specs/proj-123-x/proj-123-x.research.md": OPEN_TEXT });
    const link = path.join(tmpDir("gate-state-link"), "project-link");
    try {
      fs.symlinkSync(root, link, "dir");
    } catch (err) {
      if (process.platform === "win32") {
        t.skip("symlinks are not available");
        return;
      }
      throw err;
    }
    const viaReal = gate(fs.realpathSync(root), PLAN);
    assert.deepEqual(gate(link, PLAN), viaReal);
    assert.deepEqual(reader.readResearchGate(link, path.join(fs.realpathSync(root), PLAN)), viaReal);
    assert.equal(viaReal.state, "open");
  });
});

describe("blockMessage", () => {
  const result = {
    state: "open",
    researchPath: "docs/specs/proj-123-x/proj-123-x.research.md",
    gateText: "Approve research",
    source: "human-gates",
    selfAttested: true,
    reason: "the research gate is not struck through",
  };

  it("names the research file, the gate line, the recommended form and the person-only way out", () => {
    const message = reader.blockMessage(result);
    assert.ok(message.includes(result.researchPath));
    assert.ok(message.includes(result.gateText));
    assert.ok(message.includes("1. ~~Approve research~~ — 2026-01-02 (`ok`)"));
    assert.ok(message.includes(reader.PERSON_OVERRIDE_TEXT));
    assert.ok(!/AC-[0-9]/.test(message));
    assert.ok(!message.includes("not read as approved"));
    assert.ok(!/[\r\n]/.test(message));
  });

  it("names the reason for an invalid result", () => {
    const message = reader.blockMessage({ ...result, state: "invalid", gateText: "", reason: "the research file cannot be read" });
    assert.ok(message.includes(result.researchPath));
    assert.ok(message.includes("the research file cannot be read"));
    assert.ok(message.includes(reader.PERSON_OVERRIDE_TEXT));
  });

  it("is empty for results that allow the write", () => {
    assert.equal(reader.blockMessage({ ...result, state: "approved" }), "");
    assert.equal(reader.blockMessage({ ...result, state: "no-gate" }), "");
  });
});

describe("module surface", () => {
  it("exports exactly the reader contract", () => {
    assert.deepEqual(Object.keys(reader).sort(), [
      "PERSON_OVERRIDE_TEXT",
      "blockMessage",
      "pairFlatResearchNames",
      "readHumanGatesText",
      "readResearchGate",
      "taskKeyOf",
    ]);
  });
});

const GUARD_ASSET = path.join(__dirname, "assets", "eversis-research-gate-guard.cjs");
const HOOKS_GENERATOR = path.join(__dirname, "generate-hooks.mjs");
const REFUSED = /^eversis-research-gate-guard: refused: /;

function caseText(name) {
  const row = CASES.textCases.find((r) => r.name === name);
  assert.ok(row, `case table row missing: ${name}`);
  return row.text;
}

/** Spawns a launcher with the hook input on stdin, cwd outside the project. */
function runGuard(launcher, input, root) {
  const stdin = typeof input === "string" ? input : JSON.stringify(input);
  const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
  return spawnSync(process.execPath, [launcher], { input: stdin, env, cwd: os.tmpdir(), encoding: "utf8" });
}

function writeInput(tool, filePath, extra = {}) {
  const toolInput = tool === "MultiEdit" ? { file_path: filePath, edits: [] } : { file_path: filePath, content: "x" };
  return { hook_event_name: "PreToolUse", tool_name: tool, tool_input: toolInput, ...extra };
}

describe("guard launcher", () => {
  const root = project({
    "docs/specs/proj-123-open/proj-123-open.research.md": OPEN_TEXT,
    "docs/specs/proj-123-approved/proj-123-approved.research.md": APPROVED_TEXT,
    "docs/specs/proj-123-dq/proj-123-dq.research.md": caseText("quote form: double-quoted"),
    "docs/specs/proj-123-multi/proj-123-multi.research.md": caseText("quote form: multi-line backtick, approved"),
    "docs/specs/proj-123-noquote/proj-123-noquote.research.md": caseText("quote form: struck through, no quote"),
    "docs/specs/proj-123-quick/notes.md": "# notes\n",
    "src/index.js": "// code\n",
  });
  const OPEN_PLAN = "docs/specs/proj-123-open/proj-123-open.plan.md";

  it("open research gate: Write refused with the research file, the gate and the person-only way out", () => {
    const result = runGuard(GUARD_ASSET, writeInput("Write", OPEN_PLAN), root);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    const lines = result.stderr.trimEnd().split("\n");
    assert.equal(lines.length, 1);
    assert.match(lines[0], REFUSED);
    assert.ok(lines[0].includes("docs/specs/proj-123-open/proj-123-open.research.md"));
    assert.ok(lines[0].includes("Approve research"));
    assert.ok(lines[0].includes(reader.PERSON_OVERRIDE_TEXT));
  });

  for (const tool of ["Edit", "MultiEdit"]) {
    it(`open research gate: ${tool} refused like Write`, () => {
      const result = runGuard(GUARD_ASSET, writeInput(tool, OPEN_PLAN), root);
      assert.equal(result.status, 2);
      assert.match(result.stderr, REFUSED);
    });
  }

  it("open research gate: absolute plan path refused", () => {
    const result = runGuard(GUARD_ASSET, writeInput("Write", path.join(root, OPEN_PLAN)), root);
    assert.equal(result.status, 2);
  });

  it("struck through with no quote: refused", () => {
    const result = runGuard(GUARD_ASSET, writeInput("Write", "docs/specs/proj-123-noquote/proj-123-noquote.plan.md"), root);
    assert.equal(result.status, 2);
    assert.match(result.stderr, REFUSED);
  });

  const allowed = [
    ["approved with date and backtick quote", writeInput("Write", "docs/specs/proj-123-approved/proj-123-approved.plan.md")],
    ["approved with a double-quoted quote", writeInput("Edit", "docs/specs/proj-123-dq/proj-123-dq.plan.md")],
    ["approved with a backtick quote over several lines", writeInput("Write", "docs/specs/proj-123-multi/proj-123-multi.plan.md")],
    ["Quick Flow (no research file)", writeInput("Write", "docs/specs/proj-123-quick/proj-123-quick.plan.md")],
    ["a *.research.md write next to an open gate", writeInput("Write", "docs/specs/proj-123-open/proj-123-open.research.md")],
    ["a *.plan-review.md write next to an open gate", writeInput("Write", "docs/specs/proj-123-open/proj-123-open.plan-review.md")],
    ["a code file", writeInput("Edit", "src/index.js")],
    ["a plan outside docs/specs/", writeInput("Write", "notes/proj-123-open.plan.md")],
    ["a raw .. segment", writeInput("Write", "docs/specs/proj-123-open/../proj-123-open/proj-123-open.plan.md")],
    ["another tool", { tool_name: "Read", tool_input: { file_path: OPEN_PLAN } }],
    ["unparsable input", "{not json"],
  ];
  for (const [name, input] of allowed) {
    it(`allowed: ${name}`, () => {
      const result = runGuard(GUARD_ASSET, input, root);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, "");
      assert.equal(result.stderr, "");
    });
  }

  it("a plan under a symlinked task folder: the link is followed", (t) => {
    const specs = path.join(root, "docs", "specs");
    const outside = path.join(root, "elsewhere", "proj-123-out");
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "proj-123-out.research.md"), OPEN_TEXT);
    try {
      fs.symlinkSync(path.join(specs, "proj-123-open"), path.join(specs, "proj-123-link"), "dir");
      fs.symlinkSync(outside, path.join(specs, "proj-123-out"), "dir");
    } catch (err) {
      if (process.platform === "win32") {
        t.skip("symlinks are not available");
        return;
      }
      throw err;
    }
    // A link to an open task folder inside docs/specs/ is guarded by its real path.
    const inside = runGuard(GUARD_ASSET, writeInput("Write", "docs/specs/proj-123-link/proj-123-link.plan.md"), root);
    assert.equal(inside.status, 2);
    assert.ok(inside.stderr.includes("docs/specs/proj-123-open/proj-123-open.research.md"));
    // A link whose real folder is outside docs/specs/ is not a guarded plan.
    const out = runGuard(GUARD_ASSET, writeInput("Write", "docs/specs/proj-123-out/proj-123-out.plan.md"), root);
    assert.equal(out.status, 0, out.stderr);
  });

  it("a project root given through a symlink is resolved", (t) => {
    const link = path.join(tmpDir("guard-root-link"), "project-link");
    try {
      fs.symlinkSync(root, link, "dir");
    } catch (err) {
      if (process.platform === "win32") {
        t.skip("symlinks are not available");
        return;
      }
      throw err;
    }
    assert.equal(runGuard(GUARD_ASSET, writeInput("Write", OPEN_PLAN), link).status, 2);
    assert.equal(runGuard(GUARD_ASSET, writeInput("Write", path.join(link, OPEN_PLAN)), link).status, 2);
  });
});

describe("guard launcher, flat layout", () => {
  it("a flat plan with an open research file of the same task key is refused, naming that file", () => {
    const root = project({ "docs/specs/proj-123.research.md": OPEN_TEXT });
    const result = runGuard(GUARD_ASSET, writeInput("Write", "docs/specs/proj-123-close-out.plan.md"), root);
    assert.equal(result.status, 2);
    assert.match(result.stderr, REFUSED);
    assert.ok(result.stderr.includes("docs/specs/proj-123.research.md"));
  });

  it("a flat plan with only an open research file of another key is allowed", () => {
    const root = project({ "docs/specs/proj-456.research.md": OPEN_TEXT });
    const result = runGuard(GUARD_ASSET, writeInput("Write", "docs/specs/proj-123-close-out.plan.md"), root);
    assert.equal(result.status, 0, result.stderr);
  });

  it("a folder plan with only an open flat research file is allowed", () => {
    const root = project({ "docs/specs/proj-123.research.md": OPEN_TEXT });
    const result = runGuard(GUARD_ASSET, writeInput("Write", "docs/specs/proj-123-x/proj-123-x.plan.md"), root);
    assert.equal(result.status, 0, result.stderr);
  });
});

describe("guard launcher without its reader", () => {
  const launcherDir = tmpDir("guard-no-reader");
  const launcher = path.join(launcherDir, "eversis-research-gate-guard.cjs");
  fs.copyFileSync(GUARD_ASSET, launcher);
  const root = project({ "docs/specs/proj-123-open/proj-123-open.research.md": OPEN_TEXT });
  const PLAN = "docs/specs/proj-123-open/proj-123-open.plan.md";

  it("a non-plan write still exits 0", () => {
    const result = runGuard(launcher, writeInput("Write", "docs/specs/proj-123-open/proj-123-open.research.md"), root);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "");
  });

  it("a plan write in the main session (no agent_id) asks the person", () => {
    const result = runGuard(launcher, writeInput("Write", PLAN), root);
    assert.equal(result.status, 0);
    const output = JSON.parse(result.stdout);
    assert.equal(output.hookSpecificOutput.hookEventName, "PreToolUse");
    assert.equal(output.hookSpecificOutput.permissionDecision, "ask");
    assert.match(output.hookSpecificOutput.permissionDecisionReason, /^eversis-research-gate-guard: /);
  });

  it("a plan write in a subagent (agent_id set) is refused", () => {
    const result = runGuard(launcher, writeInput("Write", PLAN, { agent_id: "agent-1", agent_type: "eversis-architect" }), root);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, REFUSED);
  });

  it("--self-test fails", () => {
    const result = spawnSync(process.execPath, [launcher, "--self-test"], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.ok(!result.stdout.includes("self-test: ok"));
  });
});

describe("guard launcher self-test and generator output", () => {
  it("--self-test prints the ok line", () => {
    const result = spawnSync(process.execPath, [GUARD_ASSET, "--self-test"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "eversis-research-gate-guard self-test: ok\n");
  });

  it("the hooks generator writes the guard and the reader with the marker, and the copy passes its self-test", async () => {
    const { GENERATED_MARKER } = await import("./generate-hooks.mjs");
    const out = tmpDir("guard-hooks");
    const gen = spawnSync(process.execPath, [HOOKS_GENERATOR, "--out", out], { encoding: "utf8" });
    assert.equal(gen.status, 0, gen.stderr);
    for (const name of ["eversis-research-gate-guard.cjs", "eversis-gate-state.cjs"]) {
      const text = fs.readFileSync(path.join(out, ".claude", "hooks", name), "utf8");
      assert.ok(text.endsWith(`\n\n${GENERATED_MARKER}\n`), `${name} has no marker at the end`);
    }
    const selfTest = spawnSync(
      process.execPath,
      [path.join(out, ".claude", "hooks", "eversis-research-gate-guard.cjs"), "--self-test"],
      { encoding: "utf8" },
    );
    assert.equal(selfTest.status, 0, selfTest.stderr);
  });
});
