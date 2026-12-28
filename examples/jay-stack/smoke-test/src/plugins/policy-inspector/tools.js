// DL#291 — the parsed policy as a dev-only action, for /what-is-this.html, which computes the permissions
// itself with @jay-framework/editing-policy/permissions. JavaScript and not TypeScript on purpose: the
// production build compiles every .ts file under src/plugins.
//
// A shortcut that only a demo may take: this is the working copy. A real editor's server reads the
// policy of the baseline, and knows the user's roles.
import fs from 'node:fs';
import path from 'node:path';
import { parsePolicy } from '@jay-framework/editing-policy/api';
import { makeJayAction } from '@jay-framework/fullstack-component';

export const policyFile = makeJayAction('policy.file').withHandler(async () => ({
    policy: parsePolicy(fs.readFileSync(path.join(process.cwd(), 'jay-policy.md'), 'utf-8')),
}));
