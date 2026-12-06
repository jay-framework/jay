import {
    makeJayStackComponent,
    phaseOutput,
    type PageProps,
} from '@jay-framework/fullstack-component';

/** Renders `pageProps.url` so the DL#251 test can assert it is base-less under a dev base. */
export const page = makeJayStackComponent()
    .withProps<PageProps>()
    .withFastRender(async (props: PageProps) => phaseOutput({ url: props.url }, {}));
