import {
    escapeForGrammar,
    escapeForJsString,
    escapeStaticAttrForJs,
} from '../../lib/jay-target/string-literal-escaping';

describe('string literal escaping (DL#250)', () => {
    describe('escapeForGrammar', () => {
        it('escapes backslash, single quote and backtick', () => {
            expect(escapeForGrammar("a\\b 'c' `d`")).toEqual("a\\\\b \\'c\\' \\`d\\`");
        });

        it('keeps whitespace raw so the grammar can collapse it', () => {
            expect(escapeForGrammar('first\n  second\r\n')).toEqual('first\n  second\r\n');
        });

        it('leaves double quotes and dollar signs untouched', () => {
            expect(escapeForGrammar('say "hi" $5')).toEqual('say "hi" $5');
        });
    });

    describe('escapeForJsString', () => {
        it('escapes backslash, single quote, newlines and line separators', () => {
            expect(escapeForJsString("a\\b 'c'\n\r  ")).toEqual(
                "a\\\\b \\'c\\'\\n\\r\\u2028\\u2029",
            );
        });
    });

    describe('escapeStaticAttrForJs', () => {
        it('HTML-encodes ampersand and double quote before escaping for JS', () => {
            expect(escapeStaticAttrForJs('it\'s "a" & \\b')).toEqual(
                "it\\'s &quot;a&quot; &amp; \\\\b",
            );
        });
    });
});
