// UserPromptSubmit and PreToolUse hook for the USER settings
// (~/.claude/settings.json), not for this repo's: refuses a session opened
// below the root of a repo that has its own .claude/settings.json.
//
// Why: Claude Code loads .claude/settings.json from the folder a session
// starts in, with no parent-directory fallback. A session opened in a
// subfolder gets none of the repo's hooks, deny rules or ask rules (threat
// model row B12). User settings load in every session, so this guard runs
// there too.
//
// Exit 2 refuses. On UserPromptSubmit the prompt never reaches Claude and the
// user sees stderr. On PreToolUse the tool call is blocked and Claude sees
// stderr. Exit 0 lets it through and prints nothing: on UserPromptSubmit,
// anything on stdout would be added to Claude's context.
//
// Default deny: input that cannot be read, or a folder that cannot be
// checked, is refused.
//
// The guard only asks whether folders and files exist. It never opens a
// file, and it never prints the prompt.
//
// The copy that runs is the one in ~/.claude/hooks/, put there by hand.
// Install, check and undo: docs/user-level-guard.md. The lines that register
// it: .claude/user-settings.snippet.json.
// https://code.claude.com/docs/en/hooks#exit-code-2-behavior-per-event

import { statSync } from 'node:fs';
import path from 'node:path';

const PREFIX = 'session-root-guard hook:';

// Whether something exists at this path. An error other than "not there" is
// thrown: the path could not be checked, and that is not a "no".
function exists(target) {
  try {
    statSync(target);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return false;
    throw error;
  }
}

// The nearest folder, from `start` upwards, that holds .git: a folder in a
// clone, a file in a worktree or a submodule. Null when there is none. The
// walk ends at the top of the drive or file system, where a folder is its
// own parent.
function repoRoot(start) {
  let folder = start;
  for (;;) {
    if (exists(path.join(folder, '.git'))) return folder;
    const parent = path.dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}

// The reason to refuse, or null to let the session through.
function reasonToRefuse(raw, env) {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return 'The hook input is not valid JSON.';
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return 'The hook input is not a JSON object.';
  }

  // The folder the session started in. The cwd in the hook input follows
  // Claude's own cd, so a root session that ran "cd engine" would look like
  // a subfolder session. It is read only when the variable is missing.
  const fromEnv = env.CLAUDE_PROJECT_DIR;
  const session = typeof fromEnv === 'string' && fromEnv !== '' ? fromEnv : input.cwd;
  if (typeof session !== 'string' || session === '') {
    return 'The session folder is unknown: CLAUDE_PROJECT_DIR is not set and the hook input has no cwd.';
  }
  if (!path.isAbsolute(session)) {
    return `The session folder is not an absolute path, so it cannot be checked: ${session}`;
  }
  let isFolder;
  try {
    isFolder = statSync(session).isDirectory();
  } catch {
    isFolder = false;
  }
  if (!isFolder) {
    return `The session folder does not exist or is not a folder, so it cannot be checked: ${session}`;
  }

  let root;
  let rootHasSettings = false;
  try {
    root = repoRoot(session);
    // Not in a repo, or opened at the root: nothing is lost.
    if (root !== null && root !== session) {
      rootHasSettings = exists(path.join(root, '.claude', 'settings.json'));
    }
  } catch (error) {
    return `The folders above ${session} could not be checked (${error?.code ?? 'unknown error'}).`;
  }
  // Below a root that has no settings of its own: nothing is lost either.
  if (!rootHasSettings) return null;

  return `This session was opened in ${session}, below the repo root ${root}. That repo has its own .claude/settings.json, and a session opened below the root loads none of it (hooks, deny rules, ask rules). Close this session and open Claude Code at ${root}.`;
}

let reason;
try {
  let raw = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) raw += chunk;
  reason = reasonToRefuse(raw, process.env);
} catch (error) {
  reason = `The check itself failed (${error instanceof Error ? error.message : String(error)}).`;
}

// The exit code is set, and the process ends on its own once stderr is
// written: nothing is cut off.
if (reason !== null) {
  process.stderr.write(`${PREFIX} blocked. ${reason}\n`);
  process.exitCode = 2;
}
