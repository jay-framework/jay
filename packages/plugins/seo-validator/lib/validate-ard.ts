import path from 'path';
import { promises as fsp } from 'fs';

/**
 * ARD (Agentic Resource Discovery) validation — DL#214.
 *
 * `/.well-known/ard.json` is **author/agent responsibility** (not generated): the framework's job
 * is a presence nudge + a correctness check against the pinned ARD v0.91 "Proposal" shape
 * (https://agenticresourcediscovery.org/spec). Canonical path is `ard.json`; the predecessor
 * `ai-catalog.json` is served as an alias (a plain copy), so validation treats `ard.json` as the
 * source of truth and warns when only the alias is present or the two differ.
 *
 * We validate the shape structurally rather than bundling a JSON Schema + validator dependency —
 * v0.91 is a moving target, and the required/`oneOf` rules are small and explicit here.
 */

export interface ArdFinding {
    message: string;
    severity: 'error' | 'warning';
    suggestion?: string;
}

/**
 * ARD entry identifier (DL#256, ARD Appendix C): `urn:air:<publisher>:<name>[:<kind>]`.
 * `<publisher>` is a lowercase FQDN (must contain a dot) — stricter than the spec's `[a-zA-Z0-9.-]`
 * on purpose (DNS is case-insensitive; one spelling per publisher). `<name>`/`<kind>` use the spec's
 * segment grammar (`/` and `.` may organize names). More than three components is invalid.
 */
const SEG = String.raw`(?:[A-Za-z0-9._~!$&'()*+,;=@/-]|%[0-9A-Fa-f]{2})+`;
const URN_PATTERN = new RegExp(
    String.raw`^urn:air:([a-z0-9-]+(?:\.[a-z0-9-]+)+):(${SEG})(?::(${SEG}))?$`,
);
/** The only AI Catalog `specVersion` (closed enum in `ai-catalog.schema.json`). */
const AI_CATALOG_SPEC_VERSION = '1.0';
/** A loose IANA media-type check (e.g. `application/mcp-server-card+json`). */
const MEDIA_TYPE_PATTERN = /^[a-z]+\/[A-Za-z0-9.+-]+$/;

const ARD_SUGGEST = 'See developer/seo-guide.md (ARD v0.91) for the schema and a worked example.';

export interface ValidateArdOptions {
    /**
     * True when `ai-catalog.json` (the AI Catalog alias) is published. Its schema requires
     * `specVersion: "1.0"`, so a missing/wrong value is an error then, and a warning otherwise.
     */
    hasAlias?: boolean;
    /** `.jay` `site.baseUrl` — when set, URN publishers are checked against its host. */
    baseUrl?: string;
}

/** The `<publisher>` domain of a valid ARD identifier, or `undefined`. */
export function ardPublisher(identifier: string): string | undefined {
    return URN_PATTERN.exec(identifier)?.[1];
}

/**
 * Extract the trust domain from a `trustManifest.identity` (SPIFFE, DID or FQDN URI — ard.cddl).
 * Returns `undefined` for forms with no domain (e.g. `did:key:…`), which are not alignment-checked.
 */
export function trustIdentityDomain(identity: string): string | undefined {
    const id = identity.trim();
    const didWeb = /^did:web:([^:/?#]+)/i.exec(id);
    if (didWeb) return decodeURIComponent(didWeb[1]).split(':')[0].toLowerCase();
    if (/^did:/i.test(id)) return undefined;
    const uri = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(id);
    if (uri)
        return uri[1]
            .replace(/^[^@]*@/, '')
            .replace(/:\d+$/, '')
            .toLowerCase();
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(id)) return id.toLowerCase();
    return undefined;
}

/** True when `a` equals `b` or is a subdomain of it. */
function isSameOrSubdomain(a: string, b: string): boolean {
    return a === b || a.endsWith('.' + b);
}

function hostOf(url: string): string | undefined {
    try {
        return new URL(url).hostname.toLowerCase();
    } catch {
        return undefined;
    }
}

/** Validate a parsed ARD document (`{ entries: ArdEntry[] }`). Returns structural findings. */
export function validateArdDocument(doc: unknown, options: ValidateArdOptions = {}): ArdFinding[] {
    const findings: ArdFinding[] = [];

    if (!doc || typeof doc !== 'object') {
        return [
            {
                message: 'ard.json must be a JSON object with an `entries` array.',
                severity: 'error',
                suggestion: ARD_SUGGEST,
            },
        ];
    }

    const entries = (doc as any).entries;
    if (!Array.isArray(entries)) {
        return [
            {
                message: 'ard.json is missing the required `entries` array.',
                severity: 'error',
                suggestion: ARD_SUGGEST,
            },
        ];
    }

    // DL#256 — the AI Catalog alias has a closed top level that requires `specVersion: "1.0"`.
    // ARD itself does not require it, so only warn when there is no alias.
    const specVersion = (doc as any).specVersion;
    if (specVersion !== AI_CATALOG_SPEC_VERSION) {
        const problem =
            specVersion === undefined
                ? 'is missing `specVersion`'
                : `has \`specVersion: ${JSON.stringify(specVersion)}\``;
        findings.push(
            options.hasAlias
                ? {
                      message: `ard.json ${problem} — ai-catalog.json (a copy of ard.json) requires \`"specVersion": "${AI_CATALOG_SPEC_VERSION}"\`.`,
                      severity: 'error',
                      suggestion: ARD_SUGGEST,
                  }
                : {
                      message: `ard.json ${problem} — add \`"specVersion": "${AI_CATALOG_SPEC_VERSION}"\` so the same file is also a valid AI Catalog (ai-catalog.json alias).`,
                      severity: 'warning',
                      suggestion: ARD_SUGGEST,
                  },
        );
    }

    const siteHost = options.baseUrl ? hostOf(options.baseUrl) : undefined;

    entries.forEach((entry: any, i: number) => {
        const at = `ard.json entries[${i}]`;
        if (!entry || typeof entry !== 'object') {
            findings.push({ message: `${at} must be an object.`, severity: 'error' });
            return;
        }

        const publisher =
            typeof entry.identifier === 'string' ? ardPublisher(entry.identifier) : undefined;
        if (!publisher) {
            findings.push({
                message: `${at}.identifier must be urn:air:<publisher-domain>:<name>[:<kind>] with a lowercase publisher domain (e.g. urn:air:example.com:docs:index).`,
                severity: 'error',
                suggestion: ARD_SUGGEST,
            });
        } else if (siteHost && !isSameOrSubdomain(siteHost, publisher)) {
            findings.push({
                message: `${at}.identifier publisher "${publisher}" is neither the site.baseUrl host "${siteHost}" nor a parent domain of it.`,
                severity: 'warning',
                suggestion: ARD_SUGGEST,
            });
        }
        if (typeof entry.displayName !== 'string' || entry.displayName.trim() === '') {
            findings.push({
                message: `${at}.displayName is required.`,
                severity: 'error',
            });
        }
        if (typeof entry.type !== 'string' || !MEDIA_TYPE_PATTERN.test(entry.type)) {
            findings.push({
                message: `${at}.type must be an IANA media type (e.g. application/mcp-server-card+json).`,
                severity: 'error',
            });
        }

        const hasUrl = entry.url !== undefined;
        const hasData = entry.data !== undefined;
        if (hasUrl === hasData) {
            findings.push({
                message: `${at} must have exactly one of \`url\` or \`data\`.`,
                severity: 'error',
            });
        }

        // DL#256 — trustManifest is optional; when present ARD requires `identity`, and its trust
        // domain MUST align with the URN publisher (§4.5.1).
        const tm = entry.trustManifest;
        if (tm !== undefined) {
            if (!tm || typeof tm !== 'object' || Array.isArray(tm)) {
                findings.push({
                    message: `${at}.trustManifest must be an object.`,
                    severity: 'error',
                });
            } else if (typeof tm.identity !== 'string' || tm.identity.trim() === '') {
                findings.push({
                    message: `${at}.trustManifest.identity is required (a SPIFFE ID, DID, or FQDN URI).`,
                    severity: 'error',
                });
            } else if (publisher) {
                const domain = trustIdentityDomain(tm.identity);
                if (domain && !isSameOrSubdomain(domain, publisher)) {
                    findings.push({
                        message: `${at}.trustManifest.identity domain "${domain}" does not align with the identifier publisher "${publisher}" (ARD §4.5.1).`,
                        severity: 'warning',
                    });
                }
            }
        }

        // representativeQueries is a SHOULD (2–5) — agents rely on it for semantic discovery.
        const rq = entry.representativeQueries;
        if (rq === undefined) {
            findings.push({
                message: `${at} is missing representativeQueries (2–5 recommended) — agents may not surface this resource.`,
                severity: 'warning',
                suggestion: ARD_SUGGEST,
            });
        } else if (!Array.isArray(rq) || rq.length < 2 || rq.length > 5) {
            findings.push({
                message: `${at}.representativeQueries should list 2–5 example queries.`,
                severity: 'warning',
            });
        }
    });

    return findings;
}

export interface ArdCheckResult {
    findings: ArdFinding[];
    /** True when neither ard.json nor the ai-catalog.json alias exists. */
    absent: boolean;
}

/**
 * Check a project's `public/.well-known/` for ard.json (canonical) + ai-catalog.json (alias):
 *  - the alias present → `specVersion: "1.0"` is required (DL#256),
 *  - neither present → `absent: true` (caller emits the presence nudge),
 *  - ard.json present → parse + structurally validate it,
 *  - only ai-catalog.json present → warn to add/rename to ard.json, but still validate it,
 *  - both present but differing → warn (they should be copies).
 */
export async function checkArdFiles(
    projectRoot: string,
    options: { baseUrl?: string } = {},
): Promise<ArdCheckResult> {
    const wellKnown = path.resolve(projectRoot, 'public/.well-known');
    const ardPath = path.join(wellKnown, 'ard.json');
    const aliasPath = path.join(wellKnown, 'ai-catalog.json');

    const ardRaw = await readIfExists(ardPath);
    const aliasRaw = await readIfExists(aliasPath);

    if (ardRaw === null && aliasRaw === null) {
        return { findings: [], absent: true };
    }

    const findings: ArdFinding[] = [];

    if (ardRaw === null && aliasRaw !== null) {
        findings.push({
            message:
                'Only public/.well-known/ai-catalog.json found — ARD renamed this to ard.json. Add ard.json (keep ai-catalog.json as a copy for older clients).',
            severity: 'warning',
            suggestion: ARD_SUGGEST,
        });
    } else if (ardRaw !== null && aliasRaw !== null && ardRaw.trim() !== aliasRaw.trim()) {
        findings.push({
            message:
                'public/.well-known/ard.json and ai-catalog.json differ — the alias should be a copy of ard.json.',
            severity: 'warning',
        });
    }

    // Validate whichever canonical content we have (prefer ard.json, else the alias).
    const canonicalRaw = ardRaw ?? aliasRaw!;
    let parsed: unknown;
    try {
        parsed = JSON.parse(canonicalRaw);
    } catch (e: any) {
        findings.push({
            message: `${ardRaw !== null ? 'ard.json' : 'ai-catalog.json'} is not valid JSON: ${e.message}`,
            severity: 'error',
        });
        return { findings, absent: false };
    }

    findings.push(
        ...validateArdDocument(parsed, { hasAlias: aliasRaw !== null, baseUrl: options.baseUrl }),
    );
    return { findings, absent: false };
}

async function readIfExists(p: string): Promise<string | null> {
    try {
        return await fsp.readFile(p, 'utf8');
    } catch {
        return null;
    }
}
