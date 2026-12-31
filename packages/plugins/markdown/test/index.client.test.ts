import { describe, it, expect } from 'vitest';
import * as client from '../lib/index.client.js';

describe('client entry', () => {
    it('exports every component that can be a <jay:…> region', () => {
        expect(Object.keys(client).sort()).toEqual(['markdownContent', 'markdownLive']);
    });

    it('has no server code of markdown-content, which renders at build time only', () => {
        expect(client.markdownContent.slowlyRender).toBeUndefined();
    });
});
