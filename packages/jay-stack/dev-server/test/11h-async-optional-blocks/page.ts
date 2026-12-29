import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';

export const page = makeJayStackComponent()
    .withProps<{}>()
    .withSlowlyRender(async () => phaseOutput({ title: 'Async Optional Test' }, {}))
    .withFastRender(async () =>
        phaseOutput(
            {
                message: Promise.resolve('line one\nline two'),
                broken: Promise.reject(new Error('Failed to load')),
            },
            {},
        ),
    );
