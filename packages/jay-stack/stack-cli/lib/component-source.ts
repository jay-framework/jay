import path from 'path';
import fs from 'fs';

/** A component `.ts` file read once per validate run and shared by every `.ts` check. */
export interface ComponentSource {
    fileName: string;
    text: string;
}

/**
 * The component `.ts` a jay-html file uses: `<name>.ts` next to it, else `page.ts` in its folder.
 * Several jay-html files can share one `page.ts`, so callers scan each path once.
 */
export function findComponentFile(jayHtmlPath: string): string | undefined {
    const dirname = path.dirname(jayHtmlPath);
    const basename = path.basename(jayHtmlPath, '.jay-html');
    const candidates = [path.join(dirname, `${basename}.ts`), path.join(dirname, 'page.ts')];
    return candidates.find((p) => fs.existsSync(p));
}

/** Reads a component file; an unreadable file yields empty text, so its checks find nothing. */
export function readComponentSource(componentPath: string): ComponentSource {
    let text = '';
    try {
        text = fs.readFileSync(componentPath, 'utf-8');
    } catch {
        // Unreadable files are reported elsewhere (page export check); the line scans skip them.
    }
    return { fileName: path.basename(componentPath), text };
}
