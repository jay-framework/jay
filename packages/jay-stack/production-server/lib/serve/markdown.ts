/**
 * Build-level facts for markdown twins (DL#257). The negotiation helpers themselves live in
 * `@jay-framework/stack-server-runtime` (`markdown-negotiation.ts`), shared with the dev server.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { DiscoveryLinks } from '@jay-framework/stack-server-runtime';
import type { RouteManifest } from '../types';

/** Does the build serve markdown twins (DL#257)? `site.markdown: false` builds no markdown elements. */
export function siteServesMarkdown(manifest: RouteManifest): boolean {
    return manifest.routes.some((r) => r.markdownElementPath);
}

/** Which discovery files a built frontend directory holds (`sitemap.xml`, `llms.txt`). */
export function detectDiscoveryLinks(frontendDir: string | undefined): DiscoveryLinks {
    if (!frontendDir) return {};
    return {
        sitemap: fs.existsSync(path.join(frontendDir, 'sitemap.xml')),
        llms: fs.existsSync(path.join(frontendDir, 'llms.txt')),
    };
}
