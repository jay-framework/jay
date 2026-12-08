import { makeJayStackComponent, phaseOutput } from '@jay-framework/fullstack-component';
import { parseMarkdownBodyWithMermaid } from '../parse-markdown.js';

export interface MarkdownContentProps {
    markdown: string;
}

export const markdownContent = makeJayStackComponent()
    .withProps<MarkdownContentProps>()
    .withSlowlyRender(async (props: MarkdownContentProps) =>
        phaseOutput(
            {
                // DL#261: html-content carries the source markdown for the markdown target (DL#257).
                html: {
                    html: await parseMarkdownBodyWithMermaid(props.markdown ?? ''),
                    markdown: props.markdown ?? '',
                },
            },
            {},
        ),
    );
