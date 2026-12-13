import { describe, it, expect } from 'vitest';

import {
    buildAnimationItems,
    buildColorItem,
    buildComponentItems,
    buildTypographyItem,
    safeCssValue,
} from '../lib/add-menu-item-builders.js';
import { parseDesignMd } from '../lib/parse-design-md.js';

function html(item: { presentation?: { type: string; html?: string } }): string {
    return (item.presentation as { html: string }).html;
}

const HOSTILE = '"><img src=x onerror=alert(1)>';

describe('safeCssValue', () => {
    it('keeps ordinary CSS values, including quoted font names', () => {
        expect(
            ['#fff', '1.5rem', '"Playfair Display", serif', 'clamp(1rem, 2vw, 2rem)', 600].map(
                safeCssValue,
            ),
        ).toEqual(['#fff', '1.5rem', '"Playfair Display", serif', 'clamp(1rem, 2vw, 2rem)', '600']);
    });

    it('drops values that could leave their declaration or rule', () => {
        expect(
            [
                'red;position:fixed',
                '1s} body{display:none',
                '</style><script>',
                'a\\62 c',
                'x\ny',
            ].map(safeCssValue),
        ).toEqual(['', '', '', '', '']);
    });
});

describe('preview HTML with untrusted DESIGN.md values (DL#270)', () => {
    it('typography: a hostile font family cannot leave the style attribute', () => {
        const item = buildTypographyItem('body', { fontFamily: HOSTILE, fontSize: '16px' }, 'DS');
        expect(html(item)).toEqual(
            '<div><style>@scope {  }</style><div style="font-family:sans-serif;">\n' +
                '  <div style="font-size:16px;margin:0;">The quick brown fox</div>\n' +
                '  <div style="font-size:10px;color:#888;margin-top:6px;font-family:monospace;">body: &quot;&gt;&lt;img src=x onerror=alert(1)&gt;, 16px</div>\n' +
                '</div></div>',
        );
    });

    it('typography: a quoted font family is escaped, not dropped', () => {
        const item = buildTypographyItem('h1', { fontFamily: '"Playfair Display"' }, 'DS');
        expect(html(item).split('\n')[1]).toEqual(
            '  <div style="font-family:&quot;Playfair Display&quot;,sans-serif;margin:0;">The quick brown fox</div>',
        );
    });

    it('color: a value with a quote is dropped from the swatch style and escaped in the label', () => {
        const item = buildColorItem('bg', HOSTILE, 'DS');
        expect(html(item).split('\n').slice(1, 3)).toEqual([
            '  <div style="width:40px;height:40px;border-radius:6px;background:;border:1px solid rgba(0,0,0,0.1);"></div>',
            '  <div style="font-size:10px;color:#888;font-family:monospace;">&quot;&gt;&lt;img src=x onerror=alert(1)&gt;</div>',
        ]);
    });

    it('components and animations: hostile property names and values are dropped', () => {
        const tokens = parseDesignMd(
            [
                '---',
                'animations:',
                "  fade: { duration: '1s} body{display:none', easing: ease-in }",
                'components:',
                '  card:',
                "    'x\"><b': red",
                "    backgroundColor: 'red;position:fixed'",
                '    textColor: "#111"',
                '---',
                '',
            ].join('\n'),
        )!;
        const component = html(buildComponentItems(tokens, 'DS')[0]!);
        expect(component.split('\n')[1]!.split('>')[0]).toEqual(
            '  <div style="color:#111;padding:8px 16px;display:inline-block;font-size:13px;min-width:80px;text-align:center;"',
        );
        const animation = html(buildAnimationItems(tokens, 'DS')[0]!);
        expect(animation.slice(0, animation.indexOf('</style>'))).toEqual(
            '<div><style>@scope { .anim-preview { width:40px;height:40px;border-radius:6px;background:#8b5cf6;transition:transform 300ms ease-in;cursor:pointer; } .anim-preview:hover { transform:scale(1.3); } }',
        );
    });
});
