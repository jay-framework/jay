export {
    type JayHtmlSourceFile,
    type JayHtmlScript,
    type JayHeadlessImports,
} from './jay-target/jay-html-source-file';
export {
    generateElementDefinitionFile,
    generateElementFile,
    generateElementBridgeFile,
    generateElementHydrateFile,
    generateSandboxRootFile,
} from './jay-target/jay-html-compiler';
export { generateElementFileReactTarget } from './react-target/jay-html-compiler-react';
export {
    generateServerElementFile,
    type ServerElementOptions,
} from './jay-target/jay-html-compiler-server';
export {
    generateMarkdownElementFile,
    JAY_MARKDOWN_ATTR,
} from './jay-target/jay-html-compiler-markdown';
export {
    assignCoordinates,
    assignCoordinatesToJayHtml,
    type AssignCoordinatesOptions,
    type AssignCoordinatesResult,
} from './jay-target/assign-coordinates';
export {
    injectDevMarkers,
    DEV_SRC_ATTR,
    DEV_ITEM_ATTR,
    DEV_REGION_ATTR,
    DEV_REGION_PROPS_ATTR,
    DEV_REGION_SRC_ATTR,
    DEV_POLICY_ATTR,
} from './jay-target/inject-dev-markers';
export { parseJayFile, getJayHtmlImports } from './jay-target/jay-html-parser';

export { renderRefsType } from './jay-target/jay-html-compile-refs';
export { htmlElementTagNameMap } from './jay-target/html-element-tag-name-map';
export { generateTypes } from './jay-target/jay-html-compile-types';
export {
    parseIsEnum,
    parseEnumValues,
    parseTemplateParts,
} from './expressions/expression-compiler';
export * from './contract';
export * from './action';
export { type JayImportResolver, type AnalysisContext } from './jay-target/jay-import-resolver';
export {
    JAY_IMPORT_RESOLVER,
    clearExportedTypesCache,
    noteExportedTypesFileChanged,
    createJayImportResolver,
    createAnalysisContext,
} from './jay-target/jay-import-resolver';

// Slow rendering
export {
    slowRenderTransform,
    hasSlowPhaseProperties,
    discoverHeadlessInstances,
    resolveHeadlessInstances,
    type SlowRenderInput,
    type SlowRenderOutput,
    type HeadlessContractInfo,
    type DiscoveredHeadlessInstance,
    type ForEachHeadlessInstance,
    type HeadlessInstanceResolvedData,
    type HeadlessInstanceDiscoveryResult,
    buildInstanceCoordinateKey,
} from './slow-render/slow-render-transform';
