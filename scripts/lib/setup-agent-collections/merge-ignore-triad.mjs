#!/usr/bin/env node
/**
 * Merge framework ignore triad classes into consumer files without wiping consumer entries.
 *
 * Four files, one per agent selected with --agents (.piignore is the fourth, for Pi):
 *   cursor   -> .cursorignore
 *   claude   -> .claudeignore
 *   opencode -> .opencodeignore
 *   pi       -> .piignore  (read only by the generated Pi extension
 *                           .pi/extensions/eversis-file-exclusions.ts)
 * A file whose agent is not selected is never touched.
 *
 * The framework lines live in one "# agent-collections framework [begin]" /
 * "[end]" block at the end of each file. Every run strips the old block and
 * rebuilds it from the current framework file, so an upgrade refreshes the
 * list while the person's own lines (everything outside the block) stay as
 * they are.
 *
 * Merge rule for each framework line L, in source order (exact re-allow rule):
 *   L is a positive line (no "!"):
 *     skip L when the person's own lines contain L           (de-duplication)
 *     skip L when the person's own lines contain "!" + L     (exact re-allow wins)
 *   L is a negation line ("!x"):
 *     always write L into the block (keeps "!.env.example" after ".env.*")
 * Gitignore uses "last match wins" and the block comes last, so without the
 * second skip a person's "!package-lock.json" above the block could never win.
 * Only the exact negation of a framework line counts; a narrower re-allow
 * (for example a single-folder "!docs/specs/*.png" against "*.png") does not
 * drop the line. The rule works per file: a re-allow in .piignore changes only Pi.
 */
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = { home: null, target: null, agents: 'cursor' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--home') out.home = argv[++i];
    else if (argv[i] === '--target') out.target = argv[++i];
    else if (argv[i] === '--agents') out.agents = argv[++i];
  }
  return out;
}

const { home, target, agents } = parseArgs(process.argv.slice(2));
if (!home || !target) {
  console.error('Usage: merge-ignore-triad.mjs --home <fw> --target <dir> [--agents csv]');
  process.exit(1);
}

const agentSet = new Set(agents.split(',').map((s) => s.trim()).filter(Boolean));

const FILES = [];
if (agentSet.has('cursor')) FILES.push({ name: '.cursorignore', src: path.join(home, '.cursorignore') });
if (agentSet.has('claude')) FILES.push({ name: '.claudeignore', src: path.join(home, '.claudeignore') });
if (agentSet.has('opencode')) FILES.push({ name: '.opencodeignore', src: path.join(home, '.opencodeignore') });
if (agentSet.has('pi')) FILES.push({ name: '.piignore', src: path.join(home, '.piignore') });

const MARKER_BEGIN = '# agent-collections framework [begin]';
const MARKER_END = '# agent-collections framework [end]';

function stripBlock(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let skip = false;
  for (const line of lines) {
    if (line.trim() === MARKER_BEGIN) {
      skip = true;
      continue;
    }
    if (line.trim() === MARKER_END) {
      skip = false;
      continue;
    }
    if (!skip) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}

function frameworkLines(srcPath) {
  if (!fs.existsSync(srcPath)) return [];
  return fs
    .readFileSync(srcPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l && !l.startsWith('#'));
}

for (const file of FILES) {
  const dst = path.join(target, file.name);
  const fwLines = frameworkLines(file.src);
  let existing = fs.existsSync(dst) ? fs.readFileSync(dst, 'utf8') : '';
  existing = stripBlock(existing);

  const existingSet = new Set(
    existing
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#')),
  );

  // The person's lines are every line outside the framework block, including
  // the area-scope block that apply-area-ignore.mjs writes before this merge
  // runs. Area profiles hold no "!" lines today, so they never trigger the
  // re-allow skip below; if one ever does, it drops that framework line too.
  const missing = fwLines.filter((l) => {
    const line = l.trim();
    if (line.startsWith('!')) return true;
    return !existingSet.has(line) && !existingSet.has(`!${line}`);
  });
  const block = [MARKER_BEGIN, ...missing, MARKER_END].join('\n');

  const next = existing
    ? `${existing.trimEnd()}\n\n${block}\n`
    : `${block}\n`;
  fs.writeFileSync(dst, next);
  console.log(`[ignore-triad] updated ${file.name} (+${missing.length} framework lines)`);
}
