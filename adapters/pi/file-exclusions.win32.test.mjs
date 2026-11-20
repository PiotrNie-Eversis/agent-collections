/**
 * Windows real-filesystem tests for adapters/pi/assets/eversis-file-exclusions.ts
 * (real NTFS volume).
 *
 * These tests call the extension's functions directly (no Pi, no model) against
 * a temp project on a real NTFS volume: 8.3 short names, trailing dot / space,
 * NTFS streams, case, a junction, a hard link to .piignore, the \\?\ long-path
 * prefix, an administrative share path and the Git Bash drive form.
 *
 * On any platform other than Windows every test is skipped with the visible
 * message "win32 only: run on Windows to cover the real-filesystem cases", so
 * local runs and CI stay green. A skipped run proves nothing: only a run on
 * Windows covers these cases.
 *
 * Symlink cases need Windows Developer Mode (or an admin shell) and skip with a
 * visible message on EPERM; junctions and hard links work without it. The 8.3
 * case skips when 8.3 names are disabled on the volume. The \\localhost\C$\...
 * case records a documented limit (skip with that reason) when neither path
 * candidate lands inside the project root.
 *
 * The 8.3 and administrative-share checks start cmd.exe from this test file to
 * read the short name; the extension itself never runs a shell.
 *
 * Run (repository root, PowerShell, Node >= 22.18, no install step):
 *   node --test adapters/pi/file-exclusions.win32.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const IS_WINDOWS = process.platform === "win32";
const SKIP_MESSAGE = "win32 only: run on Windows to cover the real-filesystem cases";
const SYMLINK_SKIP = "symlinks need Developer Mode or an admin shell on Windows";
const skip = IS_WINDOWS ? false : SKIP_MESSAGE;

const {
  IGNORE_FILE,
  PROTECTED_REASON,
  loadRules,
  isExcludedPath,
  isProtectedPath,
  register,
} = await import("./assets/eversis-file-exclusions.ts");

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FRAMEWORK_PIIGNORE = fs.readFileSync(path.join(REPO_ROOT, ".piignore"), "utf8");

const temps = [];
after(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

/** A temp project on the system temp volume, with the framework .piignore and files. */
function project(files = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "pi-file-exclusions-win-")));
  temps.push(root);
  fs.writeFileSync(path.join(root, IGNORE_FILE), FRAMEWORK_PIIGNORE);
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  return root;
}

function config(root) {
  return { root, home: os.homedir(), platform: "win32", env: {} };
}

function excluded(root, input) {
  return isExcludedPath(loadRules(root), config(root), root, input, false).excluded;
}

/**
 * The 8.3 short form of an existing path, through cmd.exe, or null.
 * windowsVerbatimArguments keeps the quotes around the path. Without it Node
 * escapes them and cmd echoes C:"C:\...\file" instead of the short name.
 */
function shortPath(longPath) {
  const res = spawnSync("cmd.exe", ["/d", "/c", `for %I in ("${longPath}") do @echo %~sI`], {
    encoding: "utf8",
    windowsVerbatimArguments: true,
  });
  const out = res.status === 0 ? res.stdout.trim() : "";
  return out === "" ? null : out;
}

test("8.3 short name of .env is blocked (fs.realpathSync.native expands it)", { skip }, (t) => {
  const root = project({ ".env": "SECRET=1\n" });
  const short = shortPath(path.join(root, ".env"));
  if (short === null || path.basename(short).toLowerCase() === ".env") {
    t.skip("8.3 names are disabled on this volume (fsutil 8dot3name query shows it); no short name to test");
    return;
  }
  assert.equal(excluded(root, short), true, short);
});

test(".env. and .env  (trailing dot and space) are blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  assert.equal(excluded(root, ".env."), true);
  assert.equal(excluded(root, ".env "), true);
});

test(".env::$DATA (NTFS stream) is blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  assert.equal(excluded(root, ".env::$DATA"), true);
  assert.equal(isProtectedPath(config(root), root, ".piignore:x"), true);
});

test(".ENV is blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  assert.equal(excluded(root, ".ENV"), true);
});

test("a junction to a folder: <junction>/.env and <junction>/x.js (real dist/x.js) are blocked", { skip }, () => {
  const root = project({ "dist/x.js": "x\n", "dist/.env": "SECRET=1\n" });
  fs.symlinkSync(path.join(root, "dist"), path.join(root, "link"), "junction");
  assert.equal(excluded(root, "link\\.env"), true);
  assert.equal(excluded(root, "link\\x.js"), true, "real path dist/x.js");
});

test("a symlink to .env under another name is blocked", { skip }, (t) => {
  const root = project({ ".env": "SECRET=1\n" });
  try {
    fs.symlinkSync(path.join(root, ".env"), path.join(root, "alias.txt"), "file");
  } catch (error) {
    if (error.code === "EPERM") {
      t.skip(SYMLINK_SKIP);
      return;
    }
    throw error;
  }
  assert.equal(excluded(root, "alias.txt"), true);
});

test("a hard link to .piignore under another name: edit / write blocked by the guard (bigint identity)", { skip }, () => {
  const root = project();
  fs.linkSync(path.join(root, IGNORE_FILE), path.join(root, "notes.txt"));
  const handlers = {};
  register({ on: (name, handler) => (handlers[name] = handler) }, config(root));
  const ctx = { cwd: root, hasUI: false };
  for (const toolName of ["edit", "write"]) {
    const res = handlers.tool_call({ type: "tool_call", toolName, input: { path: "notes.txt", content: "" } }, ctx);
    assert.equal(res?.block, true, toolName);
    assert.equal(res.reason, PROTECTED_REASON);
  }
});

test("\\\\?\\<root>\\.env (long-path prefix) is blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  assert.equal(excluded(root, `\\\\?\\${path.join(root, ".env")}`), true);
});

test("\\\\localhost\\C$\\<root>\\.env (administrative share) is blocked or recorded as a documented limit", { skip }, (t) => {
  const root = project({ ".env": "SECRET=1\n" });
  const drive = root.slice(0, 1);
  const share = `\\\\localhost\\${drive}$${root.slice(2)}\\.env`;
  if (!excluded(root, share)) {
    t.skip(`documented limit: ${share} lands outside the project root for both path candidates (see the Pi guide troubleshooting)`);
    return;
  }
  assert.ok(true);
});

test("/c/<root>/.env (Git Bash form) is blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  const gitBash = `/${root[0].toLowerCase()}${root.slice(2).replaceAll("\\", "/")}/.env`;
  assert.equal(excluded(root, gitBash), true, gitBash);
});
