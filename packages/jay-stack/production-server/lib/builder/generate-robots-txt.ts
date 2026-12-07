import fs from 'node:fs/promises';
import { isAuthoredPublicFile } from './authored-public-file';

/**
 * Generate a default `robots.txt` (DL#214) — **only when the author has not provided one**
 * (mirrors the sitemap "don't clobber a static file" convention). Returns true if written,
 * false if the author ships `public/robots.txt` (DL#256 — decided from `public/`, not the output,
 * so a previous build's generated file is regenerated).
 *
 * The `Sitemap:` line is emitted only when `baseUrl` is set; without it, the sitemap URL is
 * unknown (and the existing `site.baseUrl` validation warning already fires).
 */
export async function generateRobotsTxtIfAbsent(
    projectRoot: string,
    outputPath: string,
    baseUrl: string | undefined,
): Promise<boolean> {
    if (await isAuthoredPublicFile(projectRoot, 'robots.txt')) return false; // author file wins

    const base = baseUrl?.replace(/\/$/, '');
    const lines = ['User-agent: *', 'Allow: /'];
    if (base) lines.push(`Sitemap: ${base}/sitemap.xml`);

    const tmpPath = outputPath + '.tmp';
    await fs.writeFile(tmpPath, lines.join('\n') + '\n');
    await fs.rename(tmpPath, outputPath);
    return true;
}
