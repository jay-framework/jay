import {
    JayElement,
    RenderElement,
    HTMLElementProxy,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';

import './page.css';

export interface TreeRowOfPageViewState {
    rowKey: string;
    label: string;
    meta: string;
    chevron: string;
    dirtyMark: string;
    rowClass: string;
}

export interface ImportTargetRowOfPageViewState {
    rowKey: string;
    label: string;
    meta: string;
    rowClass: string;
}

export interface ImportSourceTabOfPageViewState {
    rowKey: string;
    label: string;
    rowClass: string;
    disabled: boolean;
}

export interface SeedRowOfPageViewState {
    rowKey: string;
    label: string;
    meta: string;
    rowClass: string;
}

export interface LibraryRowOfPageViewState {
    rowKey: string;
    label: string;
    meta: string;
    rowClass: string;
}

export interface PageViewState {
    statusMessage: string;
    statusTone: string;
    showStatusMessage: boolean;
    tokensLoading: boolean;
    showNoDesignMd: boolean;
    treeRows: Array<TreeRowOfPageViewState>;
    showNoSelection: boolean;
    showFileEditor: boolean;
    showTokenEditor: boolean;
    editorHeading: string;
    editorSubheading: string;
    fileInstructions: string;
    editorTokenValue: string;
    editorFontFamily: string;
    editorFontSize: string;
    editorFontWeight: string;
    showTokenValueField: boolean;
    showTypographyFields: boolean;
    editorReadOnly: boolean;
    editorReadOnlyReason: string;
    unsavedChangeCount: number;
    saveDisabled: boolean;
    discardDisabled: boolean;
    showAnalysisSection: boolean;
    showReport: boolean;
    reportSummary: string;
    reportBody: string;
    showImportPanel: boolean;
    showEmptyEditor: boolean;
    importTargetRows: Array<ImportTargetRowOfPageViewState>;
    importSourceTabs: Array<ImportSourceTabOfPageViewState>;
    showImportSources: boolean;
    showParentSource: boolean;
    parentSourceLabel: string;
    showSeedList: boolean;
    seedRows: Array<SeedRowOfPageViewState>;
    showLibrary: boolean;
    libraryQuery: string;
    libraryRows: Array<LibraryRowOfPageViewState>;
    libraryStatus: string;
    libraryPrevDisabled: boolean;
    libraryNextDisabled: boolean;
    showUpload: boolean;
    showReview: boolean;
    reviewLoading: boolean;
    reviewSourceLabel: string;
    reviewSourceUrl: string;
    showReviewSourceUrl: boolean;
    reviewTitle: string;
    reviewCounts: string;
    reviewRemoved: string;
    showReviewRemoved: boolean;
    reviewInstructions: string;
    reviewError: string;
    showReviewError: boolean;
    importBlockedNote: string;
    showImportBlockedNote: boolean;
    writeDesignMdLabel: string;
    writeDesignMdDisabled: boolean;
}

export interface PageElementRefs {
    saveTokensBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    discardTokensBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    regenerateCatalogBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    toggleAnalysisBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    newDesignMdBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    emptyCreateDesignMdBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    tokenTree: HTMLElementProxy<PageViewState, HTMLDivElement>;
    cancelImportBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    importTargetList: HTMLElementProxy<PageViewState, HTMLDivElement>;
    importSourceTabList: HTMLElementProxy<PageViewState, HTMLDivElement>;
    useParentSourceBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    seedList: HTMLElementProxy<PageViewState, HTMLDivElement>;
    libraryQueryInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    librarySearchBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    libraryList: HTMLElementProxy<PageViewState, HTMLDivElement>;
    libraryPrevBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    libraryNextBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    uploadInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    writeDesignMdBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    replaceDesignMdBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    fileInstructionsInput: HTMLElementProxy<PageViewState, HTMLTextAreaElement>;
    previewHost: HTMLElementProxy<PageViewState, HTMLDivElement>;
    editorTokenValueInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    editorFontFamilyInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    editorFontSizeInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    editorFontWeightInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    runAnalysisBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    sendToAgentBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
}

export type PageSlowViewState = {};
export type PageFastViewState = PageViewState;
export type PageInteractiveViewState = PageViewState;

export type PageElement = JayElement<PageViewState, PageElementRefs>;
export type PageElementRender = RenderElement<PageViewState, PageElementRefs, PageElement>;
export type PageElementPreRender = [PageElementRefs, PageElementRender];
export type PageContract = JayContract<
    PageViewState,
    PageElementRefs,
    PageSlowViewState,
    PageFastViewState,
    PageInteractiveViewState
>;

export declare function render(options?: RenderElementOptions): PageElementPreRender;
