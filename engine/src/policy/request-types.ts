// The real registry: the request types of Mark 1 (proposal B1), each inside
// the base rules.
//
// This is the only file that may import a type policy file, and it exports
// only the registry. So there is no way to a type policy that does not go
// through the base rules. A test scans for any other importer and a lint
// rule reports one (engine/test/unit/policy/type-imports.test.ts,
// eslint.config.mjs).

import { ACCESS } from './access.ts';
import { AGENT_PERMISSION } from './agent-permission.ts';
import { createRegistry } from './registry.ts';
import type { Registry } from './registry.ts';

export const REQUEST_TYPES: Registry = createRegistry([ACCESS, AGENT_PERMISSION]);
