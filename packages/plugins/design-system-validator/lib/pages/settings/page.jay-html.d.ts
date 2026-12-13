import {
    JayElement,
    RenderElement,
    HTMLElementCollectionProxy,
    HTMLElementProxy,
    RenderElementOptions,
    JayContract,
} from '@jay-framework/runtime';

import './page.css';

export interface FileRowOfPageViewState {
    rowKey: string;
    path: string;
    meta: string;
    rowClass: string;
}

export interface TypeRowOfPageViewState {
    rowKey: string;
    label: string;
    icon: string;
    count: string;
    rowClass: string;
}

export interface CardOfGroupOfBoardSectionOfPageViewState {
    rowKey: string;
    name: string;
    meta: string;
    dirty: boolean;
    cardClass: string;
    swatch: string;
    fontFamily: string;
    fontSize: string;
    fontWeight: string;
    lineHeight: string;
    letterSpacing: string;
    barWidth: string;
    radius: string;
    compBackground: string;
    compColor: string;
    compRadius: string;
    compPadding: string;
    compLabel: string;
}

export interface GroupOfBoardSectionOfPageViewState {
    rowKey: string;
    name: string;
    showName: boolean;
    cards: Array<CardOfGroupOfBoardSectionOfPageViewState>;
}

export interface BoardSectionOfPageViewState {
    rowKey: string;
    label: string;
    count: string;
    isColor: boolean;
    isTypography: boolean;
    isSpacing: boolean;
    isRounded: boolean;
    isMotion: boolean;
    isComponent: boolean;
    isBreakpoint: boolean;
    isJayExtension: boolean;
    groups: Array<GroupOfBoardSectionOfPageViewState>;
}

export interface LinkOptionOfPageViewState {
    rowKey: string;
    label: string;
}

export interface FieldRowOfPageViewState {
    rowKey: string;
    field: string;
    value: string;
    resolved: string;
}

export interface AddFieldOptionOfPageViewState {
    rowKey: string;
    label: string;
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
    showBoard: boolean;
    searchQuery: string;
    dirtyLabel: string;
    dirtyClass: string;
    saveDisabled: boolean;
    discardDisabled: boolean;
    validationToggleLabel: string;
    fileRows: Array<FileRowOfPageViewState>;
    typeRows: Array<TypeRowOfPageViewState>;
    overviewName: string;
    overviewDescription: string;
    overviewInstructions: string;
    overviewInstructionsClass: string;
    showMoreLabel: string;
    showFileError: boolean;
    fileError: string;
    boardSummary: string;
    showNoMatches: boolean;
    boardSections: Array<BoardSectionOfPageViewState>;
    showInspector: boolean;
    showInspectorEmpty: boolean;
    inspectorBreadcrumb: string;
    inspectorHeading: string;
    inspectorKeyName: string;
    inspectorGroupName: string;
    inspectorShowGroup: boolean;
    inspectorIsScalar: boolean;
    inspectorValue: string;
    inspectorResolvedNote: string;
    inspectorPickerColor: string;
    inspectorShowPicker: boolean;
    inspectorShowLink: boolean;
    linkOptions: Array<LinkOptionOfPageViewState>;
    fieldRows: Array<FieldRowOfPageViewState>;
    addFieldOptions: Array<AddFieldOptionOfPageViewState>;
    inspectorYaml: string;
    inspectorReadOnly: boolean;
    inspectorReadOnlyReason: string;
    inspectorActionsDisabled: boolean;
    previewIsColor: boolean;
    previewIsTypography: boolean;
    previewIsSpacing: boolean;
    previewIsRounded: boolean;
    previewIsMotion: boolean;
    previewIsComponent: boolean;
    previewIsBreakpoint: boolean;
    previewSwatch: string;
    previewFontFamily: string;
    previewFontSize: string;
    previewFontWeight: string;
    previewLineHeight: string;
    previewLetterSpacing: string;
    previewBarWidth: string;
    previewRadius: string;
    previewCompBackground: string;
    previewCompColor: string;
    previewCompRadius: string;
    previewCompPadding: string;
    previewCompLabel: string;
    previewMeta: string;
    contrastOnLight: string;
    contrastOnDark: string;
    contrastOnLightClass: string;
    contrastOnDarkClass: string;
    showAnalysisSection: boolean;
    showReport: boolean;
    reportSummary: string;
    reportBody: string;
    showImportPanel: boolean;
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
    searchInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    discardTokensBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    saveTokensBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    newDesignMdBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    toggleAnalysisBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    emptyCreateDesignMdBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    fileList: HTMLElementProxy<PageViewState, HTMLDivElement>;
    typeList: HTMLElementProxy<PageViewState, HTMLDivElement>;
    replaceDesignMdBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    overviewAnchor: HTMLElementProxy<PageViewState, HTMLDivElement>;
    metaNameInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    metaDescriptionInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    instructionsInput: HTMLElementProxy<PageViewState, HTMLTextAreaElement>;
    showMoreBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    board: HTMLElementProxy<PageViewState, HTMLElement>;
    inspectorNameInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    inspectorGroupInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    colorPicker: HTMLElementProxy<PageViewState, HTMLInputElement>;
    inspectorValueInput: HTMLElementProxy<PageViewState, HTMLInputElement>;
    linkSelect: HTMLElementProxy<PageViewState, HTMLSelectElement>;
    fieldList: HTMLElementProxy<PageViewState, HTMLDivElement>;
    addFieldSelect: HTMLElementProxy<PageViewState, HTMLSelectElement>;
    duplicateBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    deleteBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    runAnalysisBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
    sendToAgentBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>;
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
    boardSections: {
        sectionAnchor: HTMLElementCollectionProxy<BoardSectionOfPageViewState, HTMLDivElement>;
    };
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
