import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';

const BROKEN = true;

export const page = makeJayStackComponent()
    .withProps()
    .withFastRender(async () => {
        if (BROKEN) throw new Error('broken page');
        return phaseOutput({}, {});
    });
