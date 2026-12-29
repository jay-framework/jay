import {
    makeJayStackComponent,
    phaseOutput,
    type Signals,
} from '@jay-framework/fullstack-component';

const TEXT = 'x</script><script>y</script><!--<script>\u2028y';

export const page = makeJayStackComponent()
    .withProps<{}>()
    .withSlowlyRender(async () => phaseOutput({ slowText: TEXT }, {}))
    .withFastRender(async () =>
        phaseOutput({ fastText: TEXT, carriedText: TEXT }, { carried: TEXT }),
    )
    .withInteractive(
        (
            props,
            refs,
            fastViewState: Signals<{ fastText: string }>,
            carryForward: { carried: string },
        ) => ({
            render: () => ({
                fastText: fastViewState.fastText[0],
                carriedText: carryForward.carried,
            }),
        }),
    );
