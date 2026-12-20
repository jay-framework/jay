// Prebuilt plugin client bundle: calls an action from `_clientInit` (DL#276 B1 plugin-package fixture).
import { makeJayInit } from '@jay-framework/fullstack-component';
import { createActionCaller } from '@jay-framework/stack-client-runtime';

export const init = makeJayInit().withClient(() => {
    createActionCaller('fixture.fromPlugin')({}).catch(() => {});
});
