import { describe, it, expect } from 'vitest';

import type { DesignMdTarget } from '../../../lib/design-md-sources.js';
import {
    defaultSource,
    reviewView,
    sourceTabs,
    targetRows,
} from '../../../lib/pages/settings/design-md-import.js';

const ROOT: DesignMdTarget = { dir: '', designMdPath: 'DESIGN.md', exists: true };
const PAGES: DesignMdTarget = {
    dir: 'src/pages',
    designMdPath: 'src/pages/DESIGN.md',
    exists: false,
};
const SLUG: DesignMdTarget = {
    dir: 'src/pages/shop/[slug]',
    designMdPath: 'src/pages/shop/[slug]/DESIGN.md',
    exists: false,
    parent: 'src/pages/shop/DESIGN.md',
};
const SHOP: DesignMdTarget = {
    dir: 'src/pages/shop',
    designMdPath: 'src/pages/shop/DESIGN.md',
    exists: false,
    parent: 'DESIGN.md',
};

describe('design-md-import', () => {
    it('lists locations as routes (replace/new) and marks the selected one', () => {
        expect(targetRows([ROOT, PAGES, SHOP, SLUG], 'src/pages/shop')).toEqual([
            { rowKey: '', label: 'Project root', meta: 'replace', rowClass: 'import-row' },
            { rowKey: 'src/pages', label: '/', meta: 'new', rowClass: 'import-row' },
            {
                rowKey: 'src/pages/shop',
                label: '/shop',
                meta: 'new',
                rowClass: 'import-row import-row--selected',
            },
            {
                rowKey: 'src/pages/shop/[slug]',
                label: '/shop/[slug]',
                meta: 'new',
                rowClass: 'import-row',
            },
        ]);
    });

    it('defaults to the parent copy when there is a parent, else seeds', () => {
        expect([defaultSource(SHOP), defaultSource(ROOT)]).toEqual(['parent', 'seed']);
    });

    it('disables the parent tab without a parent, and every tab without a location', () => {
        expect(
            sourceTabs(ROOT, 'seed').map((tab) => [tab.label, tab.rowClass, tab.disabled]),
        ).toEqual([
            ['Copy of parent', 'import-tab', true],
            ['Seeds', 'import-tab import-tab--active', false],
            ['Upload', 'import-tab', false],
        ]);
        expect(sourceTabs(SHOP, 'parent')[0]).toEqual({
            rowKey: 'parent',
            label: 'Copy of Project root',
            rowClass: 'import-tab import-tab--active',
            disabled: false,
        });
        expect(sourceTabs(undefined, 'seed').map((tab) => tab.disabled)).toEqual([
            true,
            true,
            true,
        ]);
        expect(sourceTabs(SLUG, 'parent')[0]!.label).toEqual('Copy of /shop');
    });

    it('summarizes counts and removed tokens for the review card', () => {
        expect(
            reviewView(
                {
                    ok: true,
                    name: 'Dark',
                    counts: {
                        colors: 8,
                        typography: 4,
                        spacing: 5,
                        rounded: 0,
                        breakpoints: 2,
                        animations: 0,
                        components: 2,
                    },
                    tokenCount: 21,
                    removedTokens: ['colors.sale', 'spacing.md'],
                    instructionsPreview: '# Dark',
                },
                'Seed: dark',
            ),
        ).toEqual({
            ok: true,
            title: 'Dark',
            counts: '8 colors · 4 typography · 5 spacing · 2 breakpoints · 2 components',
            removed: 'Replacing removes 2 token(s): colors.sale, spacing.md',
            instructions: '# Dark',
            error: '',
        });
        expect(reviewView({ ok: false, reason: 'No YAML frontmatter' }, 'Upload: x.md')).toEqual({
            ok: false,
            title: 'Upload: x.md',
            counts: '',
            removed: '',
            instructions: '',
            error: 'No YAML frontmatter',
        });
    });
});
