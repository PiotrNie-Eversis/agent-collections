#!/usr/bin/env node
/**
 * Fail when a docs site Markdown file contains a raw mermaid code fence.
 *
 * The docs site has no Mermaid theme: every diagram is drawn with Pele through
 * the PeleDiagram component. A ```mermaid fence would render as a plain code
 * block while the build still passes, so the site build runs this check
 * (website/package.json "prebuild", after the generated pages are written).
 *
 * Usage:
 *   node scripts/check-docs-diagrams.mjs                # npm run website:diagrams:check
 *   node scripts/check-docs-diagrams.mjs --root <dir>   # scan another tree (tests)
 *
 * Exit codes: 0 = no mermaid fence, 1 = at least one found (each as path:line),
 *             2 = bad usage (--root without a folder, or a folder that does not exist).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(__dirname, "..");

/** Folders scanned, relative to the repository root. */
export const SCAN_DIRS = ["website/docs", "website/blog", "website/src"];

const MARKDOWN_EXT = new Set([".md", ".mdx"]);
const SKIP_DIRS = new Set(["node_modules", "build", ".docusaurus"]);

/**
 * Find the opening lines of mermaid fenced code blocks in Markdown text.
 *
 * Follows the CommonMark fence rules that matter here: a fence is three or
 * more backticks or tildes; a block closes only with the same character, at
 * least as long, and nothing after it. Fences inside an open block (for
 * example a mermaid example shown inside a longer fence) are not reported.
 * Leading indentation is allowed, so fences in list items are found too,
 * and blockquote markers (`>`) are removed first, so quoted fences count.
 * Inside an open block only as many markers as the opening fence had are
 * removed, so a quoted fence shown as text inside a code block does not close it.
 *
 * On purpose the check reports more than CommonMark would render as a fence:
 * a fence indented four or more spaces outside a list (an indented code block
 * in CommonMark) and a mermaid fence line inside an MDX template literal are
 * reported too. A guard should rather stop a build than miss a diagram, so do
 * not narrow this without a reason.
 *
 * @param {string} text Markdown or MDX source.
 * @returns {number[]} 1-based line numbers of mermaid opening fences.
 */
export function findMermaidFences(text) {
  const lines = text.split(/\r?\n/);
  const hits = [];
  /** @type {{ char: string, length: number, depth: number } | null} */
  let open = null;
  for (let i = 0; i < lines.length; i += 1) {
    const { line, depth } = stripQuoteMarkers(
      lines[i],
      open ? open.depth : Infinity,
    );
    const match = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) continue;
    const fence = match[1];
    const rest = match[2];
    if (open) {
      if (
        fence[0] === open.char &&
        fence.length >= open.length &&
        rest.trim() === ""
      ) {
        open = null;
      }
      continue;
    }
    // A backtick fence's info string may not contain a backtick (inline code).
    if (fence[0] === "`" && rest.includes("`")) continue;
    open = { char: fence[0], length: fence.length, depth };
    const lang = rest.trim().split(/[\s{]/)[0].toLowerCase();
    if (lang === "mermaid") hits.push(i + 1);
  }
  return hits;
}

/**
 * Remove leading blockquote markers (`>`, with optional spaces) from a line.
 *
 * @param {string} line One line of Markdown.
 * @param {number} max Most markers to remove (Infinity = all).
 * @returns {{ line: string, depth: number }} The rest of the line and how many
 *   markers were removed.
 */
function stripQuoteMarkers(line, max) {
  let rest = line;
  let depth = 0;
  while (depth < max) {
    const match = /^\s*>/.exec(rest);
    if (!match) break;
    rest = rest.slice(match[0].length);
    depth += 1;
  }
  return { line: rest, depth };
}

/**
 * List Markdown files under a folder, skipping build output and dependencies.
 *
 * @param {string} dir Absolute folder path.
 * @returns {string[]} Absolute file paths, sorted.
 */
export function listMarkdownFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...listMarkdownFiles(full));
    } else if (entry.isFile() && MARKDOWN_EXT.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out.sort();
}

/**
 * Scan the docs site folders for mermaid fences.
 *
 * @param {string} repoRoot Repository root.
 * @returns {{ file: string, line: number }[]} Repo-relative file and line.
 */
export function scanDocsSite(repoRoot) {
  const found = [];
  for (const rel of SCAN_DIRS) {
    for (const file of listMarkdownFiles(path.join(repoRoot, rel))) {
      const text = fs.readFileSync(file, "utf8");
      for (const line of findMermaidFences(text)) {
        found.push({
          file: path.relative(repoRoot, file).split(path.sep).join("/"),
          line,
        });
      }
    }
  }
  return found;
}

const HINT = `Every diagram on the docs site is drawn with Pele.
Use the component website/src/components/PeleDiagram instead of a mermaid fence:

  import PeleDiagram from '@site/src/components/PeleDiagram';

  export const myFlow = \`flowchart TD
    A[Start] --> B[End]\`;

  <PeleDiagram id="my-flow" source={myFlow} label="Plain-language description for screen readers" />

The site parses .md and .mdx files as MDX, so the import and component work in both.
If the page is generated by "npm run sync:website-docs", fix its source under .ai/ instead.`;

/**
 * Run the check and print the result.
 *
 * @param {string[]} args Command-line arguments (`--root <dir>` is optional).
 * @returns {number} Exit code: 0 = no fence, 1 = fence found, 2 = bad usage.
 */
function main(args) {
  let root = defaultRoot;
  const rootIndex = args.indexOf("--root");
  if (rootIndex !== -1) {
    if (!args[rootIndex + 1]) {
      console.error("docs diagrams check: --root needs a folder");
      return 2;
    }
    root = path.resolve(args[rootIndex + 1]);
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      console.error(`docs diagrams check: --root folder not found: ${root}`);
      return 2;
    }
  }
  const found = scanDocsSite(root);
  if (found.length === 0) {
    console.log(
      `docs diagrams check: OK (no mermaid fence in ${SCAN_DIRS.join(", ")})`,
    );
    return 0;
  }
  console.error("docs diagrams check: mermaid code fence found:");
  for (const { file, line } of found) console.error(`  ${file}:${line}`);
  console.error("");
  console.error(HINT);
  return 1;
}

// Compare real paths: Node reports import.meta.url as the real path, while
// argv[1] keeps a symlinked path as typed (for example /tmp on macOS).
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) ===
    fs.realpathSync(fileURLToPath(import.meta.url))
) {
  process.exitCode = main(process.argv.slice(2));
}
