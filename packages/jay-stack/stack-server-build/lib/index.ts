// Build-time modules — dev-server, CLI, and build pipeline support.
// These depend on compiler packages and should NOT be used at production serve time.

export * from './load-page-parts';
export * from './generate-ssr-response';
export * from './generate-client-script';
export * from './action-metadata';
export * from './action-discovery';
export * from './contract-materializer';
export * from './design-system-index';
export * from './plugin-commands';
export * from './plugin-setup';
export * from './slow-render-cache';

// Re-export everything from stack-server-runtime for backward compat
export * from '@jay-framework/stack-server-runtime';

// Names defined both here and in stack-server-runtime: the build-time versions win
// (explicit exports take precedence over `export *`).
export type { DevServerPagePart, HeadlessInstanceComponent } from './load-page-parts';
export { headMetaToHeadTags } from './generate-ssr-response';
export type { ActionMetadata, ActionSchema, JsonSchemaProperty } from './action-metadata';
export type { ViteSSRLoader } from './action-discovery';
