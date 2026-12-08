import { analyzeExportedTypes, createTypeAnalyzer } from '../lib';
import path from 'path';
import os from 'os';
import fs from 'fs';

import {
    JayArrayType,
    JayBoolean,
    JayComponentApiMember,
    JayComponentType,
    JayElementConstructorType,
    JayElementType,
    JayNumber,
    JayObjectType,
    JayString,
    JayUnknown,
} from '@jay-framework/compiler-shared';

describe('typescript-compiler', () => {
    const O1 = new JayObjectType('O1', {
        s2: JayString,
        n2: JayNumber,
    });
    const A1 = new JayObjectType('A1', {
        s3: JayString,
        n3: JayNumber,
    });

    const FIXTURES = './test/fixtures';
    const TSCONFIG = FIXTURES + '/tsconfig.json';

    // todo no need to extract types from element files
    describe.skip('extract types from element files', () => {
        it('should extract types from an element file', () => {
            let types = analyzeExportedTypes(FIXTURES + '/basics/attributes/generated-element.ts', {
                relativePath: TSCONFIG,
            });

            expect(types).toEqual(
                expect.arrayContaining([
                    new JayElementConstructorType('render', 'AttributesElement'),
                    new JayElementType('AttributesElement'),
                    new JayObjectType('AttributesElementRefs', {}),
                    new JayObjectType('AttributesViewState', {
                        text: JayString,
                        text2: JayString,
                        text3: JayString,
                        bool1: JayBoolean,
                        color: JayString,
                    }),
                ]),
            );
        });

        it('should extract types from a element file, adding .ts extension automatically', () => {
            let types = analyzeExportedTypes(FIXTURES + '/basics/attributes/generated-element', {
                relativePath: TSCONFIG,
            });

            expect(types).toEqual(
                expect.arrayContaining([
                    new JayElementConstructorType('render', 'AttributesElement'),
                    new JayElementType('AttributesElement'),
                    new JayObjectType('AttributesElementRefs', {}),
                    new JayObjectType('AttributesViewState', {
                        text: JayString,
                        text2: JayString,
                        text3: JayString,
                        bool1: JayBoolean,
                        color: JayString,
                    }),
                ]),
            );
        });
    });

    // todo no need to extract types from element definition files
    describe.skip('extract types from element definition files', () => {
        it('should extract types from an element definition file', () => {
            let types = analyzeExportedTypes(FIXTURES + '/basics/data-types/generated-element', {
                relativePath: TSCONFIG,
            });

            expect(types).toEqual(
                expect.arrayContaining([
                    new JayElementConstructorType('render', 'DataTypesElement'),
                    new JayElementType('DataTypesElement'),
                    new JayObjectType('DataTypesElementRefs', {}),
                    O1,
                    A1,
                    new JayObjectType('DataTypesViewState', {
                        s1: JayString,
                        n1: JayNumber,
                        b1: JayBoolean,
                        o1: O1,
                        a1: new JayArrayType(A1),
                    }),
                ]),
            );
        });

        it('should extract types from a definition file, auto adding .d.ts', () => {
            let types = analyzeExportedTypes(FIXTURES + '/basics/data-types/generated-element', {
                relativePath: TSCONFIG,
            });

            expect(types).toEqual(
                expect.arrayContaining([
                    new JayElementConstructorType('render', 'DataTypesElement'),
                    new JayElementType('DataTypesElement'),
                    new JayObjectType('DataTypesElementRefs', {}),
                    O1,
                    A1,
                    new JayObjectType('DataTypesViewState', {
                        s1: JayString,
                        n1: JayNumber,
                        b1: JayBoolean,
                        o1: O1,
                        a1: new JayArrayType(A1),
                    }),
                ]),
            );
        });
    });

    describe('extract types from component files', () => {
        it('component using makeJayComponent', () => {
            let types = analyzeExportedTypes(FIXTURES + '/components/counter/counter', {
                relativePath: TSCONFIG,
            });

            expect(types).toEqual(
                expect.arrayContaining([
                    new JayObjectType('CounterProps', {
                        initialValue: JayNumber,
                    }),
                    new JayComponentType('Counter', [
                        new JayComponentApiMember('onChange', true),
                        new JayComponentApiMember('reset', false),
                    ]),
                ]),
            );
        });

        it('component with explicit written component constructor', () => {
            let types = analyzeExportedTypes(FIXTURES + '/components/imports/component1', {
                relativePath: TSCONFIG,
            });

            expect(types).toEqual(expect.arrayContaining([new JayComponentType('comp1', [])]));
        });

        it('component with explicit written component constructor and type', () => {
            let types = analyzeExportedTypes(
                FIXTURES + '/components/recursive-components-2/tree-node.d.ts',
                {
                    relativePath: TSCONFIG,
                },
            );

            let node = new JayObjectType('Node', {
                id: JayString,
                name: JayString,
                firstChild: undefined,
                children: undefined,
            });
            node.props.firstChild = node;
            node.props.children = new JayArrayType(node);

            expect(types).toEqual(
                expect.arrayContaining([
                    new JayObjectType('TreeNode', {}),
                    new JayComponentType('treeNode', []),
                    node,
                ]),
            );
        });

        it('component using makeJayStackComponent', () => {
            let types = analyzeExportedTypes(FIXTURES + '/components/stack-header/stack-header', {
                relativePath: TSCONFIG,
            });

            expect(types).toEqual([new JayComponentType('StackHeader', [], true)]);
        });

        it('component using a two-step makeJayStackComponent builder', () => {
            let types = analyzeExportedTypes(
                FIXTURES + '/components/stack-header-two-step/stack-header-two-step',
                {
                    relativePath: TSCONFIG,
                },
            );

            expect(types).toEqual([new JayComponentType('StackHeaderTwoStep', [], true)]);
        });

        it('recursive component', () => {
            let types = analyzeExportedTypes(
                FIXTURES + '/components/recursive-components/tree-node',
                {
                    relativePath: TSCONFIG,
                },
            );

            let nodeType = new JayObjectType('Node', {
                id: JayString,
                name: JayString,
                firstChild: JayUnknown,
                children: new JayArrayType(JayUnknown),
            });
            nodeType.props.firstChild = nodeType;
            nodeType.props.children = new JayArrayType(nodeType);

            expect(types).toEqual(
                expect.arrayContaining([new JayComponentType('TreeNode', []), nodeType]),
            );
        });
    });
});

/**
 * Bug: noteFileChanged throws for a file that was just deleted (DL#263).
 * Found in: the dev-server watcher calls it on `unlink` of a page.ts; `autoAddExtension` throws
 *   "File not found", surfacing as an unhandled rejection in the dev server.
 * Expected: noting a removed file is accepted (the LanguageService re-reads it as missing).
 * Actual: throws `File not found`.
 */
describe('TypeAnalyzer.noteFileChanged', () => {
    const RECREATED = path.resolve('./test/fixtures/recreated');

    function copyToTempFile(fixture: string): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jay-recreated-'));
        const file = path.join(dir, 'item.ts');
        fs.copyFileSync(path.join(RECREATED, fixture), file);
        return file;
    }

    it('should accept a file that no longer exists', () => {
        const analyzer = createTypeAnalyzer();
        const removedFile = path.join(os.tmpdir(), 'jay-removed-component-does-not-exist.ts');
        expect(() => analyzer.noteFileChanged(removedFile)).not.toThrow();
    });

    it('should analyze the new content after delete + recreate', () => {
        const analyzer = createTypeAnalyzer();
        const file = copyToTempFile('before.ts');
        try {
            expect(analyzer.analyze(file)).toEqual([
                new JayObjectType('Item', { name: JayString }),
            ]);

            fs.rmSync(file);
            analyzer.noteFileChanged(file);
            fs.copyFileSync(path.join(RECREATED, 'after.ts'), file);
            analyzer.noteFileChanged(file);

            expect(analyzer.analyze(file)).toEqual([
                new JayObjectType('Item', { count: JayNumber }),
            ]);
        } finally {
            fs.rmSync(path.dirname(file), { recursive: true, force: true });
        }
    });
});
