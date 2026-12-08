import { makeJayStackComponent, type PageProps } from '@jay-framework/fullstack-component';

/** Throws during the fast render so the dev server renders its 500 page (DL#263 test). */
export const page = makeJayStackComponent()
    .withProps<PageProps>()
    .withFastRender(async (): Promise<never> => {
        throw new Error('boom');
    });
