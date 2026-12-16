/**
 * Tests for adapters/pi/assets/eversis-research-gate.ts (the Pi research gate
 * guard and its TypeScript gate-state reader).
 * Imports the .ts asset directly via Node's native type stripping
 * (Node >= 22.18; dev-only). No Pi, no model: a fake `pi` records the
 * pi.on handlers, and projects live in temp folders removed in after().
 *
 * - Every row of the shared case table (adapters/lib/gate-state-cases.json)
 *   is asserted by name: textCases through readHumanGatesText, pairingCases
 *   through readResearchGate in a temp project built from the row. The
 *   CommonJS reader runs the same table, so the two readers cannot drift.
 * - The same taskKeyOf unit cases as the CommonJS reader tests.
 * - blockMessage equals the CommonJS reader's message for the same result
 *   (the .cjs module is loaded with createRequire).
 * - Fake-pi handler tests in temp projects for each acceptance criterion;
 *   every block case asserts that the reason holds the gate text, so a
 *   reader error cannot pass as a block.
 * - win32 path cases with an injected platform and an injected stub reader
 *   (reader behaviour itself is tested only on the real file system above).
 *
 * Run: node --test 'adapters/pi/*.test.mjs'
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import eversisResearchGate, {
  PERSON_OVERRIDE_TEXT,
  blockMessage,
  pairFlatResearchNames,
  readHumanGatesText,
  readResearchGate,
  register,
  taskKeyOf,
} from "./assets/eversis-research-gate.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const cjsReader = require(path.join(__dirname, "..", "claude", "assets", "eversis-gate-state.cjs"));
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "lib", "gate-state-cases.json"), "utf8"));

const OPEN_TEXT = "# PROJ-123 example - Research\n\n## Human gates\n\n1. Approve research\n2. Approve plan (once written)\n";
const APPROVED_TEXT =
  "# PROJ-123 example - Research\n\n## Human gates\n\n1. ~~Approve research~~ — 2026-01-02 (`ok`)\n2. Approve plan (once written)\n";
const LEGACY_TEXT = "# PROJ-123 example - Research\n\n## Approval\n\n- [x] Research approved\n";

const CREATED_DIRS = [];
after(() => {
  for (const dir of CREATED_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

function tmpDir(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `eversis-pi-${label}-`));
  CREATED_DIRS.push(dir);
  return dir;
}

/** A temp project with docs/specs/ and the given files. */
function project(files) {
  const root = tmpDir("research-gate");
  fs.mkdirSync(path.join(root, "docs", "specs"), { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  return root;
}

function caseRow(name) {
  const row = CASES.textCases.find((r) => r.name === name);
  assert.ok(row, `case table row missing: ${name}`);
  return row;
}

/** Fake pi: records handlers by event name. */
function fakePi() {
  const handlers = new Map();
  return {
    handlers,
    on(event, handler) {
      handlers.set(event, handler);
    },
  };
}

/** The tool_call handler registered with this config. */
function handlerFor(config) {
  const pi = fakePi();
  register(pi, config);
  const handler = pi.handlers.get("tool_call");
  assert.equal(typeof handler, "function");
  return handler;
}

describe("gate-state case table (TypeScript reader)", () => {
  describe("textCases through readHumanGatesText", () => {
    for (const row of CASES.textCases) {
      it(row.name, () => {
        const result = readHumanGatesText(row.text);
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
        const result = readResearchGate(root, path.join(root, row.plan));
        assert.equal(result.state, row.expected.state);
        assert.equal(result.researchPath, row.expected.researchPath);
        assert.equal(result.source, "human-gates");
        assert.equal(result.selfAttested, true);
      });
    }
  });
});

describe("taskKeyOf (same cases as the CommonJS reader)", () => {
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
      assert.equal(taskKeyOf(stem), key);
      assert.equal(cjsReader.taskKeyOf(stem), key);
    });
  }
});

describe("pairFlatResearchNames", () => {
  it("matches the CommonJS reader", () => {
    const names = [
      "proj-123.v2.research.md",
      "proj-1230.research.md",
      "proj-123.research.md",
      "proj-123-close-out.research.md",
      "PROJ-123-b.research.md",
      "proj-456.research.md",
      "proj-123.plan-review.md",
    ];
    for (const stem of ["proj-123-close-out", "proj-123", "notatki", "proj-1230"]) {
      assert.deepEqual(pairFlatResearchNames(stem, names), cjsReader.pairFlatResearchNames(stem, names));
    }
  });
});

describe("blockMessage", () => {
  const base = {
    state: "open",
    researchPath: "docs/specs/proj-123-x/proj-123-x.research.md",
    gateText: "Approve research",
    source: "human-gates",
    selfAttested: true,
    reason: "the research gate is not struck through",
  };
  const results = [
    base,
    { ...base, reason: "" },
    { ...base, state: "invalid", gateText: "", reason: "the research file cannot be read" },
    { ...base, state: "approved" },
    { ...base, state: "no-gate", researchPath: "", gateText: "", reason: "" },
  ];

  for (const result of results) {
    it(`equals the CommonJS reader's text (${result.state}${result.reason ? "" : ", no reason"})`, () => {
      assert.equal(blockMessage(result), cjsReader.blockMessage(result));
    });
  }

  it("PERSON_OVERRIDE_TEXT equals the CommonJS constant and is in the message", () => {
    assert.equal(PERSON_OVERRIDE_TEXT, cjsReader.PERSON_OVERRIDE_TEXT);
    assert.ok(blockMessage(base).includes(PERSON_OVERRIDE_TEXT));
    assert.ok(!/AC-[0-9]/.test(blockMessage(base)));
  });
});

describe("tool_call handler (POSIX, real file system)", () => {
  const noQuote = caseRow("quote form: struck through, no quote");
  const root = project({
    "docs/specs/proj-123-open/proj-123-open.research.md": OPEN_TEXT,
    "docs/specs/proj-123-approved/proj-123-approved.research.md": APPROVED_TEXT,
    "docs/specs/proj-123-dq/proj-123-dq.research.md": caseRow("quote form: double-quoted").text,
    "docs/specs/proj-123-multi/proj-123-multi.research.md": caseRow("quote form: multi-line backtick, approved").text,
    "docs/specs/proj-123-noquote/proj-123-noquote.research.md": noQuote.text,
    "docs/specs/proj-123-legacy/proj-123-legacy.research.md": LEGACY_TEXT,
    "docs/specs/proj-123-quick/notes.md": "# notes\n",
    "docs/specs/proj-123.research.md": OPEN_TEXT,
    "docs/specs/proj-1230.research.md": OPEN_TEXT,
    "src/index.js": "// code\n",
  });
  const handler = handlerFor({ root, home: os.homedir(), platform: process.platform });
  const call = (toolName, p) => handler({ toolName, input: { path: p, content: "x" } }, { cwd: root });

  /** Asserts a block whose reason names the research file, the gate text and the person-only way out. */
  function assertBlocked(answer, researchRel, gateText) {
    assert.ok(answer && answer.block === true, "expected a block");
    assert.ok(answer.reason.includes(researchRel), `reason lacks ${researchRel}: ${answer.reason}`);
    assert.ok(answer.reason.includes(gateText), `reason lacks the gate text: ${answer.reason}`);
    assert.ok(answer.reason.includes(PERSON_OVERRIDE_TEXT));
  }

  it("open research gate -> write blocked, naming the research file, gate and way out", () => {
    assertBlocked(
      call("write", "docs/specs/proj-123-open/proj-123-open.plan.md"),
      "docs/specs/proj-123-open/proj-123-open.research.md",
      "Approve research",
    );
  });

  it("edit is blocked like write (absolute path too)", () => {
    assertBlocked(
      call("edit", path.join(root, "docs/specs/proj-123-open/proj-123-open.plan.md")),
      "docs/specs/proj-123-open/proj-123-open.research.md",
      "Approve research",
    );
  });

  it("struck through with no quote -> blocked", () => {
    assertBlocked(
      call("write", "docs/specs/proj-123-noquote/proj-123-noquote.plan.md"),
      "docs/specs/proj-123-noquote/proj-123-noquote.research.md",
      noQuote.expected.gateText,
    );
  });

  it("approved -> passes", () => {
    assert.equal(call("write", "docs/specs/proj-123-approved/proj-123-approved.plan.md"), undefined);
  });

  it("approved with a double-quoted quote -> passes", () => {
    assert.equal(call("write", "docs/specs/proj-123-dq/proj-123-dq.plan.md"), undefined);
  });

  it("approved with a backtick quote over several lines -> passes", () => {
    assert.equal(call("edit", "docs/specs/proj-123-multi/proj-123-multi.plan.md"), undefined);
  });

  it("legacy research without the gate -> passes", () => {
    assert.equal(call("write", "docs/specs/proj-123-legacy/proj-123-legacy.plan.md"), undefined);
  });

  it("no research file (Quick Flow) -> passes", () => {
    assert.equal(call("write", "docs/specs/proj-123-quick/proj-123-quick.plan.md"), undefined);
  });

  it("*.research.md, *.plan-review.md, code and paths outside docs/specs/ -> pass", () => {
    assert.equal(call("write", "docs/specs/proj-123-open/proj-123-open.research.md"), undefined);
    assert.equal(call("write", "docs/specs/proj-123-open/proj-123-open.plan-review.md"), undefined);
    assert.equal(call("edit", "src/index.js"), undefined);
    assert.equal(call("write", "notes/proj-123-open.plan.md"), undefined);
    assert.equal(call("write", "docs/proj-123-open.plan.md"), undefined);
  });

  it("raw '..' in the path -> not guarded", () => {
    assert.equal(call("write", "docs/specs/x/../proj-123-open/proj-123-open.plan.md"), undefined);
  });

  it("read and bash are not handled", () => {
    assert.equal(handler({ toolName: "read", input: { path: "docs/specs/proj-123-open/proj-123-open.plan.md" } }, { cwd: root }), undefined);
    assert.equal(handler({ toolName: "bash", input: { command: "echo x > docs/specs/proj-123-open/proj-123-open.plan.md" } }, { cwd: root }), undefined);
  });

  it("flat docs/specs/proj-123.plan.md with open docs/specs/proj-123.research.md -> blocked", () => {
    assertBlocked(call("write", "docs/specs/proj-123.plan.md"), "docs/specs/proj-123.research.md", "Approve research");
  });

  it("flat plan with only open docs/specs/proj-1230.research.md -> passes", () => {
    const flatRoot = project({ "docs/specs/proj-1230.research.md": OPEN_TEXT });
    const flat = handlerFor({ root: flatRoot, home: os.homedir(), platform: process.platform });
    assert.equal(flat({ toolName: "write", input: { path: "docs/specs/proj-123.plan.md" } }, { cwd: flatRoot }), undefined);
  });

  it("a plan under a symlinked task folder: the link is followed", (t) => {
    const specs = path.join(root, "docs", "specs");
    const outside = tmpDir("research-gate-outside");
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
    assertBlocked(
      call("write", "docs/specs/proj-123-link/proj-123-link.plan.md"),
      "docs/specs/proj-123-open/proj-123-open.research.md",
      "Approve research",
    );
    // A link whose real folder is outside the project is not a guarded plan.
    assert.equal(call("write", "docs/specs/proj-123-out/proj-123-out.plan.md"), undefined);
  });

  it("a reader that throws -> blocked with the reason", () => {
    const throwing = handlerFor({
      root,
      home: os.homedir(),
      platform: process.platform,
      readResearchGate: () => {
        throw new Error("boom");
      },
    });
    const answer = throwing({ toolName: "write", input: { path: "docs/specs/proj-123-quick/proj-123-quick.plan.md" } }, { cwd: root });
    assert.ok(answer && answer.block === true);
    assert.ok(answer.reason.includes("could not be checked"));
    assert.ok(answer.reason.includes("boom"));
    assert.ok(answer.reason.includes(PERSON_OVERRIDE_TEXT));
  });

  it("the default export registers a tool_call handler", () => {
    const pi = fakePi();
    eversisResearchGate(pi);
    assert.equal(typeof pi.handlers.get("tool_call"), "function");
  });
});

describe("tool_call handler (win32 paths, injected platform and stub reader)", () => {
  const STUB_GATE = "Approve research (stub gate text)";
  const ROOT = "C:\\work\\proj";

  function stubHandler() {
    const calls = [];
    const handler = handlerFor({
      root: ROOT,
      home: "C:\\Users\\me",
      platform: "win32",
      readResearchGate: (root, planPath) => {
        calls.push({ root, planPath });
        return {
          state: "open",
          researchPath: "docs/specs/proj-123-x/proj-123-x.research.md",
          gateText: STUB_GATE,
          source: "human-gates",
          selfAttested: true,
          reason: "",
        };
      },
    });
    return { handler, calls };
  }

  const cases = [
    ["backslash path", "C:\\work\\proj\\docs\\specs\\proj-123-x\\proj-123-x.plan.md", "C:\\work\\proj\\docs\\specs\\proj-123-x\\proj-123-x.plan.md"],
    ["Git Bash /c/ drive path", "/c/work/proj/docs/specs/proj-123-x/proj-123-x.plan.md", "C:\\work\\proj\\docs\\specs\\proj-123-x\\proj-123-x.plan.md"],
    ["upper-case DOCS\\SPECS folder", "C:\\work\\proj\\DOCS\\SPECS\\proj-123-x\\proj-123-x.plan.md", "C:\\work\\proj\\DOCS\\SPECS\\proj-123-x\\proj-123-x.plan.md"],
    ["flat plan", "C:\\work\\proj\\docs\\specs\\proj-123.plan.md", "C:\\work\\proj\\docs\\specs\\proj-123.plan.md"],
    ["relative path against ctx.cwd", "docs\\specs\\proj-123-x\\proj-123-x.plan.md", "C:\\work\\proj\\docs\\specs\\proj-123-x\\proj-123-x.plan.md"],
  ];

  for (const [label, input, expected] of cases) {
    it(`${label} -> stub called with the normalised plan path, blocked with its gate text`, () => {
      const { handler, calls } = stubHandler();
      const answer = handler({ toolName: "write", input: { path: input } }, { cwd: ROOT });
      assert.deepEqual(calls, [{ root: ROOT, planPath: expected }]);
      assert.ok(answer && answer.block === true);
      assert.ok(answer.reason.includes(STUB_GATE));
    });
  }

  it("a non-plan win32 path does not call the stub", () => {
    const { handler, calls } = stubHandler();
    assert.equal(handler({ toolName: "write", input: { path: "C:\\work\\proj\\src\\index.ts" } }, { cwd: ROOT }), undefined);
    assert.equal(handler({ toolName: "edit", input: { path: "C:\\work\\proj\\docs\\specs\\proj-123-x\\proj-123-x.research.md" } }, { cwd: ROOT }), undefined);
    assert.equal(handler({ toolName: "write", input: { path: "D:\\other\\docs\\specs\\proj-123-x\\proj-123-x.plan.md" } }, { cwd: ROOT }), undefined);
    assert.deepEqual(calls, []);
  });

  it("an upper-case .PLAN.md suffix on win32 is not guarded (suffix stays case-sensitive, like the reader)", () => {
    const { handler, calls } = stubHandler();
    assert.equal(handler({ toolName: "write", input: { path: "C:\\work\\proj\\docs\\specs\\proj-123-x\\proj-123-x.PLAN.md" } }, { cwd: ROOT }), undefined);
    assert.equal(handler({ toolName: "write", input: { path: "C:\\work\\proj\\DOCS\\SPECS\\proj-123.Plan.md" } }, { cwd: ROOT }), undefined);
    assert.deepEqual(calls, []);
  });
});
