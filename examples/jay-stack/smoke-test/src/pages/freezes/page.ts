import {
    createJayService,
    makeJayStackComponent,
    phaseOutput,
    type PageProps,
} from '@jay-framework/fullstack-component';
import { getService, hasService } from '@jay-framework/stack-server-runtime';
import type { DevServerService } from '@jay-framework/dev-server';
import type { PageContract, PageFastViewState } from './page.jay-html';

// Markers are Symbol.for(name), so this is dev-server's DEV_SERVER_SERVICE. Declaring it here with a
// type-only import keeps the dev server out of the page bundle. Only `jay-stack dev` registers it,
// so production lists no freezes.
const DEV_SERVER_SERVICE = createJayService<DevServerService>('DevServerService');

// DL#127 / DL#281 — lists the freezes saved in .jay-workbench/freezes/, each linking to its frozen page.
export const page = makeJayStackComponent<PageContract>()
    .withProps<PageProps>()
    .withFastRender(async () => {
        const store = hasService(DEV_SERVER_SERVICE)
            ? getService(DEV_SERVER_SERVICE).freezeStore
            : undefined;
        const entries = (await store?.list()) ?? [];
        const freezes = entries.map((entry) => ({
            id: entry.id,
            label: entry.name ?? entry.id,
            route: entry.route,
            createdAt: entry.createdAt,
            href: `${entry.route}?_jay_freeze=${entry.id}`,
        }));
        return phaseOutput<PageFastViewState, {}>({ hasFreezes: freezes.length > 0, freezes }, {});
    });
