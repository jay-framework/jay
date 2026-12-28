import { JayImportLink, RefsTree, SourceFileFormat } from '@jay-framework/compiler-shared';
import { JayType } from '@jay-framework/compiler-shared';
import type { JayHtmlHeadMeta } from '@jay-framework/compiler-shared';
import { HTMLElement } from 'node-html-parser';
import { CompilerSourceFile } from '@jay-framework/compiler-shared';
import { Contract } from '../contract';

export interface JayHtmlNamespace {
    prefix: string;
    namespace: string;
}

export interface JayHeadlessImports {
    key?: string; // Optional: page-level data binding key. If absent, component is used only via <jay:contract-name> instances
    contractName: string; // The contract attribute value from the headless script tag (e.g., "product-card")
    contractAttr?: string; // DL#290: the raw `contract=` attribute, for messages that quote the import
    refs: RefsTree;
    rootType: JayType;
    contractLinks: JayImportLink[];
    codeLink: JayImportLink;
    contract?: Contract; // The loaded contract for this headless component
    contractPath?: string; // Absolute path to the contract file (for resolving linked sub-contracts)
    metadata?: Record<string, unknown>; // Optional metadata from dynamic contract generator
    headlessProps?: Record<string, string>; // Static props from YAML body in the script tag
    structural?: boolean; // True when no .ts code file exists — passthrough component (DL#162)
    template?: string; // DL#196: source-template provenance (the `template=` attribute) for validate/sync re-flatten
    pluginName?: string; // DL#238: the `plugin=` this import resolved from — its `styles` join the page CSS
    suppressedValidations?: string[]; // DL#200: rule ids suppressed for this region via `jay-validations="..."` on the import
}

export interface JayHtmlHeadLink {
    rel: string;
    href: string;
    attributes: Record<string, string>;
}

export interface JayHtmlScript {
    src?: string;
    inline?: string;
    attributes: Record<string, string>;
    position: 'head' | 'body';
}

export interface JayHtmlSourceFile extends CompilerSourceFile {
    format: SourceFileFormat.JayHtml;
    baseElementName: string;
    types: JayType;
    body: HTMLElement;
    namespaces: JayHtmlNamespace[];
    headlessImports: JayHeadlessImports[];
    headLinks: JayHtmlHeadLink[];
    css?: string;
    /**
     * Absolute paths to linked CSS files referenced via <link rel="stylesheet">.
     * Used by the dev server to watch these files for changes.
     */
    linkedCssFiles?: string[];
    /**
     * Absolute paths to headfull FS component jay-html files included by this page.
     * Includes nested headfull components. Used by the dev server to watch for changes.
     */
    linkedComponentFiles?: string[];
    filename?: string;
    contract?: Contract; // The parsed contract if using contract reference
    contractRef?: string; // Path to contract file if using contract reference
    hasInlineData?: boolean; // True if using inline data structure
    /**
     * TrackBy map for server-side merge (slow → fast).
     * Includes all tracked arrays.
     */
    serverTrackByMap?: Record<string, string>;
    /**
     * TrackBy map for client-side merge (fast → interactive).
     * Excludes arrays with phase 'fast+interactive' (dynamic arrays that can be fully replaced).
     */
    clientTrackByMap?: Record<string, string>;
    headMeta?: JayHtmlHeadMeta;
    /** Per-page validation overrides from <script type="application/jay-validations">. */
    validationOverrides?: Record<string, Record<string, boolean | string[]>>;
    scripts?: JayHtmlScript[];
}
