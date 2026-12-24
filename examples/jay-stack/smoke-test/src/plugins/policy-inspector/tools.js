// DL#285 — the permission queries of @jay-framework/editing-policy as dev-only actions, for
// /what-is-this.html. JavaScript and not TypeScript on purpose: the production build compiles every
// .ts file under src/plugins.
//
// Two shortcuts that only a demo may take: the roles come from the browser, and the policy is the
// working copy. A real editor's server knows the user's roles and reads the policy of the baseline.
import fs from 'node:fs';
import path from 'node:path';
import { makeJayAction } from '@jay-framework/fullstack-component';
import {
    describeRole,
    parsePolicy,
    permissionMap,
    permissionsAt,
} from '@jay-framework/editing-policy/api';

const projectRoot = () => process.cwd();

function readPolicy() {
    return parsePolicy(fs.readFileSync(path.join(projectRoot(), 'jay-policy.md'), 'utf-8'));
}

/** Read a `.jay-html` file of the project. `file` comes from the browser, so it must stay inside. */
function readJayHtml(file) {
    const root = fs.realpathSync(projectRoot());
    const resolved = path.resolve(root, String(file));
    if (!resolved.endsWith('.jay-html') || !fs.existsSync(resolved)) {
        throw new Error('Not a .jay-html file of this project');
    }
    const real = fs.realpathSync(resolved);
    if (!real.startsWith(root + path.sep)) {
        throw new Error('Not a .jay-html file of this project');
    }
    return fs.readFileSync(real, 'utf-8');
}

export const policyRoles = makeJayAction('policy.roles').withHandler(async () => {
    const policy = readPolicy();
    return {
        defaultRole: policy.defaultRole,
        roles: Object.keys(policy.roles).map((name) => ({
            name,
            description: describeRole(policy, name),
        })),
    };
});

export const policyAt = makeJayAction('policy.at').withHandler(async ({ roles, file, parts }) =>
    permissionsAt(readPolicy(), roles, file, parts),
);

export const policyMap = makeJayAction('policy.map').withHandler(async ({ roles, file }) => ({
    entries: permissionMap(readPolicy(), roles, file, readJayHtml(file)),
}));
