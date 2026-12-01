/**
 * Wording lock for the research gate in the orchestration skill and the
 * engineering-manager rule. Reads those two files and asserts the required
 * sentences and parentheses. It does not import the spec validator and it
 * does not start a host.
 *
 * Run: node --test scripts/research-gate-wording.test.mjs
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const skillPath = path.join(
  repoRoot,
  ".ai/skills/eversis-orchestrating-implementation/SKILL.md",
);
const rulePath = path.join(repoRoot, ".ai/rules/orchestration/engineering-manager.md");

const skill = fs.readFileSync(skillPath, "utf8");
const rule = fs.readFileSync(rulePath, "utf8");

const RESEARCH_END =
  "Under Next gate Awaiting approval before plan, a Research CREATE or DELTA turn ends after the research file.";

const FORM_BULLET = [
  "A form answer returned before the turn that declared the gate ends does not close the gate.",
  "An answer from the current environment's interactive-question mechanism that comes back before that declaring turn has ended is not the user's next message.",
  "An explicit answer in a later user turn, including an answer from that mechanism in that later turn, remains the acceptance signal in the acceptance-signal and clarifying-question bullets above.",
  "On a research CREATE or DELTA turn, that mechanism may ask an open research question.",
  "No option may approve the research or start the plan.",
];

const REQUEST_BULLET = [
  "A request to create a plan is not research approval.",
  "It does not close Awaiting approval before plan, and it does not authorize writing the plan or starting a plan review in that turn.",
];

const RULE_CREATE =
  "When Research is CREATE or DELTA, Next gate is Awaiting approval before plan and the turn ends after the research file.";

const RULE_FORM = [
  "A form answer returned before the turn that declared the gate ends does not close the gate.",
  "An explicit answer in a later user turn, including an answer from the interactive-question mechanism in that later turn, remains the acceptance signal.",
  "On a research CREATE or DELTA turn, a form may ask an open research question.",
  "No option may approve the research or start the plan.",
];

const RULE_REQUEST = "A request to create a plan is not research approval.";

const UNSCOPED_FORM =
  "A form answer returned before the turn ends does not close the gate.";

const SHORT_PAREN =
  "research file; plan, Technical Context, structure check and the one plan review";
const LONGER_PAREN = `${SHORT_PAREN} with its dispositions, Planning sequence steps 4–9`;
const OLD_PAREN = "research file; plan, structure check and plan review";

const FIRST_CHECK = "**Self-check before sending the first message:**";
const MID_CHECK = "**Self-check before treating a mid-thread gate as cleared:**";

function sectionFromHeading(text, heading) {
  const start = text.indexOf(heading);
  assert.ok(start >= 0, `heading not found: ${heading}`);
  const level = heading.match(/^#+/)[0].length;
  const rest = text.slice(start + heading.length);
  const next = new RegExp(`\\n#{1,${level}} `).exec(rest);
  const end = next ? start + heading.length + next.index : text.length;
  return text.slice(start, end);
}

function between(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  assert.ok(start >= 0, `section not found: ${startMarker}`);
  const end = text.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `section end not found after: ${startMarker}`);
  return text.slice(start, end);
}

function bulletContaining(text, marker) {
  const at = text.indexOf(marker);
  assert.ok(at >= 0, `bullet not found: ${marker}`);
  const start = text.lastIndexOf("\n", at) + 1;
  const lines = text.slice(start).split("\n");
  const kept = [lines[0]];
  for (let i = 1; i < lines.length; i += 1) {
    if (/^(?:- |\d+\. |#{1,6} )/.test(lines[i])) break;
    kept.push(lines[i]);
  }
  return kept.join("\n");
}

function numberedItem(section, n) {
  const match = new RegExp(`(?:^|\\n)${n}\\. `).exec(section);
  assert.ok(match, `numbered item ${n} was not found`);
  const start = match.index + (section[match.index] === "\n" ? 1 : 0);
  const lines = section.slice(start).split("\n");
  const kept = [lines[0]];
  for (let i = 1; i < lines.length; i += 1) {
    if (/^(?:\d+\. |- |#{1,6} |\*\*)/.test(lines[i])) break;
    kept.push(lines[i]);
  }
  return kept.join("\n");
}

function assertContiguousSentences(text, sentences, label) {
  const joined = sentences.join(" ");
  if (text.includes(joined)) return;
  const missing = sentences.find((sentence) => !text.includes(sentence));
  assert.ok(!missing, `${label} is missing this sentence: ${missing}`);
  assert.fail(`${label} sentences are not together in the required order`);
}

function assertShortParenthesis(text, label) {
  const at = text.indexOf(SHORT_PAREN);
  assert.ok(
    at >= 0,
    `${label} is missing the parenthesis that names the plan, Technical Context, the structure check, and the one plan review`,
  );
  const tail = text.slice(at + SHORT_PAREN.length);
  assert.ok(
    !tail.startsWith(" with its dispositions"),
    `${label} matched the longer gate-closing parenthesis, which does not satisfy this check`,
  );
  assert.ok(
    !text.includes(LONGER_PAREN),
    `${label} must not be satisfied by the longer gate-closing parenthesis`,
  );
}

test("research artifact ends the CREATE or DELTA turn after the research file", () => {
  const section = sectionFromHeading(skill, "#### Research artifact (same session)");
  const anchor = section.indexOf("the turn MUST end with an updated");
  assert.ok(anchor >= 0, "research artifact section lost the CREATE or DELTA sentence");
  assert.equal(
    section.includes("### Step 2"),
    false,
    "research artifact section ran into the next section",
  );
  const at = section.indexOf(RESEARCH_END);
  assert.ok(at >= 0, `research artifact section is missing this sentence: ${RESEARCH_END}`);
  assert.ok(
    at > anchor,
    "the research-gate end sentence is not after the existing CREATE or DELTA sentence",
  );
});

test("gate-closing form bullet limits a form answer to the declaring turn", () => {
  const section = sectionFromHeading(skill, "#### Gate-closing rule (hard)");
  assert.ok(
    section.includes("directly responds to that specific gate"),
    "gate-closing section was not found",
  );
  assert.equal(
    section.includes("#### Adequacy checklist"),
    false,
    "gate-closing section ran into the next section",
  );
  assertContiguousSentences(section, FORM_BULLET, "gate-closing form bullet");
});

test("gate-closing request bullet says a request to create a plan is not research approval", () => {
  const section = sectionFromHeading(skill, "#### Gate-closing rule (hard)");
  assertContiguousSentences(section, REQUEST_BULLET, "gate-closing request bullet");
});

test("Next-gate-timing bullet names Technical Context and the one plan review", () => {
  const bullet = bulletContaining(skill, "**Next gate timing**");
  assertShortParenthesis(bullet, "Next-gate-timing bullet");
});

test("Next-gate-timing bullet still names Planning sequence steps 4–9", () => {
  const bullet = bulletContaining(skill, "**Next gate timing**");
  assert.ok(
    bullet.includes("Planning sequence steps 4–9"),
    "Next-gate-timing bullet no longer names Planning sequence steps 4–9",
  );
});

test("gate-closing parenthesis keeps dispositions and Planning sequence steps 4–9", () => {
  const section = sectionFromHeading(skill, "#### Gate-closing rule (hard)");
  assert.ok(
    section.includes(LONGER_PAREN),
    "gate-closing parenthesis no longer names dispositions and Planning sequence steps 4–9",
  );
  assert.ok(
    section.includes("not retroactive approval to implement it once written"),
    "gate-closing stop bullet no longer says an instruction to write a plan is not retroactive approval to implement it once written",
  );
});

test("skill does not keep the old short parenthesis", () => {
  assert.equal(
    skill.includes(OLD_PAREN),
    false,
    "skill still contains the old parenthesis that omits Technical Context and the one plan review",
  );
});

test("skill does not use the unscoped form-answer sentence", () => {
  assert.equal(
    skill.includes(UNSCOPED_FORM),
    false,
    "skill contains the unscoped form-answer sentence",
  );
});

test("first-response item 5 ends a CREATE or DELTA turn after the research file", () => {
  const section = between(rule, FIRST_CHECK, MID_CHECK);
  const item = numberedItem(section, 5);
  const existing = item.indexOf(
    "Stopped at the correct gate (before plan or before code) unless Proceeding is allowed.",
  );
  assert.ok(existing >= 0, "first-response item 5 no longer stops at the correct gate");
  const at = item.indexOf(RULE_CREATE);
  assert.ok(at >= 0, `first-response item 5 is missing this sentence: ${RULE_CREATE}`);
  assert.ok(at > existing, "the CREATE or DELTA end-of-turn sentence is not appended to first-response item 5");
});

test("both engineering-manager self-checks limit the form answer and the plan request", () => {
  const first = between(rule, FIRST_CHECK, MID_CHECK);
  const mid = between(rule, MID_CHECK, "## Key delegates");
  assertContiguousSentences(first, RULE_FORM, "first-response self-check");
  assert.ok(
    first.includes(RULE_REQUEST),
    `first-response self-check is missing this sentence: ${RULE_REQUEST}`,
  );
  assertContiguousSentences(mid, RULE_FORM, "mid-thread self-check");
  assert.ok(
    mid.includes(RULE_REQUEST),
    `mid-thread self-check is missing this sentence: ${RULE_REQUEST}`,
  );
});

test("mid-thread stop item names Technical Context and the one plan review", () => {
  const mid = between(rule, MID_CHECK, "## Key delegates");
  const item = bulletContaining(mid, "If I just declared");
  assert.ok(item.includes("If I just declared"), "mid-thread stop item was not found");
  assertShortParenthesis(item, "mid-thread item that stops after a declared gate");
});

test("engineering-manager rule does not name Planning sequence steps", () => {
  assert.equal(
    rule.includes("Planning sequence steps"),
    false,
    "engineering-manager rule contains Planning sequence steps",
  );
});

test("engineering-manager rule does not keep the old short parenthesis", () => {
  assert.equal(
    rule.includes(OLD_PAREN),
    false,
    "engineering-manager rule still contains the old parenthesis that omits Technical Context and the one plan review",
  );
});

test("engineering-manager rule does not use the unscoped form-answer sentence", () => {
  assert.equal(
    rule.includes(UNSCOPED_FORM),
    false,
    "engineering-manager rule contains the unscoped form-answer sentence",
  );
});

test("both files still name Awaiting approval before plan", () => {
  assert.ok(skill.includes("Awaiting approval before plan"), "skill no longer names Awaiting approval before plan");
  assert.ok(rule.includes("Awaiting approval before plan"), "engineering-manager rule no longer names Awaiting approval before plan");
});

test("this file contains no issue key", () => {
  const source = fs.readFileSync(fileURLToPath(import.meta.url), "utf8");
  assert.equal(/\b[A-Z]{2,}-\d+\b/.test(source), false, "test source contains an issue key");
  assert.equal(source.includes(`atlassian${".net"}`), false, "test source names a tracker host");
});
