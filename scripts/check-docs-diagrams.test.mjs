import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  findMermaidFences,
  listMarkdownFiles,
  scanDocsSite,
} from "./check-docs-diagrams.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const script = path.join(__dirname, "check-docs-diagrams.mjs");

test("reports a backtick mermaid fence with its line", () => {
  const text = "# Title\n\n```mermaid\nflowchart TD\n  A --> B\n```\n";
  assert.deepEqual(findMermaidFences(text), [3]);
});

test("reports a tilde mermaid fence", () => {
  assert.deepEqual(findMermaidFences("~~~mermaid\nA-->B\n~~~\n"), [1]);
});

test("reports mermaid with extra info string, any case, CRLF", () => {
  const text = "intro\r\n``` Mermaid title=\"x\"\r\nA-->B\r\n```\r\n";
  assert.deepEqual(findMermaidFences(text), [2]);
  assert.deepEqual(findMermaidFences("```mermaid{.class}\nA\n```\n"), [1]);
});

test("ignores other languages and similar names", () => {
  const text = "```bash\necho mermaid\n```\n\n```mermaidjs\nx\n```\n\n```\nmermaid\n```\n";
  assert.deepEqual(findMermaidFences(text), []);
});

test("ignores a mermaid example inside a longer fence", () => {
  const text = "````md\n```mermaid\nA-->B\n```\n````\n\n```mermaid\nC\n```\n";
  assert.deepEqual(findMermaidFences(text), [7]);
});

test("ignores a mermaid example inside a tilde fence", () => {
  const text = "~~~md\n```mermaid\nA\n```\n~~~\n";
  assert.deepEqual(findMermaidFences(text), []);
});

test("a closing fence with text after it does not close the block", () => {
  const text = "```text\n``` not a close\n```mermaid\n```\n";
  assert.deepEqual(findMermaidFences(text), []);
});

test("reports a fence inside a blockquote", () => {
  assert.deepEqual(findMermaidFences("> Note\n>\n> ```mermaid\n> A\n> ```\n"), [3]);
  assert.deepEqual(findMermaidFences(">> ```mermaid\n>> A\n>> ```\n"), [1]);
  assert.deepEqual(findMermaidFences("> ```md\n> ```mermaid\n> ```\n"), []);
});

test("a quoted fence shown inside a code block does not close it", () => {
  const text = "```md\n> ```\n```\n```mermaid\nA\n```\n";
  assert.deepEqual(findMermaidFences(text), [4]);
  const quoted = "> ```md\n> > ```\n> ```\n> ```mermaid\n> A\n> ```\n";
  assert.deepEqual(findMermaidFences(quoted), [4]);
});

test("reports an indented fence in a list item", () => {
  const text = "1. Step\n\n   ```mermaid\n   A-->B\n   ```\n";
  assert.deepEqual(findMermaidFences(text), [3]);
});

test("inline code with backticks is not a fence", () => {
  assert.deepEqual(findMermaidFences("Use ```mermaid``` never.\n"), []);
  assert.deepEqual(findMermaidFences("```mermaid `x`\nA\n```\n"), []);
});

test("an unclosed fence hides later fences", () => {
  assert.deepEqual(findMermaidFences("```js\ncode\n```mermaid\n"), []);
});

test("scanDocsSite names files under the three folders and skips others", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "docs-diagrams-"));
  try {
    const write = (rel, body) => {
      const full = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, body);
    };
    write("website/docs/a.md", "ok\n");
    write("website/docs/sub/b.mdx", "x\n\n```mermaid\nA\n```\n");
    write("website/blog/c.md", "```mermaid\nA\n```\n");
    write("website/src/pages/d.md", "no\n");
    write("website/src/components/X/readme.txt", "```mermaid\n");
    write("website/docs/node_modules/e.md", "```mermaid\n");
    write("website/other/f.md", "```mermaid\n");
    assert.deepEqual(scanDocsSite(tmp), [
      { file: "website/docs/sub/b.mdx", line: 3 },
      { file: "website/blog/c.md", line: 1 },
    ]);
    assert.equal(listMarkdownFiles(path.join(tmp, "missing")).length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("the current docs site has no mermaid fence", () => {
  assert.deepEqual(scanDocsSite(repoRoot), []);
});

test("the CLI runs when started through a symlinked path", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "docs-diagrams-link-"));
  try {
    const link = path.join(tmp, "check-docs-diagrams.mjs");
    fs.symlinkSync(script, link);
    const run = spawnSync(process.execPath, [link], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /docs diagrams check: OK/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("the CLI exits 1 and names file, line and PeleDiagram on a fence", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "docs-diagrams-cli-"));
  try {
    const page = path.join(tmp, "website/blog/post.md");
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(page, "# Post\n\n```mermaid\nA-->B\n```\n");
    const run = spawnSync(process.execPath, [script, "--root", tmp], {
      encoding: "utf8",
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /website\/blog\/post\.md:3/);
    assert.match(run.stderr, /website\/src\/components\/PeleDiagram/);
    assert.match(run.stderr, /<PeleDiagram id=/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("the CLI exits 2 when --root has no folder", () => {
  const run = spawnSync(process.execPath, [script, "--root"], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /--root needs a folder/);
});

test("the CLI exits 2 when the --root folder does not exist", () => {
  const missing = path.join(os.tmpdir(), "docs-diagrams-missing-" + process.pid);
  const run = spawnSync(process.execPath, [script, "--root", missing], {
    encoding: "utf8",
  });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /--root folder not found/);
});

test("the CLI exits 0 on the current tree", () => {
  const run = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /docs diagrams check: OK/);
});
