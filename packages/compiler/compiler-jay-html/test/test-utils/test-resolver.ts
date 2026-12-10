import path from 'path';
import fs from 'fs';
import { WithValidations } from '@jay-framework/compiler-shared';
import {
    JAY_IMPORT_RESOLVER,
    createJayImportResolver,
    JayImportResolver,
    PluginComponentResolution,
} from '../../lib/jay-target/jay-import-resolver';
import { parseContract } from '../../lib';
import { Contract } from '../../lib';

/**
 * Test resolver that extends the default resolver with test plugin support.
 * This should ONLY be used in tests.
 *
 * DL#225: built over its own analysis context (`createJayImportResolver()`), not the module-global
 * `JAY_IMPORT_RESOLVER`, so a test's type-analysis state (a persistent LanguageService) is isolated and
 * doesn't leak across test files.
 */
export const TEST_IMPORT_RESOLVER: JayImportResolver = {
    ...createJayImportResolver(),
    loadPluginContract(
        pluginName: string,
        contractName: string,
        projectRoot: string,
    ): WithValidations<{ contract: Contract; contractPath: string }> {
        // Handle test plugins for test fixtures
        const testPluginMappings: Record<string, { dir: string; file: string }> = {
            'test-counter:counter': { dir: 'counter', file: 'counter' },
            'test-named-counter:named-counter': { dir: 'named-counter', file: 'named-counter' },
            'test-timer:timer': { dir: 'timer', file: 'timer' },
            'test-duplicate-ref:duplicate-ref-headless': {
                dir: 'duplicate-ref-headless',
                file: 'duplicate-ref-headless',
            },
            'test-product-card:product-card': { dir: 'product-card', file: 'product-card' },
            'test-rich-card:rich-card': { dir: 'rich-card', file: 'rich-card' },
            'test-data-list:data-list-simple': {
                dir: 'data-list-simple',
                file: 'data-list-simple',
            },
            'test-simple-action:simple-action': { dir: 'simple-action', file: 'simple-action' },
            'test-word-split:word-split': {
                dir: 'page-with-headless-foreach-template',
                file: 'word-split',
            },
            'test-form-fields:form-fields': {
                dir: 'form-fields-headless',
                file: 'form-fields-headless',
            },
            'test-boolean-choices:boolean-choices': {
                dir: 'boolean-choices-headless',
                file: 'boolean-choices-headless',
            },
        };

        const key = `${pluginName}:${contractName}`;
        const mapping = testPluginMappings[key];

        if (mapping) {
            const contractPath = path.resolve(
                projectRoot,
                `contracts/${mapping.dir}/${mapping.file}.jay-contract`,
            );

            if (fs.existsSync(contractPath)) {
                const content = fs.readFileSync(contractPath).toString();
                const contractResult = parseContract(content, contractPath);
                return contractResult.map((contract) => ({ contract, contractPath }));
            }
        }

        // Fall back to production resolver
        return JAY_IMPORT_RESOLVER.loadPluginContract(pluginName, contractName, projectRoot);
    },
    resolvePluginComponent(
        pluginName: string,
        contractName: string,
        projectRoot: string,
    ): WithValidations<PluginComponentResolution> {
        // Handle test plugins for test fixtures
        // projectRoot for fixtures is test/fixtures (two levels up from filePath)
        if (pluginName === 'test-counter' && contractName === 'counter') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/counter/counter.jay-contract',
                    ),
                    componentPath: path.resolve(projectRoot, 'contracts/counter/counter'),
                    componentName: 'counter',
                    isNpmPackage: false,
                },
                [],
            );
        }
        if (pluginName === 'test-named-counter' && contractName === 'named-counter') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/named-counter/named-counter.jay-contract',
                    ),
                    componentPath: path.resolve(
                        projectRoot,
                        'contracts/named-counter/named-counter',
                    ),
                    componentName: 'namedCounter',
                    isNpmPackage: false,
                },
                [],
            );
        }
        if (pluginName === 'test-timer' && contractName === 'timer') {
            return new WithValidations(
                {
                    contractPath: path.resolve(projectRoot, 'contracts/timer/timer.jay-contract'),
                    componentPath: path.resolve(projectRoot, 'contracts/timer/timer'),
                    componentName: 'timer',
                    isNpmPackage: false,
                },
                [],
            );
        }
        if (pluginName === 'test-duplicate-ref' && contractName === 'duplicate-ref-headless') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/duplicate-ref-headless/duplicate-ref-headless.jay-contract',
                    ),
                    componentPath: path.resolve(
                        projectRoot,
                        'contracts/duplicate-ref-headless/duplicate-ref-headless',
                    ),
                    componentName: 'duplicateRefHeadless',
                    isNpmPackage: false,
                },
                [],
            );
        }
        if (pluginName === 'test-product-card' && contractName === 'product-card') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/product-card/product-card.jay-contract',
                    ),
                    componentPath: path.resolve(projectRoot, 'contracts/product-card/product-card'),
                    componentName: 'productCard',
                    isNpmPackage: false,
                },
                [],
            );
        }
        if (pluginName === 'test-rich-card' && contractName === 'rich-card') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/rich-card/rich-card.jay-contract',
                    ),
                    componentPath: path.resolve(projectRoot, 'contracts/rich-card/rich-card'),
                    componentName: 'richCard',
                    isNpmPackage: false,
                },
                [],
            );
        }
        if (pluginName === 'test-data-list' && contractName === 'data-list-simple') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/data-list-simple/data-list-simple.jay-contract',
                    ),
                    componentPath: path.resolve(
                        projectRoot,
                        'contracts/data-list-simple/data-list-simple',
                    ),
                    componentName: 'dataListSimple',
                    isNpmPackage: false,
                },
                [],
            );
        }
        if (pluginName === 'test-simple-action' && contractName === 'simple-action') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/simple-action/simple-action.jay-contract',
                    ),
                    componentPath: path.resolve(
                        projectRoot,
                        'contracts/simple-action/simple-action',
                    ),
                    componentName: 'simpleAction',
                    isNpmPackage: false,
                },
                [],
            );
        }
        if (pluginName === 'test-word-split' && contractName === 'word-split') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/page-with-headless-foreach-template/word-split.jay-contract',
                    ),
                    componentPath: path.resolve(
                        projectRoot,
                        'contracts/page-with-headless-foreach-template/word-split',
                    ),
                    componentName: 'wordSplit',
                    isNpmPackage: false,
                },
                [],
            );
        }

        if (pluginName === 'test-form-fields' && contractName === 'form-fields') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/form-fields-headless/form-fields-headless.jay-contract',
                    ),
                    componentPath: path.resolve(
                        projectRoot,
                        'contracts/form-fields-headless/form-fields-headless',
                    ),
                    componentName: 'formFields',
                    isNpmPackage: false,
                },
                [],
            );
        }

        if (pluginName === 'test-boolean-choices' && contractName === 'boolean-choices') {
            return new WithValidations(
                {
                    contractPath: path.resolve(
                        projectRoot,
                        'contracts/boolean-choices-headless/boolean-choices-headless.jay-contract',
                    ),
                    componentPath: path.resolve(
                        projectRoot,
                        'contracts/boolean-choices-headless/boolean-choices-headless',
                    ),
                    componentName: 'booleanChoices',
                    isNpmPackage: false,
                },
                [],
            );
        }

        // Fall back to production resolver
        return JAY_IMPORT_RESOLVER.resolvePluginComponent(pluginName, contractName, projectRoot);
    },
};
