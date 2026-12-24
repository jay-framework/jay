import path from 'path';
import fs from 'fs';

/**
 * The component file of a jay-html: `<name>.ts` next to it, else `page.ts` in its folder.
 * Several jay-html files can share one `page.ts`.
 */
export function findComponentFile(jayHtmlPath: string): string | undefined {
    const dirname = path.dirname(jayHtmlPath);
    const basename = path.basename(jayHtmlPath, '.jay-html');
    return [path.join(dirname, `${basename}.ts`), path.join(dirname, 'page.ts')].find((file) =>
        fs.existsSync(file),
    );
}
