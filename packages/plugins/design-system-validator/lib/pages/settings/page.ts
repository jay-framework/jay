import {
    makeJayStackComponent,
    PageProps,
    phaseOutput,
    Signals,
} from '@jay-framework/fullstack-component';
import { createEffect, createMemo, createSignal, Props } from '@jay-framework/component';

import type { DesignMdFile, DesignToken, TypographyField } from '../../design-md-edit.js';
import {
    loadDesignSystemTokens,
    regenerateDesignSystemAddMenu,
    runDesignSystemAnalysisAction,
    resolveDesignMdSource,
    saveDesignSystemTokens,
    searchDesignMdLibrary,
    writeDesignMdFile,
    type DesignMdSource,
} from '../../settings-actions.js';
import { buildDesignAnalysisAgentPrompt } from '../../build-analysis-prompt.js';
import type { DesignAnalysisResult } from '../../run-design-analysis.js';
import type { DesignMdSeed, DesignMdTarget } from '../../design-md-sources.js';
import type { LibraryPage } from '../../design-md-library.js';
import {
    defaultSource,
    itemRows,
    reviewView,
    sourceTabs,
    targetLabel,
    targetRows,
    type ImportListRow,
    type ImportSourceType,
    type ImportTab,
} from './design-md-import.js';
import {
    buildTreeRows,
    draftedInstructions,
    draftedToken,
    draftChangedSince,
    draftToEdits,
    fileRowKey,
    findFile,
    findToken,
    KIND_LABELS,
    kindRowKey,
    parseRowKey,
    setInstructions,
    setTokenField,
    tokenPreviewHtml,
    unsavedCount,
    type Draft,
    type Selection,
    type TreeRow,
} from './design-token-draft.js';

type StatusTone = 'info' | 'success' | 'warning' | 'error';

type PageFastViewState = {
    statusMessage: string;
    statusTone: StatusTone;
    showStatusMessage: boolean;
    tokensLoading: boolean;
    showNoDesignMd: boolean;
    treeRows: TreeRow[];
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
    importTargetRows: ImportListRow[];
    importSourceTabs: ImportTab[];
    showImportSources: boolean;
    showParentSource: boolean;
    parentSourceLabel: string;
    showSeedList: boolean;
    seedRows: ImportListRow[];
    showLibrary: boolean;
    libraryQuery: string;
    libraryRows: ImportListRow[];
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
};

type RefEventHandler = (payload: { event: Event }) => void;

type PageElementRefs = {
    tokenTree: { onclick: (handler: RefEventHandler) => void };
    fileInstructionsInput: { oninput: (handler: RefEventHandler) => void };
    editorTokenValueInput: { oninput: (handler: RefEventHandler) => void };
    editorFontFamilyInput: { oninput: (handler: RefEventHandler) => void };
    editorFontSizeInput: { oninput: (handler: RefEventHandler) => void };
    editorFontWeightInput: { oninput: (handler: RefEventHandler) => void };
    previewHost: { exec$: (fn: (el: HTMLElement) => void) => void };
    saveTokensBtn: { onclick: (handler: () => void) => void };
    discardTokensBtn: { onclick: (handler: () => void) => void };
    regenerateCatalogBtn: { onclick: (handler: () => void) => void };
    runAnalysisBtn: { onclick: (handler: () => void) => void };
    sendToAgentBtn: { onclick: (handler: () => void) => void };
    toggleAnalysisBtn: { onclick: (handler: () => void) => void };
    newDesignMdBtn: { onclick: (handler: () => void) => void };
    emptyCreateDesignMdBtn: { onclick: (handler: () => void) => void };
    replaceDesignMdBtn: { onclick: (handler: () => void) => void };
    importTargetList: { onclick: (handler: RefEventHandler) => void };
    importSourceTabList: { onclick: (handler: RefEventHandler) => void };
    useParentSourceBtn: { onclick: (handler: () => void) => void };
    seedList: { onclick: (handler: RefEventHandler) => void };
    libraryQueryInput: {
        oninput: (handler: RefEventHandler) => void;
        onkeydown: (handler: RefEventHandler) => void;
    };
    librarySearchBtn: { onclick: (handler: () => void) => void };
    libraryList: { onclick: (handler: RefEventHandler) => void };
    libraryPrevBtn: { onclick: (handler: () => void) => void };
    libraryNextBtn: { onclick: (handler: () => void) => void };
    uploadInput: { onchange: (handler: RefEventHandler) => void };
    writeDesignMdBtn: { onclick: (handler: () => void) => void };
    cancelImportBtn: { onclick: (handler: () => void) => void };
};

function notifyAddMenuChanged(): void {
    window.parent.postMessage({ type: 'aiditor:addMenuCatalogChanged' }, window.location.origin);
}

function formatReportBody(result: DesignAnalysisResult): string {
    if (result.findings.length === 0) {
        return 'No design-system findings.';
    }

    const lines: string[] = [];
    let currentFile = '';
    for (const finding of result.findings) {
        if (finding.file !== currentFile) {
            currentFile = finding.file;
            lines.push(`\n${currentFile}`);
        }
        const prefix = finding.severity === 'error' ? 'ERROR' : 'WARN';
        lines.push(`  [${prefix}] (${finding.validator}) ${finding.message}`);
        if (finding.suggestion) {
            lines.push(`    → ${finding.suggestion}`);
        }
    }
    return lines.join('\n').trim();
}

function kindLabel(kind: string): string {
    return KIND_LABELS.find(([value]) => value === kind)?.[1] ?? kind;
}

async function renderFast() {
    return phaseOutput<PageFastViewState, {}>(
        {
            statusMessage: '',
            statusTone: 'info',
            showStatusMessage: false,
            tokensLoading: true,
            showNoDesignMd: false,
            treeRows: [],
            showNoSelection: true,
            showFileEditor: false,
            showTokenEditor: false,
            editorHeading: '',
            editorSubheading: '',
            fileInstructions: '',
            editorTokenValue: '',
            editorFontFamily: '',
            editorFontSize: '',
            editorFontWeight: '',
            showTokenValueField: false,
            showTypographyFields: false,
            editorReadOnly: false,
            editorReadOnlyReason: '',
            unsavedChangeCount: 0,
            saveDisabled: true,
            discardDisabled: true,
            showAnalysisSection: false,
            showReport: false,
            reportSummary: '',
            reportBody: '',
            showImportPanel: false,
            showEmptyEditor: false,
            importTargetRows: [],
            importSourceTabs: [],
            showImportSources: false,
            showParentSource: false,
            parentSourceLabel: '',
            showSeedList: false,
            seedRows: [],
            showLibrary: false,
            libraryQuery: '',
            libraryRows: [],
            libraryStatus: '',
            libraryPrevDisabled: true,
            libraryNextDisabled: true,
            showUpload: false,
            showReview: false,
            reviewLoading: false,
            reviewSourceLabel: '',
            reviewSourceUrl: '',
            showReviewSourceUrl: false,
            reviewTitle: '',
            reviewCounts: '',
            reviewRemoved: '',
            showReviewRemoved: false,
            reviewInstructions: '',
            reviewError: '',
            showReviewError: false,
            importBlockedNote: '',
            showImportBlockedNote: false,
            writeDesignMdLabel: 'Create',
            writeDesignMdDisabled: true,
        },
        {},
    );
}

function settingsPageConstructor(
    _props: Props<PageProps>,
    refs: PageElementRefs,
    _fastViewState: Signals<PageFastViewState>,
) {
    const [statusMessage, setStatusMessage] = createSignal('');
    const [statusTone, setStatusTone] = createSignal<StatusTone>('info');
    const [showStatusMessage, setShowStatusMessage] = createSignal(false);
    const [tokensLoading, setTokensLoading] = createSignal(true);
    const [files, setFiles] = createSignal<DesignMdFile[]>([]);
    const [draft, setDraft] = createSignal<Draft>(new Map());
    const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set());
    const [selection, setSelection] = createSignal<Selection | null>(null);
    const [saving, setSaving] = createSignal(false);
    const [showAnalysisSection, setShowAnalysisSection] = createSignal(false);
    const [showReport, setShowReport] = createSignal(false);
    const [reportSummary, setReportSummary] = createSignal('');
    const [reportBody, setReportBody] = createSignal('');
    // DL#270: new / replace DESIGN.md
    const [targets, setTargets] = createSignal<DesignMdTarget[]>([]);
    const [seeds, setSeeds] = createSignal<DesignMdSeed[]>([]);
    const [importOpen, setImportOpen] = createSignal(false);
    const [importDir, setImportDir] = createSignal<string | null>(null);
    const [importSource, setImportSource] = createSignal<ImportSourceType>('seed');
    const [selectedSourceKey, setSelectedSourceKey] = createSignal<string | null>(null);
    const [libraryQuery, setLibraryQuery] = createSignal('');
    const [libraryResult, setLibraryResult] = createSignal<LibraryPage | null>(null);
    const [libraryError, setLibraryError] = createSignal('');
    const [libraryLoading, setLibraryLoading] = createSignal(false);
    type Resolved = Awaited<ReturnType<typeof resolveDesignMdSource>>;
    const [resolved, setResolved] = createSignal<Resolved | null>(null);
    const [resolving, setResolving] = createSignal(false);
    const [resolveError, setResolveError] = createSignal('');
    const [writing, setWriting] = createSignal(false);

    let lastAnalysis: DesignAnalysisResult | null = null;

    function showStatus(message: string, tone: StatusTone) {
        setStatusMessage(message);
        setStatusTone(tone);
        setShowStatusMessage(true);
    }

    const treeRows = createMemo(() => buildTreeRows(files(), draft(), expanded(), selection()));
    const unsavedChangeCount = createMemo(() => unsavedCount(draft()));
    const saveDisabled = createMemo(
        () => tokensLoading() || saving() || unsavedChangeCount() === 0,
    );
    const discardDisabled = createMemo(() => tokensLoading() || unsavedChangeCount() === 0);

    const selectedFile = createMemo(() => {
        const current = selection();
        return current ? findFile(files(), current.designMdPath) : undefined;
    });

    /** The selected token with unsaved edits applied. */
    const selectedToken = createMemo((): DesignToken | undefined => {
        const current = selection();
        if (current?.type !== 'token') return undefined;
        const token = findToken(files(), current.designMdPath, current.kind, current.name);
        return token ? draftedToken(draft(), token) : undefined;
    });

    const editor = createMemo(() => {
        const current = selection();
        const file = selectedFile();
        const token = selectedToken();
        if (current?.type === 'file' && file) {
            return {
                mode: 'file' as const,
                heading: file.label,
                subheading: file.error
                    ? `${file.designMdPath} — the frontmatter is not valid YAML (${file.error}), so its tokens are not shown. Fix the file, or use Replace…`
                    : `${file.designMdPath} — instructions (markdown after the frontmatter)`,
                instructions: draftedInstructions(draft(), file),
            };
        }
        if (token && file) {
            return {
                mode: 'token' as const,
                heading: token.name,
                subheading: `${kindLabel(token.kind)} · ${file.designMdPath}`,
                token,
                readOnlyReason: token.editable
                    ? ''
                    : token.readOnlyReason
                      ? `${token.readOnlyReason} Edit ${file.designMdPath} directly, then Regenerate.`
                      : `${kindLabel(token.kind)} are read-only here — edit ${file.designMdPath} directly, then Regenerate.`,
            };
        }
        return { mode: 'none' as const };
    });

    // The preview is HTML from the add-menu builders; render it into the host element. The host
    // sits inside `if="showTokenEditor"`, which creates it during this same update — so write
    // after the update settles, when the ref has its element.
    createEffect(() => {
        const current = editor();
        if (current.mode !== 'token') return;
        const html = tokenPreviewHtml(current.token, selectedFile()?.label ?? '');
        queueMicrotask(() =>
            refs.previewHost.exec$((element) => {
                element.innerHTML = html;
            }),
        );
    });

    function toggleExpanded(key: string, open?: boolean) {
        setExpanded((previous) => {
            const next = new Set(previous);
            const shouldOpen = open ?? !next.has(key);
            if (shouldOpen) next.add(key);
            else next.delete(key);
            return next;
        });
    }

    function selectFirst(loaded: DesignMdFile[]) {
        const first = loaded[0];
        if (!first) {
            setSelection(null);
            return;
        }
        setExpanded(new Set([fileRowKey(first.designMdPath)]));
        setSelection({ type: 'file', designMdPath: first.designMdPath });
    }

    /** Keep the selection if it still exists after a reload. */
    function keepSelection(loaded: DesignMdFile[]) {
        const current = selection();
        const stillThere =
            current &&
            (current.type === 'file'
                ? findFile(loaded, current.designMdPath)
                : findToken(loaded, current.designMdPath, current.kind, current.name));
        if (!stillThere) selectFirst(loaded);
    }

    /**
     * `keepDraft`: draft entries to carry over the reload — edits typed while a save was in flight
     * (anything not in the snapshot that was sent). Otherwise the draft is cleared.
     */
    async function loadTokens(initial: boolean, keepDraft?: Draft) {
        setTokensLoading(true);
        try {
            const result = await loadDesignSystemTokens({});
            setFiles(result.files);
            setTargets(result.targets);
            setSeeds(result.seeds);
            setDraft(keepDraft ?? new Map());
            if (initial) selectFirst(result.files);
            else keepSelection(result.files);
        } catch (error) {
            setFiles([]);
            showStatus(
                error instanceof Error ? error.message : 'Failed to load DESIGN.md files.',
                'error',
            );
        } finally {
            setTokensLoading(false);
        }
    }

    createEffect(() => {
        void loadTokens(true);
    });

    refs.tokenTree.onclick(({ event }) => {
        const target = (event.target as HTMLElement | null)?.closest('[data-tree-row]');
        const row = parseRowKey(target?.getAttribute('data-tree-row') ?? '');
        if (!row) return;
        if (row.type === 'kind') {
            toggleExpanded(kindRowKey(row.designMdPath, row.kind));
        } else if (row.type === 'file') {
            const current = selection();
            const alreadySelected =
                current?.type === 'file' && current.designMdPath === row.designMdPath;
            // First click selects (and opens); clicking the selected file toggles it.
            toggleExpanded(fileRowKey(row.designMdPath), alreadySelected ? undefined : true);
            setSelection({ type: 'file', designMdPath: row.designMdPath });
        } else {
            setSelection(row);
        }
    });

    refs.fileInstructionsInput.oninput(({ event }) => {
        const file = selectedFile();
        if (!file) return;
        const value = (event.target as HTMLTextAreaElement).value;
        setDraft((current) => setInstructions(current, file, value));
    });

    function onTokenInput(field: 'value' | TypographyField): RefEventHandler {
        return ({ event }) => {
            const current = selection();
            if (current?.type !== 'token') return;
            const token = findToken(files(), current.designMdPath, current.kind, current.name);
            if (!token) return;
            const value = (event.target as HTMLInputElement).value;
            setDraft((existing) => setTokenField(existing, token, field, value));
        };
    }

    refs.editorTokenValueInput.oninput(onTokenInput('value'));
    refs.editorFontFamilyInput.oninput(onTokenInput('fontFamily'));
    refs.editorFontSizeInput.oninput(onTokenInput('fontSize'));
    refs.editorFontWeightInput.oninput(onTokenInput('fontWeight'));

    refs.saveTokensBtn.onclick(async () => {
        const edits = draftToEdits(draft());
        if (edits.length === 0) return;
        setSaving(true);
        showStatus('Saving DESIGN.md and regenerating the Add Menu…', 'info');
        const sent = draft();
        try {
            const result = await saveDesignSystemTokens({ edits });
            await loadTokens(false, draftChangedSince(sent, draft()));
            showStatus(result.message, result.regenerated ? 'success' : 'warning');
            notifyAddMenuChanged();
        } catch (error) {
            showStatus(error instanceof Error ? error.message : 'Save failed.', 'error');
        } finally {
            setSaving(false);
        }
    });

    refs.discardTokensBtn.onclick(() => {
        setDraft(new Map());
        showStatus('Discarded unsaved changes.', 'info');
    });

    refs.regenerateCatalogBtn.onclick(async () => {
        if (unsavedChangeCount() > 0) {
            showStatus(
                'Save or discard your changes before regenerating from DESIGN.md.',
                'warning',
            );
            return;
        }
        showStatus('Regenerating the Add Menu from DESIGN.md…', 'info');
        try {
            const result = await regenerateDesignSystemAddMenu({});
            await loadTokens(false);
            showStatus(result.message, 'success');
            notifyAddMenuChanged();
        } catch (error) {
            showStatus(error instanceof Error ? error.message : 'Regenerate failed.', 'error');
        }
    });

    // ── DL#270: new / replace DESIGN.md ─────────────────────────────────

    const importTarget = createMemo(() => targets().find((target) => target.dir === importDir()));
    let resolveRequest = 0;
    let lastSource: DesignMdSource | null = null;

    function clearReview() {
        resolveRequest++;
        lastSource = null;
        setResolved(null);
        setResolveError('');
        setResolving(false);
        setSelectedSourceKey(null);
    }

    async function resolveSource(source: DesignMdSource, key: string | null) {
        const dir = importDir();
        if (dir === null) return;
        const request = ++resolveRequest;
        lastSource = source;
        setSelectedSourceKey(key);
        setResolved(null);
        setResolveError('');
        setResolving(true);
        try {
            const result = await resolveDesignMdSource({ dir, source });
            if (request === resolveRequest) setResolved(result);
        } catch (error) {
            if (request === resolveRequest) {
                setResolveError(
                    error instanceof Error ? error.message : 'Could not load the file.',
                );
            }
        } finally {
            if (request === resolveRequest) setResolving(false);
        }
    }

    async function loadLibrary(page: number) {
        setLibraryLoading(true);
        setLibraryError('');
        try {
            setLibraryResult(await searchDesignMdLibrary({ query: libraryQuery(), page }));
        } catch (error) {
            setLibraryResult(null);
            setLibraryError(
                error instanceof Error ? error.message : 'designmd.app is unavailable.',
            );
        } finally {
            setLibraryLoading(false);
        }
    }

    // Event handlers set `importDir` and act on it in the same tick, before the `importTarget`
    // memo recomputes — so they pass the target explicitly.
    function selectSource(type: ImportSourceType, target = importTarget()) {
        if (!target || (type === 'parent' && !target.parent)) return;
        setImportSource(type);
        clearReview();
        if (type === 'parent') void resolveSource({ type: 'parent' }, 'parent');
        if (type === 'library' && !libraryResult() && !libraryLoading()) void loadLibrary(1);
    }

    function selectTarget(dir: string) {
        const target = targets().find((entry) => entry.dir === dir);
        if (!target) return;
        const previous = lastSource;
        const previousKey = selectedSourceKey();
        setImportDir(dir);
        // Keep the chosen seed/library/upload and re-check it against the new location;
        // otherwise start from the location's default (the parent, DL#270 Q3).
        if (previous && previous.type !== 'parent') {
            void resolveSource(previous, previousKey);
        } else {
            selectSource(defaultSource(target), target);
        }
    }

    function openImport(dir: string | null) {
        setImportOpen(true);
        setImportDir(null);
        clearReview();
        if (dir !== null) selectTarget(dir);
    }

    function closeImport() {
        clearReview();
        setImportOpen(false);
    }

    function rowKeyFrom(event: Event, attribute: string): string | null {
        const target = (event.target as HTMLElement | null)?.closest(`[${attribute}]`);
        return target?.getAttribute(attribute) ?? null;
    }

    refs.newDesignMdBtn.onclick(() => openImport(null));
    refs.emptyCreateDesignMdBtn.onclick(() => openImport(''));
    refs.replaceDesignMdBtn.onclick(() => {
        const file = selectedFile();
        if (!file) return;
        const target = targets().find((entry) => entry.designMdPath === file.designMdPath);
        openImport(target ? target.dir : null);
    });
    refs.cancelImportBtn.onclick(() => closeImport());

    refs.importTargetList.onclick(({ event }) => {
        const dir = rowKeyFrom(event, 'data-import-target');
        if (dir !== null) selectTarget(dir);
    });
    refs.importSourceTabList.onclick(({ event }) => {
        const type = rowKeyFrom(event, 'data-import-source') as ImportSourceType | null;
        if (type) selectSource(type);
    });
    refs.useParentSourceBtn.onclick(() => void resolveSource({ type: 'parent' }, 'parent'));
    refs.seedList.onclick(({ event }) => {
        const id = rowKeyFrom(event, 'data-seed');
        if (id) void resolveSource({ type: 'seed', id }, id);
    });

    refs.libraryQueryInput.oninput(({ event }) => {
        setLibraryQuery((event.target as HTMLInputElement).value);
    });
    refs.libraryQueryInput.onkeydown(({ event }) => {
        if ((event as KeyboardEvent).key === 'Enter') void loadLibrary(1);
    });
    refs.librarySearchBtn.onclick(() => void loadLibrary(1));
    refs.libraryPrevBtn.onclick(() => void loadLibrary((libraryResult()?.page ?? 2) - 1));
    refs.libraryNextBtn.onclick(() => void loadLibrary((libraryResult()?.page ?? 0) + 1));
    refs.libraryList.onclick(({ event }) => {
        const slug = rowKeyFrom(event, 'data-library-style');
        if (slug) void resolveSource({ type: 'library', slug }, slug);
    });

    refs.uploadInput.onchange(async ({ event }) => {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) return;
        const content = await file.text();
        void resolveSource({ type: 'upload', fileName: file.name, content }, null);
    });

    const importBlockedNote = createMemo(() =>
        unsavedChangeCount() > 0
            ? 'Save or discard your token changes before creating or replacing a DESIGN.md.'
            : '',
    );

    refs.writeDesignMdBtn.onclick(async () => {
        const dir = importDir();
        const result = resolved();
        if (dir === null || !result || !result.summary.ok || importBlockedNote()) return;
        setWriting(true);
        showStatus('Writing DESIGN.md and regenerating the Add Menu…', 'info');
        try {
            const written = await writeDesignMdFile({ dir, content: result.content });
            closeImport();
            await loadTokens(false);
            setExpanded((previous) => new Set([...previous, fileRowKey(written.designMdPath)]));
            setSelection({ type: 'file', designMdPath: written.designMdPath });
            showStatus(written.message, written.replaced ? 'warning' : 'success');
            notifyAddMenuChanged();
        } catch (error) {
            showStatus(
                error instanceof Error ? error.message : 'Writing DESIGN.md failed.',
                'error',
            );
        } finally {
            setWriting(false);
        }
    });

    function importView() {
        const target = importTarget();
        const source = importSource();
        const library = libraryResult();
        const result = resolved();
        const review = result ? reviewView(result.summary, result.sourceLabel) : null;
        const blocked = importBlockedNote();
        const libraryStatus = libraryLoading()
            ? 'Loading…'
            : libraryError()
              ? libraryError()
              : library
                ? `${library.total} style(s) · page ${library.page} of ${Math.max(1, library.totalPages)}`
                : '';
        const showReview = !!target && (resolving() || !!result || !!resolveError());
        return {
            showImportPanel: importOpen(),
            showEmptyEditor: !importOpen() && files().length === 0,
            importTargetRows: targetRows(targets(), importDir()),
            importSourceTabs: sourceTabs(target, source),
            showImportSources: !!target,
            showParentSource: !!target && source === 'parent',
            parentSourceLabel: target?.parent ? `Copy ${target.parent} as the starting point.` : '',
            showSeedList: !!target && source === 'seed',
            seedRows: itemRows(
                seeds().map((seed) => ({
                    key: seed.id,
                    title: seed.title,
                    description: seed.description,
                })),
                selectedSourceKey(),
            ),
            showLibrary: !!target && source === 'library',
            libraryQuery: libraryQuery(),
            libraryRows: itemRows(
                (library?.styles ?? []).map((style) => ({
                    key: style.slug,
                    title: style.title,
                    description: style.description,
                    meta: style.type,
                })),
                selectedSourceKey(),
            ),
            libraryStatus,
            libraryPrevDisabled: libraryLoading() || !library || library.page <= 1,
            libraryNextDisabled: libraryLoading() || !library || library.page >= library.totalPages,
            showUpload: !!target && source === 'upload',
            showReview,
            reviewLoading: resolving(),
            reviewSourceLabel: result?.sourceLabel ?? '',
            reviewSourceUrl: result?.sourceUrl ?? '',
            showReviewSourceUrl: !!result?.sourceUrl,
            reviewTitle: review?.title ?? '',
            reviewCounts: review?.counts ?? '',
            reviewRemoved: review?.removed ?? '',
            showReviewRemoved: !!review?.removed,
            reviewInstructions: review?.instructions ?? '',
            reviewError: resolveError() || review?.error || '',
            showReviewError: !!resolveError() || (!!review && !review.ok),
            importBlockedNote: blocked,
            showImportBlockedNote: importOpen() && !!blocked,
            writeDesignMdLabel: target
                ? `${target.exists ? 'Replace' : 'Create'} ${target.designMdPath}`
                : 'Choose a location',
            writeDesignMdDisabled: !target || !review?.ok || resolving() || writing() || !!blocked,
        };
    }

    refs.toggleAnalysisBtn.onclick(() => {
        setShowAnalysisSection((value) => !value);
    });

    refs.runAnalysisBtn.onclick(async () => {
        setStatusMessage('Running design-system analysis…');
        setStatusTone('info');
        setShowStatusMessage(true);
        try {
            const result = await runDesignSystemAnalysisAction({});
            lastAnalysis = result;
            setShowReport(true);
            setReportSummary(
                `Scanned ${result.filesScanned} file(s) — ${result.errorCount} error(s), ${result.warningCount} warning(s).`,
            );
            setReportBody(formatReportBody(result));
            setStatusMessage('Analysis complete.');
            setStatusTone(
                result.errorCount > 0 ? 'error' : result.warningCount > 0 ? 'warning' : 'success',
            );
        } catch (error) {
            setShowReport(false);
            setStatusMessage(error instanceof Error ? error.message : 'Analysis failed.');
            setStatusTone('error');
        }
    });

    refs.sendToAgentBtn.onclick(() => {
        if (!lastAnalysis || lastAnalysis.findings.length === 0) {
            setStatusMessage('Run analysis first and ensure there are findings to send.');
            setStatusTone('warning');
            setShowStatusMessage(true);
            return;
        }
        window.parent.postMessage(
            {
                type: 'aiditor:submitAgentTask',
                prompt: buildDesignAnalysisAgentPrompt(lastAnalysis),
                context: {
                    pageRoute: '/',
                    renderedUrl: window.location.origin,
                },
            },
            window.location.origin,
        );
    });

    return {
        render: () => {
            const current = editor();
            const token = current.mode === 'token' ? current.token : undefined;
            const typography = token?.kind === 'typography';
            return {
                statusMessage: statusMessage(),
                statusTone: statusTone(),
                showStatusMessage: showStatusMessage(),
                tokensLoading: tokensLoading(),
                showNoDesignMd: files().length === 0,
                treeRows: treeRows(),
                showNoSelection: !importOpen() && current.mode === 'none' && files().length > 0,
                showFileEditor: !importOpen() && current.mode === 'file',
                showTokenEditor: !importOpen() && current.mode === 'token',
                editorHeading: current.mode === 'none' ? '' : current.heading,
                editorSubheading: current.mode === 'none' ? '' : current.subheading,
                fileInstructions: current.mode === 'file' ? current.instructions : '',
                editorTokenValue: token?.value ?? '',
                editorFontFamily: token?.typography?.fontFamily ?? '',
                editorFontSize: token?.typography?.fontSize ?? '',
                editorFontWeight: token?.typography?.fontWeight ?? '',
                showTokenValueField: !!token && !typography,
                showTypographyFields: typography,
                editorReadOnly: !!token && !token.editable,
                editorReadOnlyReason: current.mode === 'token' ? current.readOnlyReason : '',
                unsavedChangeCount: unsavedChangeCount(),
                saveDisabled: saveDisabled(),
                discardDisabled: discardDisabled(),
                showAnalysisSection: showAnalysisSection(),
                showReport: showReport(),
                reportSummary: reportSummary(),
                reportBody: reportBody(),
                ...importView(),
            };
        },
    };
}

export const designSystemSettingsPage = makeJayStackComponent()
    .withProps<PageProps>()
    .withFastRender(renderFast)
    .withInteractive(settingsPageConstructor);
