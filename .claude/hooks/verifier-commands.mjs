// PreToolUse hook for the verifier subagent's Bash and PowerShell tools.
// Wired in the frontmatter of .claude/agents/verifier.md, so it runs only
// while the verifier runs.
//
// Exit 2 blocks the tool call and sends stderr to Claude. Exit 0 lets it through.
// Default deny: the command must be one of the forms below, written plainly.
// Anything else is blocked, and so is input that cannot be read.
//
// The test commands mean the root scripts, so once one has passed every
// check it is rewritten to run from the repo root (verifier-rewrite.mjs).
// The hook approves nothing: it prints updatedInput and no decision, and
// the permission rules decide the rewritten command. Git commands pass as
// written.
//
// The verifier inherits the project's allow rules (git add, commit, switch),
// so without this hook "read-only" is only an instruction in its prompt.

import { existsSync, writeSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { atRoot, rootProblem, toForwardSlashes } from './verifier-rewrite.mjs';

const PREFIX = 'verifier-commands hook:';

// The repo root is the folder that holds .claude/hooks/ and this file. It
// is never taken from the hook input or the environment.
const HOOK_DIR = path.dirname(fileURLToPath(import.meta.url));

const ALLOWED = [
  'node --test .claude/hooks/protect-paths.test.mjs',
  'node --test .claude/hooks/verifier-commands.test.mjs',
  'node --test .claude/hooks/hook-registration.test.mjs',
  'npm test',
  'npm run typecheck',
  'npm run lint',
  'npm run test* (one script name, no arguments)',
  'git status, git diff, git log (with plain arguments, and every path written from the repo root as ":/path")',
];

// One command, one line, split on spaces. Every word is made of these
// characters only, so there is no quoting, chaining, piping, redirect,
// substitution, variable or glob to reason about in either shell.
const PLAIN_WORD = /^[A-Za-z0-9_./:=^~-]+$/;

const SECRET_NAME = /^\.env(\..*)?$|\.(pem|key|pfx|p12)$/;

function block(message) {
  process.stderr.write(`${PREFIX} ${message}\n`);
  process.exit(2);
}

// Returns the reason a git argument is refused, or null.
function gitArgProblem(arg) {
  const lower = arg.toLowerCase();
  // git accepts any unique prefix of a long option, so these match prefixes.
  if (lower.startsWith('--ou')) return 'it writes the output to a file (--output)';
  if (lower.startsWith('--ext')) return 'it runs an external diff program (--ext-diff)';
  if (lower.startsWith('--textc')) return 'it runs a text conversion program (--textconv)';
  if (lower.startsWith('--no-ind')) return 'it reads files outside git (--no-index)';
  // A path outside the repo turns git diff into a plain file reader.
  if (lower.startsWith('/')) return 'it is an absolute path';
  if (/^[a-z]:\//.test(lower)) return 'it is a drive path';
  if (lower.startsWith('~')) return 'it starts with ~';
  // A value after = or : is a path too (--output=x, HEAD:path).
  const parts = lower.split(/[/:=]/);
  if (parts.includes('..')) return 'it has a ".." segment';
  if (parts.some((part) => SECRET_NAME.test(part))) return 'it names an env or key file';
  return null;
}

// Git commands are not sent to the repo root, so git reads a plain path
// from the folder the shell is in. From a subfolder, "git diff HEAD --
// docs/x.md" prints nothing and reports no error, and "git diff HEAD
// package.json" quietly means the subfolder's own file. A path that starts
// with ":/" is read from the repo root in any folder.
//
// Returns the reason a git path is refused, or null. The cwd comes from the
// hook input and is used only to refuse, never to allow. If it is missing
// or not text, every argument before "--" that is not an option is refused,
// a revision too.
function gitPathProblem(arg, afterDashes, cwd) {
  if (arg.startsWith(':/')) return null;
  if (afterDashes) return `after "--" a path must start with ":/", which means the repo root in any folder: write ":/${arg}" with the path from the repo root`;
  // An option is not a path. A revision such as main...HEAD names no file.
  if (arg.startsWith('-')) return null;
  // Default deny: with no folder to look in, the name can't be checked.
  if (typeof cwd !== 'string' || cwd === '') return 'the hook input has no session folder (cwd), so it cannot be checked whether this names a file there: write a path after "--", starting with ":/"';
  if (existsSync(path.resolve(cwd, arg))) return 'it names a file or folder in the session\'s folder, so git would read it from there: write the path from the repo root after "--", starting with ":/"';
  return null;
}

let raw = '';
for await (const chunk of process.stdin) raw += chunk;

let input;
try {
  input = JSON.parse(raw);
} catch {
  block('blocked, hook input is not valid JSON.');
}

const command = input?.tool_input?.command;
if (typeof command !== 'string' || command.trim() === '') {
  block('blocked, hook input has no tool_input.command.');
}

const allowedList = `The verifier may only run: ${ALLOWED.join('; ')}.`;

if (/[\r\n]/.test(command)) {
  block(`blocked, the command spans more than one line. ${allowedList}`);
}

const words = command.trim().split(/[ \t]+/);
const strange = words.find((word) => !PLAIN_WORD.test(word));
if (strange !== undefined) {
  block(`blocked, "${strange}" has a character outside letters, digits and _ . / : = ^ ~ -, so the command cannot be checked. No quotes, pipes, redirects, chaining or variables. ${allowedList}`);
}

const [program, ...args] = words;
const line = words.join(' ');

// Prints the rewrite of the checked line and lets the call through. Only
// reached after every check above.
function runAtRoot() {
  const root = toForwardSlashes(path.resolve(HOOK_DIR, '..', '..'));
  const problem = rootProblem(root);
  if (problem) block(`blocked, the repo root "${root}" cannot be quoted safely: ${problem}.`);
  const rewritten = atRoot(input.tool_name, root, line);
  if (rewritten === null) block('blocked, the tool is not Bash or PowerShell, so the command cannot be sent to the repo root.');
  const updatedInput = { ...input.tool_input, command: rewritten };
  // Written in one synchronous call, so nothing is lost when the process ends.
  writeSync(1, JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput } }));
  process.exit(0);
}

if (program === 'node') {
  if (line === 'node --test .claude/hooks/protect-paths.test.mjs') runAtRoot();
  if (line === 'node --test .claude/hooks/verifier-commands.test.mjs') runAtRoot();
  if (line === 'node --test .claude/hooks/hook-registration.test.mjs') runAtRoot();
}

if (program === 'npm') {
  if (line === 'npm test') runAtRoot();
  if (line === 'npm run typecheck') runAtRoot();
  if (line === 'npm run lint') runAtRoot();
  if (args.length === 2 && args[0] === 'run' && /^test[a-z0-9:_-]*$/.test(args[1])) runAtRoot();
}

if (program === 'git' && ['status', 'diff', 'log'].includes(args[0])) {
  for (const arg of args.slice(1)) {
    const problem = gitArgProblem(arg);
    if (problem) block(`blocked, git argument "${arg}" is refused: ${problem}. ${allowedList}`);
  }
  let afterDashes = false;
  for (const arg of args.slice(1)) {
    if (!afterDashes && arg === '--') {
      afterDashes = true;
      continue;
    }
    const problem = gitPathProblem(arg, afterDashes, input.cwd);
    if (problem) block(`blocked, git path "${arg}" is refused: ${problem}.`);
  }
  process.exit(0);
}

block(`blocked, "${line}" is not on the verifier's list. ${allowedList} Report the check as NOT RUN.`);
