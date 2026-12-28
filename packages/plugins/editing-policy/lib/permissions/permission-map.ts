import { partChains } from '../changes/parts.js';
import { PolicyFile } from '../policy/schema.js';
import { Roles } from '../policy/roles.js';
import { Permissions, permissionsAt } from './permissions.js';

// Apart from permissions.ts, because it parses HTML and the browser library must not (DL#291 §10).

export interface PartPermissions extends Omit<Permissions, 'decidedBy'> {
    /** `jay-policy` names, outermost first; `[]` = the file outside any part. */
    parts: string[];
}

/** {@link permissionsAt} for the file and for every distinct part in its source, in document order. */
export function permissionMap(
    policy: PolicyFile,
    roles: Roles,
    file: string,
    source: string,
): PartPermissions[] {
    const chains = file.endsWith('.jay-html') ? partChains(source) : [[]];
    return chains.map((parts) => {
        const { decidedBy, ...permissions } = permissionsAt(policy, roles, file, parts);
        return { parts, ...permissions };
    });
}
