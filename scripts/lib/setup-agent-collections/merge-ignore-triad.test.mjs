/**
 * Tests for merge-ignore-triad.mjs and the shared-section drift
 * check across the four framework ignore files.
 *
 * The merge script runs as a child process against temp target folders, with
 * --home pointing at the repository root, so the framework lines always come
 * from the real root files (.cursorignore, .claudeignore, .opencodeignore,
 * .piignore) and are never hard-coded here, except the class list that the
 * drift test checks is present.
 *
 * Covers: first install with Pi, the person's lines surviving a re-run,
 * an upgrade of an older framework block, negation order, the exact
 * re-allow rule and its per-file scope, a narrow re-allow that is
 * not special, an on-purpose secret re-allow, deselected agents leaving their
 * file alone, and the identical "secrets / build" section.
 *
 * Run (from the repository root):
 *   node --test scripts/lib/setup-agent-collections/merge-ignore-triad.test.mjs
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const SCRIPT = path.join(__dirname, 'merge-ignore-triad.mjs');
const MARKER_BEGIN = '# agent-collections framework [begin]';
const MARKER_END = '# agent-collections framework [end]';
const SHARED_HEADING = '# --- Agent Collections: secrets / build ---';
const IGNORE_FILES = ['.cursorignore', '.claudeignore', '.opencodeignore', '.piignore'];

/** Every class the shared section must hold (plan Technical Context → Additional Context). */
const REQUIRED_SHARED = [
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'composer.lock',
  'Gemfile.lock', 'poetry.lock', 'Cargo.lock', 'go.sum',
  'node_modules/', 'dist/', 'build/', '.next/', 'coverage/', 'out/', 'target/', '.turbo/', '.cache/',
  '*.log', 'logs/',
  '*.mp4', '*.mov', '*.mp3', '*.pdf',
  '*.zip', '*.tar', '*.gz', '*.tgz', '*.7z', '*.rar',
  '*.map', '*.min.js', '*.min.css',
  '.env', '.env.*', '!.env.example', '.env.local', '*.secret', '*.pem', '*.key', '*.p12', '*.pfx', 'id_rsa*',
];

/** Image classes are not in the shared list: images stay readable in every agent. */
const IMAGE_CLASSES = ['*.png', '*.jpg', '*.jpeg', '*.gif', '*.webp', '*.ico'];

const tmpDirs = [];
function mkTmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-ignore-triad-test-'));
  tmpDirs.push(dir);
  return dir;
}
after(() => {
  for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function merge(target, agents) {
  const result = spawnSync(
    process.execPath,
    [SCRIPT, '--home', REPO_ROOT, '--target', target, '--agents', agents],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `merge failed: ${result.stderr}`);
  return result;
}

function read(target, name) {
  return fs.readFileSync(path.join(target, name), 'utf8');
}

/** Lines inside the framework block (markers excluded). */
function blockLines(text) {
  const lines = text.split(/\r?\n/);
  const begin = lines.indexOf(MARKER_BEGIN);
  const end = lines.indexOf(MARKER_END);
  assert.ok(begin !== -1 && end > begin, 'framework block present');
  return lines.slice(begin + 1, end);
}

/** Lines before the framework block (the person's own lines). */
function ownPart(text) {
  return text.split(MARKER_BEGIN)[0];
}

/** Non-comment lines of a framework root file. */
function frameworkLines(name) {
  return fs
    .readFileSync(path.join(REPO_ROOT, name), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l && !l.startsWith('#'));
}

/** Lines between the shared heading and the next "# ---" heading (comments kept). */
function sharedSection(name) {
  const lines = fs.readFileSync(path.join(REPO_ROOT, name), 'utf8').split(/\r?\n/);
  const start = lines.indexOf(SHARED_HEADING);
  assert.notEqual(start, -1, `${name}: heading "${SHARED_HEADING}" not found`);
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('# ---')) break;
    out.push(lines[i]);
  }
  return out;
}

/** Lines of the "other-tool packaging" section. */
function packagingSection(name) {
  const text = fs.readFileSync(path.join(REPO_ROOT, name), 'utf8');
  const part = text.split('# --- Agent Collections: other-tool packaging ---')[1];
  assert.ok(part !== undefined, `${name}: packaging heading not found`);
  return part.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

test('first install with --agents pi writes .piignore with the shared list and the Pi packaging lines', () => {
  const target = mkTmp();
  merge(target, 'pi');
  const text = read(target, '.piignore');
  assert.ok(text.startsWith(MARKER_BEGIN), 'block is the whole new file');
  assert.deepEqual(blockLines(text), frameworkLines('.piignore'));
  for (const line of ['.env', '.env.*', '!.env.example', 'package-lock.json', '*.pdf', '.cursor/', 'adapters/opencode/']) {
    assert.ok(blockLines(text).includes(line), `block holds ${line}`);
  }
  assert.ok(!blockLines(text).includes('CLAUDE.md'), 'no CLAUDE.md in .piignore');
  assert.ok(!fs.existsSync(path.join(target, '.cursorignore')), 'other agents not touched');
});

test("the person's lines outside the block survive a re-run", () => {
  const target = mkTmp();
  const own = '# my project\nsecrets/\n*.sqlite\n';
  fs.writeFileSync(path.join(target, '.piignore'), own);
  merge(target, 'pi');
  merge(target, 'pi');
  const text = read(target, '.piignore');
  assert.equal(ownPart(text), `${own}\n`);
  assert.equal(text.split(MARKER_BEGIN).length, 2, 'exactly one framework block');
});

test("upgrade: an older, shorter block is rebuilt from the current list; the person's lines stay", () => {
  const target = mkTmp();
  const own = 'my-own-dir/\n';
  const old = `${own}\n${MARKER_BEGIN}\nnode_modules/\n.env\n${MARKER_END}\n`;
  fs.writeFileSync(path.join(target, '.piignore'), old);
  merge(target, 'pi');
  const text = read(target, '.piignore');
  assert.equal(ownPart(text), `${own}\n`);
  assert.deepEqual(blockLines(text), frameworkLines('.piignore'));
});

test('negation order: a person\'s "!.env.example" without ".env.*" still gets ".env.*" then "!.env.example" in the block', () => {
  const target = mkTmp();
  fs.writeFileSync(path.join(target, '.piignore'), '!.env.example\n');
  merge(target, 'pi');
  const block = blockLines(read(target, '.piignore'));
  const envStar = block.indexOf('.env.*');
  assert.notEqual(envStar, -1, '.env.* in block');
  assert.equal(block[envStar + 1], '!.env.example');
});

test('exact re-allow: "!package-lock.json" and "!*.pdf" drop those lines from the block in every file, also after a second re-run', () => {
  const target = mkTmp();
  const own = '!package-lock.json\n!*.pdf\n';
  for (const name of ['.piignore', '.cursorignore', '.claudeignore']) {
    fs.writeFileSync(path.join(target, name), own);
  }
  for (let run = 0; run < 2; run++) {
    merge(target, 'cursor,claude,pi');
    for (const name of ['.piignore', '.cursorignore', '.claudeignore']) {
      const text = read(target, name);
      const block = blockLines(text);
      assert.ok(!block.includes('package-lock.json'), `${name} run ${run + 1}: package-lock.json dropped`);
      assert.ok(!block.includes('*.pdf'), `${name} run ${run + 1}: *.pdf dropped`);
      assert.ok(block.includes('yarn.lock'), `${name} run ${run + 1}: other lockfiles kept`);
      assert.ok(block.includes('*.zip'), `${name} run ${run + 1}: other media kept`);
      assert.equal(ownPart(text), `${own}\n`, `${name} run ${run + 1}: own lines unchanged`);
    }
  }
});

test('narrow re-allow is not special: "!docs/specs/**/*.pdf" leaves "*.pdf" in the block', () => {
  const target = mkTmp();
  fs.writeFileSync(path.join(target, '.piignore'), '!docs/specs/**/*.pdf\n');
  merge(target, 'pi');
  assert.ok(blockLines(read(target, '.piignore')).includes('*.pdf'));
});

test('re-allow works per file: "!*.pdf" in .piignore only changes the .piignore block', () => {
  const target = mkTmp();
  fs.writeFileSync(path.join(target, '.piignore'), '!*.pdf\n');
  merge(target, 'cursor,claude,pi');
  assert.ok(!blockLines(read(target, '.piignore')).includes('*.pdf'), '.piignore drops *.pdf');
  assert.ok(blockLines(read(target, '.cursorignore')).includes('*.pdf'), '.cursorignore keeps *.pdf');
  assert.ok(blockLines(read(target, '.claudeignore')).includes('*.pdf'), '.claudeignore keeps *.pdf');
});

test('secret re-allow on purpose: a person\'s "!.env" drops ".env" from the block', () => {
  const target = mkTmp();
  fs.writeFileSync(path.join(target, '.piignore'), '!.env\n');
  merge(target, 'pi');
  const block = blockLines(read(target, '.piignore'));
  assert.ok(!block.includes('.env'), '.env dropped (the person\'s choice is honoured)');
  assert.ok(block.includes('.env.*'), '.env.* kept (only the exact line is dropped)');
});

test('--agents cursor,claude leaves an existing .piignore byte-identical', () => {
  const target = mkTmp();
  merge(target, 'pi');
  fs.appendFileSync(path.join(target, '.piignore'), 'trailing-own-line\n');
  const before = fs.readFileSync(path.join(target, '.piignore'));
  merge(target, 'cursor,claude');
  assert.ok(before.equals(fs.readFileSync(path.join(target, '.piignore'))));
  assert.ok(fs.existsSync(path.join(target, '.cursorignore')));
  assert.ok(fs.existsSync(path.join(target, '.claudeignore')));
});

test('drift: the "secrets / build" section is identical in all four root ignore files', () => {
  const reference = sharedSection(IGNORE_FILES[0]);
  for (const name of IGNORE_FILES.slice(1)) {
    const section = sharedSection(name);
    const len = Math.max(reference.length, section.length);
    for (let i = 0; i < len; i++) {
      assert.equal(
        section[i],
        reference[i],
        `${name} differs from ${IGNORE_FILES[0]} in the shared section at line ${i + 1} of the section: ` +
          `${JSON.stringify(section[i])} vs ${JSON.stringify(reference[i])}`,
      );
    }
  }
  const entries = reference.map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  for (const entry of REQUIRED_SHARED) {
    assert.ok(entries.includes(entry), `shared section lacks ${entry}`);
  }
  assert.equal(entries[entries.indexOf('.env.*') + 1], '!.env.example', '!.env.example directly after .env.*');
  assert.ok(!entries.includes('vendor/'), 'no vendor/ line');
  for (const image of IMAGE_CLASSES) {
    assert.ok(!entries.includes(image), `no image class ${image} in the shared section`);
  }
  assert.ok(!packagingSection('.piignore').includes('CLAUDE.md'), '.piignore has no CLAUDE.md');
  for (const line of ['.cursor/', 'adapters/opencode/', 'opencode.json', 'opencode.jsonc']) {
    assert.ok(packagingSection('.piignore').includes(line), `.piignore packaging has ${line}`);
  }
  for (const name of ['.cursorignore', '.claudeignore', '.opencodeignore']) {
    assert.ok(packagingSection(name).includes('.pi/'), `${name} packaging has .pi/`);
  }
});
