import { maskSource } from '../lib';

describe('maskSource', () => {
    it('keeps length and line count', () => {
        const src = "a('x\\'y'); // c\n/* b\n */ const t = `q${ `z` }w`; /re\\/[/]x/g.test(s);\n";
        const masked = maskSource(src);
        expect(masked.length).toBe(src.length);
        expect(masked.split('\n').length).toBe(src.split('\n').length);
    });

    it('blanks string, comment and regex text but keeps template expressions', () => {
        const masked = maskSource("f('confirm(') // alert(\nx = `a${ g(1) }b` + /p(/g");
        const blank = (n: number) => ' '.repeat(n);
        expect(masked).toBe(
            `f('${blank(8)}') ${blank(9)}\nx = \`${blank(1)}\${ g(1) }${blank(1)}\` + /${blank(2)}/g`,
        );
    });

    /**
     * Bug: the masker copied the source by code point but indexed it by UTF-16 unit, so every
     * character outside the Basic Multilingual Plane (emoji) shifted the masking by one.
     */
    it('keeps the length of a source that contains emoji', () => {
        const source = "const done = '✅ Saved 🎉🎉'; // 🎉 note\nconst t = `🎉 ${x}`;";
        expect(maskSource(source).length).toEqual(source.length);
    });
});
