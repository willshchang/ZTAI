// The one rule every sweep entry must meet: its "find" text occurs exactly
// once in its file. Zero times means the code moved on and the entry is
// stale. More than once means the change would land somewhere nobody chose.

export type Applied =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly found: number };

export function occurrences(text: string, find: string): number {
  if (find === '') return 0;
  return text.split(find).length - 1;
}

export function applyMutation(text: string, find: string, replace: string): Applied {
  const found = occurrences(text, find);
  if (found !== 1) return { ok: false, found };
  // A function, so "$&" or "$1" in the replacement is put in as plain text.
  return { ok: true, text: text.replace(find, () => replace) };
}
