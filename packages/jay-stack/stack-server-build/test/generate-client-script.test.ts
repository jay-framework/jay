import { describe, it, expect } from 'vitest';
import { generateClientScript, ProjectClientInitInfo, buildPageReloadHmrScript } from '../lib';
import { prettifyHtml } from '@jay-framework/compiler-shared';
import type { DevServerPagePart } from '../lib';
import type { PluginClientInitInfo } from '@jay-framework/stack-server-runtime';

/**
 * Helper to format HTML for consistent comparison.
 */
function formatHtml(html: string): string {
    return prettifyHtml(html);
}

/**
 * Helper to create a minimal DevServerPagePart for testing.
 * Only clientImport and clientPart are used by generateClientScript.
 */
function createPagePart(clientImport: string, clientPart: string): DevServerPagePart {
    return {
        compDefinition: {} as any, // Not used by generateClientScript
        clientImport,
        clientPart,
    };
}

/**
 * Helper to create a PluginClientInitInfo for testing.
 */
function createPluginInitInfo(
    name: string,
    importPath: string,
    initExport: string = 'init',
): PluginClientInitInfo {
    return { name, importPath, initExport };
}

describe('buildPageReloadHmrScript (DL#280)', () => {
    const prettify = (script: string) => formatHtml(`<script type="module">${script}</script>`);

    it('should reload only when the page route pattern is listed', () => {
        const script = buildPageReloadHmrScript('/products{/:category}');
        expect(prettify(script)).toEqual(
            prettify(`
            if (import.meta.hot) {
                import.meta.hot.on('jay:page-reload', (data) => {
                    if (data.routePatterns.includes("/products{/:category}")) {
                        console.info('[jay] page reload', data);
                        window.location.reload();
                    }
                });
                import.meta.hot.on('vite:beforeFullReload', (payload) => {
                    console.info('[jay] vite full-reload', payload);
                });
            }`),
        );
    });

    it('should reload on every event with reloadOnAnyPage', () => {
        const script = buildPageReloadHmrScript('/_errors/404', true);
        expect(prettify(script)).toEqual(
            prettify(`
            if (import.meta.hot) {
                import.meta.hot.on('jay:page-reload', (data) => {
                    if (true) {
                        console.info('[jay] page reload', data);
                        window.location.reload();
                    }
                });
                import.meta.hot.on('vite:beforeFullReload', (payload) => {
                    console.info('[jay] vite full-reload', payload);
                });
            }`),
        );
    });
});

describe('generateClientScript', () => {
    const baseJayHtmlPath = '/src/pages/index.jay-html';
    // Disable automation for these tests to focus on core functionality
    const noAutomation = { enableAutomation: false };

    describe('basic HTML structure', () => {
        it('should generate valid HTML with no parts', async () => {
            const html = await generateClientScript(
                {},
                {},
                [],
                baseJayHtmlPath,
                {},
                {},
                undefined,
                [],
                noAutomation,
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          
                          
                          import { render } from '/src/pages/index.jay-html';
                          
                          const viewState = {};
                          const fastCarryForward = {};
                          const trackByMap = {};

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });

        it('should include viewState and fastCarryForward', async () => {
            const viewState = { count: 5, name: 'test' };
            const fastCarryForward = { timestamp: 12345 };

            const html = await generateClientScript(
                viewState,
                fastCarryForward,
                [],
                baseJayHtmlPath,
                {},
                {},
                undefined,
                [],
                noAutomation,
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          
                          
                          import { render } from '/src/pages/index.jay-html';
                          
                          const viewState = {"count":5,"name":"test"};
                          const fastCarryForward = {"timestamp":12345};
                          const trackByMap = {};

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });

        it('should include trackByMap when provided', async () => {
            const trackByMap = { items: 'id' };
            const html = await generateClientScript(
                {},
                {},
                [],
                baseJayHtmlPath,
                trackByMap,
                {},
                undefined,
                [],
                noAutomation,
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          
                          
                          import { render } from '/src/pages/index.jay-html';
                          
                          const viewState = {};
                          const fastCarryForward = {};
                          const trackByMap = {"items":"id"};

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });
    });

    describe('page parts', () => {
        it('should generate imports for page parts', async () => {
            const parts: DevServerPagePart[] = [
                createPagePart(
                    'import { ProductCard } from "/src/components/product-card";',
                    '{ component: ProductCard, name: "product-card" }',
                ),
            ];

            const html = await generateClientScript(
                {},
                {},
                parts,
                baseJayHtmlPath,
                {},
                {},
                undefined,
                [],
                noAutomation,
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          
                          
                          import { render } from '/src/pages/index.jay-html';
                          import { ProductCard } from "/src/components/product-card";

                          const viewState = {};
                          const fastCarryForward = {};
                          const trackByMap = {};

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [
        { component: ProductCard, name: "product-card" }
        ], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });

        it('should generate multiple imports for multiple parts', async () => {
            const parts: DevServerPagePart[] = [
                createPagePart(
                    'import { ProductCard } from "/src/components/product-card";',
                    '{ component: ProductCard, name: "product-card" }',
                ),
                createPagePart(
                    'import { CartButton } from "/src/components/cart-button";',
                    '{ component: CartButton, name: "cart-button" }',
                ),
            ];

            const html = await generateClientScript(
                {},
                {},
                parts,
                baseJayHtmlPath,
                {},
                {},
                undefined,
                [],
                noAutomation,
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          
                          
                          import { render } from '/src/pages/index.jay-html';
                          import { ProductCard } from "/src/components/product-card";
import { CartButton } from "/src/components/cart-button";

                          const viewState = {};
                          const fastCarryForward = {};
                          const trackByMap = {};

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [
        { component: ProductCard, name: "product-card" },
        { component: CartButton, name: "cart-button" }
        ], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });
    });

    describe('makeJayInit plugin client init', () => {
        it('should import and call plugin JayInit with its serverData', async () => {
            const plugins: PluginClientInitInfo[] = [
                createPluginInitInfo('wix-stores', '@wix/wix-stores/lib/init', 'init'),
            ];
            const clientInitData = { 'wix-stores': { currency: 'USD' } };

            const html = await generateClientScript(
                {},
                {},
                [],
                baseJayHtmlPath,
                {},
                clientInitData,
                undefined,
                plugins,
                noAutomation,
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          import { init as jayInit0 } from "@wix/wix-stores/lib/init";
                          
                          import { render } from '/src/pages/index.jay-html';
                          
                          const viewState = {};
                          const fastCarryForward = {};
                          const trackByMap = {};

      // Plugin client initialization (in dependency order)
      if (typeof jayInit0._clientInit === 'function') {
        console.log('[DevServer] Running client init: wix-stores');
        await jayInit0._clientInit({"currency":"USD"});
      }
      
      // Project client initialization
      

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });

        it('should import and call multiple plugins in dependency order', async () => {
            const plugins: PluginClientInitInfo[] = [
                createPluginInitInfo('wix-auth', '@wix/auth/lib/init', 'init'),
                createPluginInitInfo('wix-stores', '@wix/stores/lib/init', 'storesInit'),
            ];
            const clientInitData = {
                'wix-auth': { clientId: 'abc' },
                'wix-stores': { currency: 'USD' },
            };

            const html = await generateClientScript(
                {},
                {},
                [],
                baseJayHtmlPath,
                {},
                clientInitData,
                undefined,
                plugins,
                noAutomation,
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          import { init as jayInit0 } from "@wix/auth/lib/init";
      import { storesInit as jayInit1 } from "@wix/stores/lib/init";
                          
                          import { render } from '/src/pages/index.jay-html';
                          
                          const viewState = {};
                          const fastCarryForward = {};
                          const trackByMap = {};

      // Plugin client initialization (in dependency order)
      if (typeof jayInit0._clientInit === 'function') {
        console.log('[DevServer] Running client init: wix-auth');
        await jayInit0._clientInit({"clientId":"abc"});
      }
      if (typeof jayInit1._clientInit === 'function') {
        console.log('[DevServer] Running client init: wix-stores');
        await jayInit1._clientInit({"currency":"USD"});
      }
      
      // Project client initialization
      

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });
    });

    describe('dev server base path (DL#276 B1)', () => {
        const plugins: PluginClientInitInfo[] = [
            createPluginInitInfo('wix-stores', '@wix/wix-stores/lib/init', 'init'),
        ];

        it('should point the action caller at the base in a script before the page script', async () => {
            const html = await generateClientScript(
                {},
                {},
                [],
                baseJayHtmlPath,
                {},
                { 'wix-stores': { currency: 'USD' } },
                undefined,
                plugins,
                { ...noAutomation, baseUrlPath: '/_target/' },
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import { setActionCallerOptions } from "@jay-framework/stack-client-runtime";
                          setActionCallerOptions({ baseUrl: "/_target" });
                        </script>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          
                          import { init as jayInit0 } from "@wix/wix-stores/lib/init";
                          
                          import { render } from '/src/pages/index.jay-html';
                          
                          const viewState = {};
                          const fastCarryForward = {};
                          const trackByMap = {};

      // Plugin client initialization (in dependency order)
      if (typeof jayInit0._clientInit === 'function') {
        console.log('[DevServer] Running client init: wix-stores');
        await jayInit0._clientInit({"currency":"USD"});
      }
      
      // Project client initialization
      

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });

        it('should emit the same page for base / as for no base', async () => {
            const generate = (options: object) =>
                generateClientScript(
                    {},
                    {},
                    [],
                    baseJayHtmlPath,
                    {},
                    {},
                    undefined,
                    plugins,
                    options,
                );
            expect(await generate({ ...noAutomation, baseUrlPath: '/' })).toEqual(
                await generate(noAutomation),
            );
        });

        it.each([
            [undefined, "fetch('/_jay/freeze'"],
            ['/', "fetch('/_jay/freeze'"],
            ['/_target/', "fetch('/_target/_jay/freeze'"],
        ])('should post the freeze for base %s to the based URL', async (baseUrlPath, expected) => {
            const html = await generateClientScript(
                {},
                {},
                [],
                baseJayHtmlPath,
                {},
                {},
                undefined,
                [],
                {
                    baseUrlPath,
                },
            );
            expect(html.match(/fetch\('[^']*_jay\/freeze'/g)).toEqual([expected]);
        });
    });

    describe('project init (makeJayInit pattern)', () => {
        it('should import and call project JayInit', async () => {
            const projectInit: ProjectClientInitInfo = {
                importPath: '/src/lib/init',
                initExport: 'init',
            };
            const clientInitData = { project: { theme: 'dark' } };

            const html = await generateClientScript(
                {},
                {},
                [],
                baseJayHtmlPath,
                {},
                clientInitData,
                projectInit,
                [],
                noAutomation,
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          
                          import { init as projectJayInit } from "/src/lib/init";
                          import { render } from '/src/pages/index.jay-html';
                          
                          const viewState = {};
                          const fastCarryForward = {};
                          const trackByMap = {};

                          // Plugin client initialization (in dependency order)
                          
                          
                          // Project client initialization
                          if (typeof projectJayInit._clientInit === 'function') {
                            console.log('[DevServer] Running client init: project');
                            const projectData = {"theme":"dark"};
                            await projectJayInit._clientInit(projectData);
                          }

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });
    });

    describe('full integration', () => {
        it('should generate complete page with plugins and project init', async () => {
            const viewState = { productId: 'prod-123' };
            const fastCarryForward = { userId: 'user-456' };
            const parts: DevServerPagePart[] = [
                createPagePart(
                    'import { ProductCard } from "/src/components/product-card";',
                    '{ component: ProductCard, name: "product-card" }',
                ),
            ];
            const trackByMap = { products: 'id' };
            const clientInitData = {
                project: { theme: 'dark' },
                'wix-stores': { currency: 'EUR' },
            };
            const projectInit: ProjectClientInitInfo = {
                importPath: '/src/lib/init',
                initExport: 'init',
            };
            const plugins: PluginClientInitInfo[] = [
                createPluginInitInfo('wix-stores', '@wix/stores/lib/init', 'init'),
            ];

            const html = await generateClientScript(
                viewState,
                fastCarryForward,
                parts,
                baseJayHtmlPath,
                trackByMap,
                clientInitData,
                projectInit,
                plugins,
                noAutomation,
            );

            expect(formatHtml(html)).toEqual(
                formatHtml(`
                    <!doctype html>
                    <html lang="en">
                      <head>
                        <meta charset="UTF-8" />
                        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                        <title>Vite + TS</title>
                      </head>
                      <body>
                        <div id="target"></div>
                        <script type="module">
                          import {makeCompositeJayComponent} from "@jay-framework/stack-client-runtime";
                          import { init as jayInit0 } from "@wix/stores/lib/init";
                          import { init as projectJayInit } from "/src/lib/init";
                          import { render } from '/src/pages/index.jay-html';
                          import { ProductCard } from "/src/components/product-card";

                          const viewState = {"productId":"prod-123"};
                          const fastCarryForward = {"userId":"user-456"};
                          const trackByMap = {"products":"id"};

                          // Plugin client initialization (in dependency order)
                          if (typeof jayInit0._clientInit === 'function') {
                            console.log('[DevServer] Running client init: wix-stores');
                            await jayInit0._clientInit({"currency":"EUR"});
                          }
                          
                          // Project client initialization
                          if (typeof projectJayInit._clientInit === 'function') {
                            console.log('[DevServer] Running client init: project');
                            const projectData = {"theme":"dark"};
                            await projectJayInit._clientInit(projectData);
                          }

                          const target = document.getElementById('target');
                          const pageComp = makeCompositeJayComponent(render, viewState, fastCarryForward, [
                            { component: ProductCard, name: "product-card" }
                          ], trackByMap)

                          const instance = pageComp({/* placeholder for page props */})
                          target.appendChild(instance.element.dom);
                        </script>
                      </body>
                    </html>
                `),
            );
        });
    });
});
