// How verifier-commands.mjs sends a checked command to the repo root.
// Kept apart from the hook so the tests can call each piece.
//
// The hook rewrites the command and approves nothing: it returns
// updatedInput with no permissionDecision, so Claude Code's permission
// rules still decide the rewritten command.
// https://code.claude.com/docs/en/hooks#pretooluse-decision-control

// The root goes inside single quotes in both shells, so it may hold only
// these ASCII characters. Written as ranges on purpose: PowerShell reads
// the curly single quotes as quote characters too, and a letter class
// that follows Unicode would let other scripts in.
const SAFE_ROOT = /^[A-Za-z0-9 _./:-]+$/;

// A Windows path with forward slashes works in both shells, and leaves no
// backslash for a shell to read as an escape.
export function toForwardSlashes(folder) {
  return folder.replaceAll('\\', '/');
}

// Returns the reason a root is refused, or null.
export function rootProblem(root) {
  if (typeof root !== 'string') return 'it is not text';
  if (!SAFE_ROOT.test(root)) return 'it has a character outside ASCII letters, digits, space and _ . - / :';
  return null;
}

// The command that runs a checked line from the root, or null for a tool
// this hook does not know. A failed change of folder stops the line.
export function atRoot(tool, root, line) {
  if (tool === 'Bash') return `cd '${root}' && ${line}`;
  if (tool === 'PowerShell') return `Set-Location -LiteralPath '${root}' -ErrorAction Stop; ${line}`;
  return null;
}
