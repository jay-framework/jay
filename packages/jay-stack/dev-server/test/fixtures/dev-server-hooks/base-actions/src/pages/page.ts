import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import { createActionCaller } from '@jay-framework/stack-client-runtime';

// Calls an action from a page part's interactive phase (DL#276 B1).
export const page = makeJayStackComponent()
    .withProps<{}>()
    .withFastRender(async () => phaseOutput({ title: 'Base Actions' }, {}))
    .withInteractive(() => {
        createActionCaller('fixture.fromPage')({}).catch(() => {});
        return { render: () => ({}) };
    });
