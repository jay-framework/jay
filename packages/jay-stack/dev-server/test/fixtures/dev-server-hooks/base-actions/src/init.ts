import { makeJayInit } from '@jay-framework/fullstack-component';
import { createActionCaller } from '@jay-framework/stack-client-runtime';

// Calls an action from project client init, as a plugin or project `_clientInit` would (DL#276 B1).
export const init = makeJayInit().withClient(() => {
    createActionCaller('fixture.fromInit')({}).catch(() => {});
});
