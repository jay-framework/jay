import { describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { validateArdDocument, checkArdFiles, trustIdentityDomain } from '../lib/validate-ard.js';

// DL#214 — ARD (Agentic Resource Discovery) structural validation. Asserts on returned findings.

const VALID_ENTRY = {
    identifier: 'urn:air:example.com:weather:node',
    displayName: 'Weather Data Node',
    type: 'application/mcp-server-card+json',
    url: 'https://api.example.com/mcp/weather.json',
    representativeQueries: ['weather in Paris', 'forecast for tomorrow'],
};

describe('validateArdDocument (DL#214)', () => {
    it('accepts a well-formed document', () => {
        expect(validateArdDocument({ specVersion: '1.0', entries: [VALID_ENTRY] })).toEqual([]);
    });

    it('errors when the top level is not an object with entries', () => {
        expect(validateArdDocument(null)[0].severity).toBe('error');
        expect(validateArdDocument({})[0].message).toEqual(expect.stringContaining('entries'));
    });

    it('errors on a bad URN identifier', () => {
        const findings = validateArdDocument({
            specVersion: '1.0',
            entries: [{ ...VALID_ENTRY, identifier: 'weather-node' }],
        });
        expect(
            findings.some((f) => f.severity === 'error' && f.message.includes('identifier')),
        ).toBe(true);
    });

    it('errors when displayName or type is missing/invalid', () => {
        const findings = validateArdDocument({
            specVersion: '1.0',
            entries: [{ ...VALID_ENTRY, displayName: '', type: 'not-a-media-type' }],
        });
        expect(findings.some((f) => f.message.includes('displayName'))).toBe(true);
        expect(findings.some((f) => f.message.includes('IANA media type'))).toBe(true);
    });

    it('errors when neither or both of url/data are present', () => {
        const neither = validateArdDocument({
            specVersion: '1.0',
            entries: [{ ...VALID_ENTRY, url: undefined }],
        });
        expect(neither.some((f) => f.message.includes('exactly one'))).toBe(true);

        const both = validateArdDocument({
            specVersion: '1.0',
            entries: [{ ...VALID_ENTRY, data: { x: 1 } }],
        });
        expect(both.some((f) => f.message.includes('exactly one'))).toBe(true);
    });

    it('warns (not errors) on missing representativeQueries', () => {
        const findings = validateArdDocument({
            specVersion: '1.0',
            entries: [{ ...VALID_ENTRY, representativeQueries: undefined }],
        });
        expect(findings).toHaveLength(1);
        expect(findings[0].severity).toBe('warning');
        expect(findings[0].message).toEqual(expect.stringContaining('representativeQueries'));
    });

    it('accepts an entry using data instead of url', () => {
        const findings = validateArdDocument({
            specVersion: '1.0',
            entries: [{ ...VALID_ENTRY, url: undefined, data: { cards: [] } }],
        });
        expect(findings).toEqual([]);
    });

    // DL#256 — spec grammar: urn:air:<publisher-fqdn>:<name>[:<kind>]
    it.each(['urn:air:jay-framework.dev:docs:index', 'urn:air:example.com:skills/jay'])(
        'accepts the spec URN %s',
        (identifier) => {
            expect(
                validateArdDocument({
                    specVersion: '1.0',
                    entries: [{ ...VALID_ENTRY, identifier }],
                }),
            ).toEqual([]);
        },
    );

    it.each([
        'urn:air:jay-framework:docs:index', // publisher is not an FQDN
        'urn:air:example.com:a:b:c', // four components
        'urn:air:Example.com:docs', // uppercase publisher
        'urn:air:example.com', // no name
    ])('rejects the URN %s', (identifier) => {
        expect(
            validateArdDocument({
                specVersion: '1.0',
                entries: [{ ...VALID_ENTRY, identifier }],
            }),
        ).toEqual([
            {
                message:
                    'ard.json entries[0].identifier must be urn:air:<publisher-domain>:<name>[:<kind>] with a lowercase publisher domain (e.g. urn:air:example.com:docs:index).',
                severity: 'error',
                suggestion: expect.any(String),
            },
        ]);
    });

    it('warns when specVersion is missing and there is no ai-catalog.json alias', () => {
        const findings = validateArdDocument({ entries: [VALID_ENTRY] });
        expect(findings.map((f) => f.severity)).toEqual(['warning']);
        expect(findings[0].message).toEqual(expect.stringMatching(/specVersion/));
    });

    it('errors when specVersion is missing or wrong and the ai-catalog.json alias exists', () => {
        expect(
            validateArdDocument({ entries: [VALID_ENTRY] }, { hasAlias: true }).map(
                (f) => f.severity,
            ),
        ).toEqual(['error']);
        expect(
            validateArdDocument(
                { specVersion: '0.9', entries: [VALID_ENTRY] },
                { hasAlias: true },
            ).map((f) => f.severity),
        ).toEqual(['error']);
    });

    it('warns when the URN publisher is not the site.baseUrl host or a parent of it', () => {
        const doc = { specVersion: '1.0', entries: [VALID_ENTRY] };
        expect(validateArdDocument(doc, { baseUrl: 'https://www.example.com' })).toEqual([]);
        expect(validateArdDocument(doc, { baseUrl: 'https://example.com/' })).toEqual([]);
        const findings = validateArdDocument(doc, { baseUrl: 'https://other.dev' });
        expect(findings.map((f) => f.severity)).toEqual(['warning']);
        expect(findings[0].message).toEqual(expect.stringMatching(/other\.dev/));
    });

    it('errors on a trustManifest without identity', () => {
        const findings = validateArdDocument({
            specVersion: '1.0',
            entries: [{ ...VALID_ENTRY, trustManifest: { signature: 'x' } }],
        });
        expect(findings).toEqual([
            {
                message:
                    'ard.json entries[0].trustManifest.identity is required (a SPIFFE ID, DID, or FQDN URI).',
                severity: 'error',
            },
        ]);
    });

    it('warns when the trustManifest identity does not align with the publisher', () => {
        const aligned = validateArdDocument({
            specVersion: '1.0',
            entries: [
                { ...VALID_ENTRY, trustManifest: { identity: 'spiffe://example.com/weather' } },
            ],
        });
        expect(aligned).toEqual([]);

        const misaligned = validateArdDocument({
            specVersion: '1.0',
            entries: [{ ...VALID_ENTRY, trustManifest: { identity: 'did:web:evil.com' } }],
        });
        expect(misaligned).toEqual([
            {
                message:
                    'ard.json entries[0].trustManifest.identity domain "evil.com" does not align with the identifier publisher "example.com" (ARD §4.5.1).',
                severity: 'warning',
            },
        ]);
    });
});

describe('trustIdentityDomain (DL#256)', () => {
    it.each([
        ['spiffe://example.com/ns/weather', 'example.com'],
        ['https://API.example.com:8443/x', 'api.example.com'],
        ['did:web:example.com%3A3000:user', 'example.com'],
        ['example.com', 'example.com'],
        ['did:key:z6Mk', undefined],
    ])('%s → %s', (identity, domain) => {
        expect(trustIdentityDomain(identity)).toBe(domain);
    });
});

describe('checkArdFiles (DL#256)', () => {
    function project(files: Record<string, string>): string {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-ard-'));
        for (const [rel, content] of Object.entries(files)) {
            const full = path.join(root, 'public', '.well-known', rel);
            fs.mkdirSync(path.dirname(full), { recursive: true });
            fs.writeFileSync(full, content);
        }
        return root;
    }

    it('missing specVersion is an error when the ai-catalog.json alias is a copy', async () => {
        const doc = JSON.stringify({ entries: [VALID_ENTRY] });
        const result = await checkArdFiles(project({ 'ard.json': doc, 'ai-catalog.json': doc }));
        expect(result.findings.map((f) => f.severity)).toEqual(['error']);
    });

    it('missing specVersion is only a warning without the alias', async () => {
        const doc = JSON.stringify({ entries: [VALID_ENTRY] });
        const result = await checkArdFiles(project({ 'ard.json': doc }));
        expect(result.findings.map((f) => f.severity)).toEqual(['warning']);
    });

    it('a catalog with specVersion and its byte-copy alias is clean', async () => {
        const doc = JSON.stringify({ specVersion: '1.0', entries: [VALID_ENTRY] });
        const result = await checkArdFiles(project({ 'ard.json': doc, 'ai-catalog.json': doc }), {
            baseUrl: 'https://example.com',
        });
        expect(result).toEqual({ findings: [], absent: false });
    });
});
