// pg fills every setting its config leaves out, or leaves empty, from an
// environment variable named PG plus the setting (pg 8.23.1,
// lib/connection-parameters.js: `if (config[key]) return config[key]`, then
// process.env['PG' + key.toUpperCase()]). Some of them change what a
// connection does: PGSSLMODE=no-verify turns the certificate check off,
// PGOPTIONS sends server settings at connect. An empty config field can't stop
// them, so none may be set (registry #26 P-47, threat model row B16).
//
// Default deny: any name that starts with PG, in any case (on Windows a name
// is read in any case), set to anything, empty included. Shared by the store
// and by engine/db/env.ts, so the scripts and the engine keep one rule.

const PG_NAME = /^pg/i;
// A name is printed only when it is plain, so a name can't carry a line break
// or a control character into a message.
const PLAIN_NAME = /^[A-Za-z0-9_]+$/;

// The names that are set, sorted. Never their values.
export function pgVariables(env: Readonly<Record<string, string | undefined>>): readonly string[] {
  return Object.freeze(Object.keys(env).filter((name) => PG_NAME.test(name)).sort());
}

// The reason a refusal gives: the names, or a fixed text when a name is not
// plain. Never a value.
export function pgVariablesReason(names: readonly string[]): string {
  const shown = names.every((name) => PLAIN_NAME.test(name)) ? names.join(', ') : 'one with a name outside letters, digits and _';
  return `Environment variables starting with PG are set (${shown}). pg reads them for any setting the config leaves out, so none may be set.`;
}
