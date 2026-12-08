import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import { parseMarkdownBody } from '../parse-markdown.js';

export interface MarkdownLiveProps {
    markdown: string;
}

export const markdownLive = makeJayStackComponent()
    .withProps<MarkdownLiveProps>()
    .withFastRender(async (props: MarkdownLiveProps) =>
        phaseOutput(
            {
                // DL#261: html-content carries the source markdown for the markdown target (DL#257).
                html: {
                    html: parseMarkdownBody(props.markdown ?? ''),
                    markdown: props.markdown ?? '',
                },
            },
            {},
        ),
    )
    .withInteractive((props: { markdown: () => string }) => ({
        // Client-side: only the HTML renders, so a plain string suffices.
        render: () => ({ html: parseMarkdownBody(props.markdown()) }),
    }));
