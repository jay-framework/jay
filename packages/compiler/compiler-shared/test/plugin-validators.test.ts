import { describe, it, expect } from 'vitest';
import { servedHeadMeta, type JayHtmlHeadMeta } from '../lib';

describe('servedHeadMeta', () => {
    const served: JayHtmlHeadMeta = {
        lang: [{ kind: 'static', value: 'he' }],
        title: [{ kind: 'static', value: 'Shop' }],
        meta: [{ name: 'description', content: [{ kind: 'static', value: 'A shop' }] }],
        links: [{ rel: 'canonical', href: [{ kind: 'static', value: 'https://example.com/' }] }],
    };

    it('keeps lang, title, meta and links, and drops styles (DL#244, DL#275)', () => {
        expect(servedHeadMeta({ ...served, styles: ['body { margin: 0 }'] })).toStrictEqual(served);
    });

    it('adds no keys for an absent lang and title', () => {
        expect(servedHeadMeta({ meta: [], links: [], styles: [] })).toStrictEqual({
            meta: [],
            links: [],
        });
    });

    it('is undefined without head metadata', () => {
        expect(servedHeadMeta(undefined)).toBeUndefined();
    });
});
