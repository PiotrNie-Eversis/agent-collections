#!/usr/bin/env node
/**
 * Create one Windows directory junction at <path> that points at <target>.
 * Usage: node make-junction.mjs <target> <path>
 *
 * Both arguments are absolute Windows paths in the C:/... form (the installer
 * passes them through `cygpath -m`); they are used as given, not resolved.
 * Prints nothing on success. On any error prints one line
 * "[make-junction] <message>" on stderr and exits 1.
 *
 * Why Node and not `cmd //c mklink /J`: in Git Bash, MSYS argument conversion
 * rewrites the `/J` switch and the paths, `cmd` parses `&` and `(` in paths,
 * and `cmd` errors are localized in the OEM code page. fs.symlinkSync with the
 * "junction" type takes the paths as plain argv, needs no admin rights or
 * Developer Mode, and reports English errors with a stable code (EEXIST,
 * EPERM, ...).
 */
import fs from 'node:fs';

const target = process.argv[2];
const linkPath = process.argv[3];

if (!target || !linkPath) {
  console.error('[make-junction] Usage: node make-junction.mjs <target> <path>');
  process.exit(1);
}

try {
  fs.symlinkSync(target, linkPath, 'junction');
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[make-junction] ${message}`);
  process.exit(1);
}
