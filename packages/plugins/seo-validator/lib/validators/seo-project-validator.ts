import fs from 'fs';
import path from 'path';
import type { ProjectValidationFinding, ProjectValidatorFn } from '@jay-framework/compiler-shared';
import { checkArdFiles } from '../validate-ard.js';
import { readJayConfig } from '../read-jay-config.js';

/**
 * Project-level SEO/discovery checks (DL#232, moved out of core `validate.ts`): robots.txt presence,
 * site.baseUrl / site.name (DL#175/#213), site.logo / site.ogImage (DL#260), and ARD presence + shape
 * (DL#214). Decision C: the context
 * is only `{ projectRoot }`, so `.jay` config is read here, not passed in.
 */
function isAbsoluteUrl(value: string): boolean {
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) || value.startsWith('//');
}

export const validateProject: ProjectValidatorFn = async (ctx) => {
    const { projectRoot } = ctx;
    const findings: ProjectValidationFinding[] = [];

    if (!fs.existsSync(path.resolve(projectRoot, 'public/robots.txt'))) {
        findings.push({
            severity: 'warning',
            file: 'public/robots.txt',
            message:
                "public/robots.txt not found — search engines may crawl pages you don't intend to expose.",
            suggestion:
                'Create public/robots.txt with: User-agent: *\nAllow: /\nSitemap: https://your-domain.com/sitemap.xml',
        });
    }

    const config = readJayConfig(projectRoot);

    if (!config.site?.baseUrl) {
        findings.push({
            severity: 'warning',
            file: '.jay',
            message:
                'site.baseUrl not configured — sitemap.xml, canonical URLs and og:url will not be generated in production.',
            suggestion: 'Add to .jay config:\n  site:\n    baseUrl: https://your-domain.com',
        });
    }

    // DL#213 — site identity drives the auto-emitted Organization/WebSite JSON-LD.
    if (!config.site?.name) {
        findings.push({
            severity: 'warning',
            file: '.jay',
            message:
                'site.name not configured — Organization/WebSite JSON-LD and llms.txt will not be emitted, reducing how well search engines and agents understand the site.',
            suggestion:
                'Add to .jay config:\n  site:\n    name: Your Site Name\n    logo: /logo.png\n    description: What your site is about',
        });
    }

    // DL#260 — site.logo / site.ogImage must exist when they point into public/.
    for (const key of ['logo', 'ogImage'] as const) {
        const value = config.site?.[key];
        if (typeof value !== 'string' || isAbsoluteUrl(value)) continue;
        const rel = value.split(/[?#]/)[0].replace(/^\/+/, '');
        if (!fs.existsSync(path.resolve(projectRoot, 'public', rel))) {
            findings.push({
                severity: 'error',
                file: '.jay',
                message: `site.${key} "${value}" not found in public/ — the served URL would be dead.`,
                suggestion: `Add public/${rel}, or point site.${key} at an existing file or an absolute URL.`,
            });
        }
    }

    // DL#260 — the default og:image comes from site.ogImage, falling back to site.logo.
    if (!config.site?.ogImage && !config.site?.logo) {
        findings.push({
            severity: 'warning',
            file: '.jay',
            message:
                'No og:image source — neither site.ogImage nor site.logo is set, so pages that do not set og:image get no social preview image.',
            suggestion:
                'Add to .jay config:\n  site:\n    ogImage: /social.png   # 1200x630 recommended',
        });
    }

    // DL#214 — agent-discovery: /.well-known/ard.json is author/agent responsibility. Warn on
    // absence; validate the ARD v0.91 shape when present. Suppress the absence nudge via `.jay`
    // `validations: { allow-no-ard: true }`.
    const allowNoArd = config.validations?.['allow-no-ard'] === true;
    const ardResult = await checkArdFiles(projectRoot, { baseUrl: config.site?.baseUrl });
    if (ardResult.absent) {
        if (!allowNoArd) {
            findings.push({
                severity: 'warning',
                file: 'public/.well-known/ard.json',
                message:
                    'public/.well-known/ard.json not found — agents cannot discover this site’s resources/APIs via Agentic Resource Discovery.',
                suggestion:
                    'Author public/.well-known/ard.json (ARD v0.91), or suppress with `validations: { allow-no-ard: true }` in .jay if the site has no agent resources to advertise. See developer/seo-guide.md.',
            });
        }
    } else {
        for (const finding of ardResult.findings) {
            findings.push({
                severity: finding.severity,
                file: 'public/.well-known/ard.json',
                message: finding.message,
                suggestion: finding.suggestion,
            });
        }
    }

    return findings;
};
