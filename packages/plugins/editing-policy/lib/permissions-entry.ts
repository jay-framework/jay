// Browser library: what may a user change here? (DL#291 §10). `dist/permissions.js` is one file without
// imports, so nothing here may reach a Node module, the HTML parser or the compiler.
// test/permissions-entry.test.ts checks that. The answers are advice for a UI; `comparePolicy` decides.
export { parsePolicy, PolicyParseError } from './policy/parse-policy.js';
export { PolicyToolError } from './policy/roles.js';
export type { Roles } from './policy/roles.js';
export type { PolicyFile } from './policy/schema.js';
export { permissionsAt } from './permissions/permissions.js';
export type {
    EditResult,
    Edits,
    EffectiveRules,
    Permissions,
    Rule,
} from './permissions/permissions.js';
export { describeRole, ROLE_DESCRIPTION_MAX } from './permissions/describe-role.js';
