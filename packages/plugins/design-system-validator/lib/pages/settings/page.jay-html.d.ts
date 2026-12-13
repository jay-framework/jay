import {JayElement, RenderElement, HTMLElementProxy, RenderElementOptions, JayContract} from "@jay-framework/runtime";

import './page.css';

export interface TreeRowOfPageViewState {
  rowKey: string,
  label: string,
  meta: string,
  chevron: string,
  dirtyMark: string,
  rowClass: string
}

export interface PageViewState {
  statusMessage: string,
  statusTone: string,
  showStatusMessage: boolean,
  tokensLoading: boolean,
  showNoDesignMd: boolean,
  treeRows: Array<TreeRowOfPageViewState>,
  showNoSelection: boolean,
  showFileEditor: boolean,
  showTokenEditor: boolean,
  editorHeading: string,
  editorSubheading: string,
  fileInstructions: string,
  editorTokenValue: string,
  editorFontFamily: string,
  editorFontSize: string,
  editorFontWeight: string,
  showTokenValueField: boolean,
  showTypographyFields: boolean,
  editorReadOnly: boolean,
  editorReadOnlyReason: string,
  unsavedChangeCount: number,
  saveDisabled: boolean,
  discardDisabled: boolean,
  showAnalysisSection: boolean,
  showReport: boolean,
  reportSummary: string,
  reportBody: string
}


export interface PageElementRefs {
  saveTokensBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>,
  discardTokensBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>,
  regenerateCatalogBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>,
  toggleAnalysisBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>,
  tokenTree: HTMLElementProxy<PageViewState, HTMLDivElement>,
  fileInstructionsInput: HTMLElementProxy<PageViewState, HTMLTextAreaElement>,
  previewHost: HTMLElementProxy<PageViewState, HTMLDivElement>,
  editorTokenValueInput: HTMLElementProxy<PageViewState, HTMLInputElement>,
  editorFontFamilyInput: HTMLElementProxy<PageViewState, HTMLInputElement>,
  editorFontSizeInput: HTMLElementProxy<PageViewState, HTMLInputElement>,
  editorFontWeightInput: HTMLElementProxy<PageViewState, HTMLInputElement>,
  runAnalysisBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>,
  sendToAgentBtn: HTMLElementProxy<PageViewState, HTMLButtonElement>
}

export type PageSlowViewState = {};
export type PageFastViewState = PageViewState;
export type PageInteractiveViewState = PageViewState;

export type PageElement = JayElement<PageViewState, PageElementRefs>
export type PageElementRender = RenderElement<PageViewState, PageElementRefs, PageElement>
export type PageElementPreRender = [PageElementRefs, PageElementRender]
export type PageContract = JayContract<
    PageViewState,
    PageElementRefs,
    PageSlowViewState,
    PageFastViewState,
    PageInteractiveViewState
>;


export declare function render(options?: RenderElementOptions): PageElementPreRender