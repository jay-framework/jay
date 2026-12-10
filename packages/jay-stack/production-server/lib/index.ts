// Production server — serve + rebuild. Zero compiler deps.
// Build pipeline has moved to @jay-framework/production-build.

export type {
    RouteManifest,
    RouteEntry,
    RouteSegment,
    InstanceEntry,
    InstanceRef,
    ErrorPageEntry,
    CacheEntry,
    ActionEntry,
    PluginEntry,
    BuildMetadata,
    BuildOptions,
    ServerElementModule,
    PageModule,
} from './types';

export { generateSitemap, buildUrlFromManifest } from './builder/generate-sitemap';
export {
    generateSiteJsonLd,
    type SiteJsonLdConfig,
    type SiteContactPoint,
    type SiteProduct,
    type SiteProductOffer,
} from './builder/generate-site-json-ld';
export { generateLlmsTxt, type LlmsTxtSiteConfig } from './builder/generate-llms-txt';
export { generateRobotsTxtIfAbsent } from './builder/generate-robots-txt';
export { isAuthoredPublicFile } from './builder/authored-public-file';

export { startMainServer, type MainServerOptions } from './serve/main-server';
export { startRendererServer, type RendererServerOptions } from './renderer/renderer-server';

export {
    rebuild,
    rebuildContract,
    resolveContractToRoutes,
    cleanupOrphanedFiles,
    type RebuildTarget,
    type RebuildOptions,
    type RebuildResult,
} from './invalidation/index';

export type { ArtifactStore, ListInstancesOptions } from './serve/artifact-store';
export {
    FilesystemArtifactStore,
    CacheNotFoundError,
    serializeCacheEntry,
    parseCacheEntry,
} from './serve/artifact-store';
export { matchRoutes, type MatchResult, type RouteMatch } from './serve/route-matcher';
export {
    resolveRequest,
    resolvePageRequest,
    type ResolveResult,
    type PageRequest,
} from './serve/resolve-request';
export {
    InstanceRenderer,
    type InstanceRendererOptions,
    type RefreshStart,
    type MissOutcome,
} from './serve/instance-renderer';
export { SwrCache, DEFAULT_LIST_TTL_MS } from './serve/swr-cache';
export {
    canonicalParams,
    instanceKey,
    deriveCachePath,
    routeInstanceDir,
    synthesizeInstance,
    toInstanceRef,
} from './shared/instance-key';
export { fetchPageRequest } from './serve/fetch-page-handler';
export {
    renderErrorPage,
    type ErrorPageOptions,
    type ErrorFormat,
} from './serve/render-error-page';
export { serviceUnavailableResponse } from './serve/service-unavailable';
export { siteServesMarkdown, detectDiscoveryLinks } from './serve/markdown';
export {
    fetchActionRequest,
    fetchActionResultRequest,
    isActionRequest,
    isActionResultRequest,
    registerActionsFromManifest,
    registerActionsFromModules,
    type FetchActionOptions,
} from './serve/fetch-action-handler';
export {
    fetchStaticFile,
    staticContentType,
    API_CATALOG_CONTENT_TYPE,
} from './serve/fetch-static-handler';
export {
    initializeServices,
    initializeServicesFromModules,
    type PreImportedPlugin,
} from './shared/init-services';

export { loadPagePartsFromConfig } from './builder/load-production-parts';
