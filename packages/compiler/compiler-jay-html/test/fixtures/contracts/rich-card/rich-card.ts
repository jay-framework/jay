/**
 * Placeholder headless full-stack component with an `html-content` tag (DL#261 fixtures).
 */
import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import {
    type RichCardContract,
    type RichCardProps,
    type RichCardSlowViewState,
} from './rich-card.jay-contract';

export const richCard = makeJayStackComponent<RichCardContract>()
    .withProps<RichCardProps>()
    .withSlowlyRender(async (props) =>
        phaseOutput<RichCardSlowViewState, {}>(
            { title: props.cardId, body: { html: '<p>x</p>', markdown: 'x' } },
            {},
        ),
    );
