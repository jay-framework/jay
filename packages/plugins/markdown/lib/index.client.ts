import { makeJayStackComponent } from '@jay-framework/fullstack-component';
import type { MarkdownContentProps } from './components/markdown-content.js';

export { markdownLive } from './components/markdown-live.js';

// The browser imports the component of each <jay:…> region. This one renders on the server only, so here it has
// no code.
export const markdownContent = makeJayStackComponent().withProps<MarkdownContentProps>();
