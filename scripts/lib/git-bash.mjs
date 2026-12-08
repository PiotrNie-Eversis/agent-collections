/**
 * git-bash.mjs — which bash to spawn for a bash script, and with which PATH.
 *
 * Used by scripts/release-master.mjs (release-to-master.sh), by
 * scripts/pi-load-check.mjs (setup-agent-collections.sh) and by their tests.
 *
 * On macOS / Linux the answer is always the plain "bash" from PATH, exactly
 * as before, and the environment is left unchanged.
 *
 * On Windows a plain "bash" on the PATH is often the WSL relay, which runs the
 * default WSL distro instead of Git Bash, so bash is never taken from PATH
 * there. Git Bash is looked up at fixed locations instead; the first existing
 * file wins:
 *
 *   1. CLAUDE_CODE_GIT_BASH_PATH (only when it names a file; a folder is skipped)
 *   2. %ProgramFiles%\Git\bin\bash.exe
 *   3. %ProgramFiles%\Git\usr\bin\bash.exe
 *   4. %ProgramFiles(x86)%\Git\bin\bash.exe (only when the variable is set)
 *   5. %LOCALAPPDATA%\Programs\Git\bin\bash.exe
 *   6. for every PATH folder holding git.exe: <folder>\..\bin\bash.exe
 *   7. for every PATH folder holding git.exe: <folder>\..\..\bin\bash.exe
 *
 * Steps 6 and 7 are two separate passes over PATH (git.exe sits in Git\cmd or
 * in Git\mingw64\bin). Unlike `where`, the walk never searches the current
 * folder: empty and relative PATH entries are skipped, so a git.exe planted in
 * the working folder is never used. When nothing is found the caller stops
 * with gitBashRequiredMessage().
 *
 * Keep this order and the message wording in step with templates/mcp-bash.cmd,
 * the cmd shim that makes the same choice for the MCP server; the two must
 * change together (cmd cannot share this code).
 *
 * The bare MSYS bash (Git\usr\bin\bash.exe) does not add the Git tool folders
 * to PATH itself (the Git\bin\bash.exe wrapper does), so gitBashEnv() prepends
 * <Git>\usr\bin and <Git>\mingw64\bin for it.
 *
 * Every input (platform, environment, file probe) can be injected, so the
 * tests prove the Windows lookup on any platform. Windows paths are always
 * built with path.win32. Stdlib only, zero npm dependencies.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const win = path.win32;

/** True when p names an existing file; any error (bad characters, permissions) counts as "no". */
function isExistingFile(p) {
  try {
    return fs.statSync(p, { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}

/** Keys of env that name the variable `name`: case-insensitive on Windows, exact elsewhere. */
function envKeys(env, name, platform) {
  if (platform !== "win32") return Object.prototype.hasOwnProperty.call(env, name) ? [name] : [];
  const upper = name.toUpperCase();
  return Object.keys(env).filter((key) => key.toUpperCase() === upper);
}

/** The key used to read `name`: the exact spelling when present, else the first case variant. */
function envKey(env, name, platform) {
  const keys = envKeys(env, name, platform);
  return keys.includes(name) ? name : keys[0];
}

/** Value of `name` in env (case-insensitive on Windows), or undefined. */
function envValue(env, name, platform) {
  const key = envKey(env, name, platform);
  return key === undefined ? undefined : env[key];
}

/** Removes one pair of surrounding double quotes. */
const stripQuotes = (value) =>
  value.length >= 2 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;

/** Yields the Windows Git Bash candidates in lookup order (see the header). */
function* windowsCandidates(env, isFile) {
  const get = (name) => {
    const value = envValue(env, name, "win32");
    return value ? stripQuotes(value) : "";
  };
  const override = get("CLAUDE_CODE_GIT_BASH_PATH");
  if (override) yield override;
  const programFiles = get("ProgramFiles");
  if (programFiles) {
    yield win.join(programFiles, "Git", "bin", "bash.exe");
    yield win.join(programFiles, "Git", "usr", "bin", "bash.exe");
  }
  const programFilesX86 = get("ProgramFiles(x86)");
  if (programFilesX86) yield win.join(programFilesX86, "Git", "bin", "bash.exe");
  const localAppData = get("LOCALAPPDATA");
  if (localAppData) yield win.join(localAppData, "Programs", "Git", "bin", "bash.exe");
  const gitDirs = (envValue(env, "PATH", "win32") ?? "")
    .split(";")
    .map((entry) => stripQuotes(entry.trim()))
    .filter((entry) => entry && win.isAbsolute(entry))
    .filter((entry) => isFile(win.join(entry, "git.exe")));
  for (const dir of gitDirs) yield win.resolve(dir, "..", "bin", "bash.exe");
  for (const dir of gitDirs) yield win.resolve(dir, "..", "..", "bin", "bash.exe");
}

/**
 * Returns the bash command to spawn: "bash" on every platform other than
 * win32 (unchanged behaviour), on win32 the first existing Git Bash in the
 * lookup order of the header (normalized with path.win32), or null when none
 * exists. Never returns bash from PATH on win32.
 */
export function resolveGitBash({ platform = process.platform, env = process.env, isFile = isExistingFile } = {}) {
  if (platform !== "win32") return "bash";
  for (const candidate of windowsCandidates(env, isFile)) {
    if (isFile(candidate)) return win.normalize(candidate);
  }
  return null;
}

/**
 * Returns the environment for spawning `command`. On win32, when the command
 * is the bare MSYS bash (…\usr\bin\bash.exe, any case, slashes either way),
 * returns a copy with <Git>\usr\bin and <Git>\mingw64\bin first on PATH, so
 * the script finds awk, sed, grep and git. Otherwise returns env unchanged.
 */
export function gitBashEnv(command, env, platform = process.platform) {
  if (platform !== "win32") return env;
  const normalized = win.normalize(command);
  if (!normalized.toLowerCase().endsWith("\\usr\\bin\\bash.exe")) return env;
  const usrBin = win.dirname(normalized);
  const gitRoot = win.dirname(win.dirname(usrBin));
  return prependToPath(env, [usrBin, win.join(gitRoot, "mingw64", "bin")], "win32");
}

/**
 * Returns a copy of env with dirs placed before the old PATH:
 * dirs.join(delim) + delim + (old PATH ?? ""), delim ";" on win32 and ":"
 * elsewhere. On win32 PATH is read case-insensitively (exact "PATH" preferred)
 * and written to that one key; other case variants are dropped, so the child
 * never sees two PATH variables. Elsewhere the exact key "PATH" is used.
 */
export function prependToPath(env, dirs, platform = process.platform) {
  const copy = { ...env };
  const delim = platform === "win32" ? ";" : ":";
  const key = envKey(copy, "PATH", platform) ?? "PATH";
  const old = copy[key];
  for (const variant of envKeys(copy, "PATH", platform)) delete copy[variant];
  copy[key] = `${dirs.join(delim)}${delim}${old ?? ""}`;
  return copy;
}

/** The stop message when no Git Bash is found on Windows; `what` names the script to run. */
export function gitBashRequiredMessage(what) {
  return (
    `Git for Windows (Git Bash) is required to run ${what}. ` +
    "Install Git for Windows, or set CLAUDE_CODE_GIT_BASH_PATH to the full path of bash.exe."
  );
}
