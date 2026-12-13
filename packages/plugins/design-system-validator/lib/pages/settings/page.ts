import {
    makeJayStackComponent,
    PageProps,
    phaseOutput,
    Signals,
} from '@jay-framework/fullstack-component';
import { createEffect, createMemo, createSignal, Props } from '@jay-framework/component';

import type { DesignMdFile, DesignToken, TokenOp } from '../../design-md-edit.js';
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
    targetRows,
    type ImportSourceType,
} from './design-md-import.js';
import {
    buildBoard,
    buildFileRows,
    buildInspector,
    buildTypeRows,
    draftChangedSince,
    draftedFile,
    draftToEdits,
    duplicateName,
    renameTarget,
    setInstructions,
    setMeta,
    setTokenField,
    setTokenValue,
    tokenKey,
    unsavedCount,
    type Draft,
} from './design-token-draft.js';
import type { PageElementRefs, PageViewState } from './page.jay-html';

type StatusTone = 'info' | 'success' | 'warning' | 'error';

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

/** The `data-*` value on the clicked element (or its closest ancestor) — list rows use event delegation. */
function dataFrom(event: Event, attribute: string): string | null {
    const target = (event.target as HTMLElement | null)?.closest(`[${attribute}]`);
    return target?.getAttribute(attribute) ?? null;
}

const EMPTY_PREVIEW = {
    previewIsColor: false,
    previewIsTypography: false,
    previewIsSpacing: false,
    previewIsRounded: false,
    previewIsMotion: false,
    previewIsComponent: false,
    previewIsBreakpoint: false,
    previewSwatch: '',
    previewFontFamily: '',
    previewFontSize: '',
    previewFontWeight: '',
    previewLineHeight: '',
    previewLetterSpacing: '',
    previewBarWidth: '',
    previewRadius: '',
    previewCompBackground: '',
    previewCompColor: '',
    previewCompRadius: '',
    previewCompPadding: '',
    previewCompLabel: '',
    previewMeta: '',
    contrastOnLight: '',
    contrastOnDark: '',
    contrastOnLightClass: '',
    contrastOnDarkClass: '',
};

const EMPTY_INSPECTOR = {
    showInspector: false,
    showInspectorEmpty: true,
    inspectorBreadcrumb: '',
    inspectorHeading: '',
    inspectorKeyName: '',
    inspectorGroupName: '',
    inspectorShowGroup: false,
    inspectorIsScalar: true,
    inspectorValue: '',
    inspectorResolvedNote: '',
    inspectorPickerColor: '',
    inspectorShowPicker: false,
    inspectorShowLink: false,
    linkOptions: [],
    fieldRows: [],
    addFieldOptions: [],
    inspectorYaml: '',
    inspectorReadOnly: false,
    inspectorReadOnlyReason: '',
    inspectorActionsDisabled: true,
    ...EMPTY_PREVIEW,
};

const EMPTY_IMPORT = {
    showImportPanel: false,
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
};

async function renderFast() {
    return phaseOutput<PageViewState, {}>(
        {
            statusMessage: '',
            statusTone: 'info',
            showStatusMessage: false,
            tokensLoading: true,
            showNoDesignMd: false,
            showBoard: false,
            searchQuery: '',
            dirtyLabel: 'All changes saved',
            dirtyClass: 'dirty-badge',
            saveDisabled: true,
            discardDisabled: true,
            validationToggleLabel: 'Validation',
            fileRows: [],
            typeRows: [],
            overviewName: '',
            overviewDescription: '',
            overviewInstructions: '',
            overviewInstructionsClass: 'instructions',
            showMoreLabel: 'Show more',
            showFileError: false,
            fileError: '',
            boardSummary: '',
            showNoMatches: false,
            boardSections: [],
            ...EMPTY_INSPECTOR,
            showAnalysisSection: false,
            showReport: false,
            reportSummary: '',
            reportBody: '',
            ...EMPTY_IMPORT,
        },
        {},
    );
}

function settingsPageConstructor(
    _props: Props<PageProps>,
    refs: PageElementRefs,
    _fastViewState: Signals<PageViewState>,
) {
    const [statusMessage, setStatusMessage] = createSignal('');
    const [statusTone, setStatusTone] = createSignal<StatusTone>('info');
    const [showStatusMessage, setShowStatusMessage] = createSignal(false);
    const [tokensLoading, setTokensLoading] = createSignal(true);
    const [files, setFiles] = createSignal<DesignMdFile[]>([]);
    const [draft, setDraft] = createSignal<Draft>(new Map());
    const [selectedPath, setSelectedPath] = createSignal('');
    const [selectedKey, setSelectedKey] = createSignal<string | null>(null);
    const [activeType, setActiveType] = createSignal('overview');
    const [search, setSearch] = createSignal('');
    const [instructionsExpanded, setInstructionsExpanded] = createSignal(false);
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

    const selectedFile = createMemo(() => files().find((f) => f.designMdPath === selectedPath()));
    const selectedToken = createMemo((): DesignToken | undefined => {
        const key = selectedKey();
        return key ? selectedFile()?.tokens.find((token) => tokenKey(token) === key) : undefined;
    });
    const unsavedChangeCount = createMemo(() => unsavedCount(draft()));

    // ── Loading ─────────────────────────────────────────────────────────

    /**
     * `keepDraft`: draft entries to carry over the reload — edits typed while a save was in flight
     * (anything not in the snapshot that was sent). Otherwise the draft is cleared.
     */
    async function loadTokens(keepDraft?: Draft) {
        setTokensLoading(true);
        try {
            const result = await loadDesignSystemTokens({});
            setFiles(result.files);
            setTargets(result.targets);
            setSeeds(result.seeds);
            setDraft(keepDraft ?? new Map());
            const stillThere = result.files.find((f) => f.designMdPath === selectedPath());
            if (!stillThere) {
                setSelectedPath(result.files[0]?.designMdPath ?? '');
                setSelectedKey(null);
            } else if (!stillThere.tokens.some((token) => tokenKey(token) === selectedKey())) {
                setSelectedKey(null);
            }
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
        // DL#271 Q6: the Add Menu catalog is regenerated when the page opens (and on every save),
        // so DESIGN.md edits made outside this page show up without a Regenerate button.
        void regenerateDesignSystemAddMenu({})
            .then(() => notifyAddMenuChanged())
            .catch(() => undefined)
            .finally(() => void loadTokens());
    });

    // ── Saving ──────────────────────────────────────────────────────────

    /** Save the draft (and, for structural edits, `ops` on one file), then reload. */
    async function save(ops?: { designMdPath: string; ops: TokenOp[] }, selectAfter?: string) {
        const edits = draftToEdits(draft(), ops);
        if (edits.length === 0) return;
        setSaving(true);
        showStatus('Saving DESIGN.md and regenerating the Add Menu…', 'info');
        const sent = draft();
        try {
            const result = await saveDesignSystemTokens({ edits });
            if (selectAfter !== undefined) setSelectedKey(selectAfter);
            await loadTokens(draftChangedSince(sent, draft()));
            showStatus(result.message, result.regenerated ? 'success' : 'warning');
            notifyAddMenuChanged();
        } catch (error) {
            showStatus(error instanceof Error ? error.message : 'Save failed.', 'error');
        } finally {
            setSaving(false);
        }
    }

    refs.saveTokensBtn.onclick(() => void save());
    refs.discardTokensBtn.onclick(() => {
        setDraft(new Map());
        showStatus('Discarded unsaved changes.', 'info');
    });

    // ── Rails, search, overview ─────────────────────────────────────────

    refs.searchInput.oninput(({ event }) => setSearch((event.target as HTMLInputElement).value));

    refs.fileList.onclick(({ event }) => {
        const path = dataFrom(event, 'data-file');
        if (path === null) return;
        setSelectedPath(path);
        setSelectedKey(null);
        setActiveType('overview');
    });

    refs.typeList.onclick(({ event }) => {
        const type = dataFrom(event, 'data-type');
        if (type === null) return;
        setActiveType(type);
        // Scroll the board (only) to the section; the section-head refs are a collection in the forEach.
        const scroll = (el: HTMLElement) => {
            const board = el.closest('.board');
            if (board) board.scrollTo({ top: el.offsetTop - 16, behavior: 'smooth' });
        };
        if (type === 'overview') void refs.overviewAnchor.exec$(scroll);
        else
            void refs.boardSections.sectionAnchor
                .find((section) => section.rowKey === type)
                ?.exec$(scroll);
    });

    function withSelectedFile(update: (draft: Draft, file: DesignMdFile) => Draft) {
        const file = selectedFile();
        if (file) setDraft((current) => update(current, file));
    }

    refs.metaNameInput.oninput(({ event }) =>
        withSelectedFile((d, f) => setMeta(d, f, 'name', (event.target as HTMLInputElement).value)),
    );
    refs.metaDescriptionInput.oninput(({ event }) =>
        withSelectedFile((d, f) =>
            setMeta(d, f, 'description', (event.target as HTMLInputElement).value),
        ),
    );
    refs.instructionsInput.oninput(({ event }) =>
        withSelectedFile((d, f) =>
            setInstructions(d, f, (event.target as HTMLTextAreaElement).value),
        ),
    );
    refs.showMoreBtn.onclick(() => setInstructionsExpanded((value) => !value));

    // ── Board and inspector ─────────────────────────────────────────────

    refs.board.onclick(({ event }) => {
        const key = dataFrom(event, 'data-card');
        if (key === null) return;
        setSelectedKey(key);
        const token = selectedFile()?.tokens.find((t) => tokenKey(t) === key);
        if (token) setActiveType(token.kind);
    });

    function withSelectedToken(update: (draft: Draft, token: DesignToken) => Draft) {
        const token = selectedToken();
        if (token) setDraft((current) => update(current, token));
    }

    refs.inspectorValueInput.oninput(({ event }) =>
        withSelectedToken((d, t) => setTokenValue(d, t, (event.target as HTMLInputElement).value)),
    );
    refs.colorPicker.oninput(({ event }) =>
        withSelectedToken((d, t) => setTokenValue(d, t, (event.target as HTMLInputElement).value)),
    );
    refs.linkSelect.onchange(({ event }) => {
        const select = event.target as HTMLSelectElement;
        const ref = select.value;
        select.value = '';
        if (ref) withSelectedToken((d, t) => setTokenValue(d, t, ref));
    });
    refs.fieldList.oninput(({ event }) => {
        const field = (event.target as HTMLElement).getAttribute('data-field');
        if (field) {
            const value = (event.target as HTMLInputElement).value;
            withSelectedToken((d, t) => setTokenField(d, t, field, value));
        }
    });
    refs.fieldList.onclick(({ event }) => {
        const field = dataFrom(event, 'data-remove-field');
        if (field) withSelectedToken((d, t) => setTokenField(d, t, field, null));
    });
    refs.addFieldSelect.onchange(({ event }) => {
        const select = event.target as HTMLSelectElement;
        const field = select.value;
        select.value = '';
        if (field) withSelectedToken((d, t) => setTokenField(d, t, field, ''));
    });

    /** Rename / move (Name or Group changed): a structural edit, saved right away with the draft. */
    function commitRename(keyName: string, groupName: string) {
        const token = selectedToken();
        if (!token || !keyName.trim()) return;
        const to = renameTarget(token, keyName, groupName);
        if (to === token.name) return;
        void save(
            {
                designMdPath: token.designMdPath,
                ops: [
                    {
                        op: 'rename',
                        kind: token.kind,
                        section: token.section,
                        name: token.name,
                        to,
                    },
                ],
            },
            tokenKey({ section: token.section, name: to }),
        );
    }
    refs.inspectorNameInput.onchange(({ event }) =>
        commitRename((event.target as HTMLInputElement).value, selectedToken()?.group ?? ''),
    );
    refs.inspectorGroupInput.onchange(({ event }) => {
        const token = selectedToken();
        if (!token) return;
        const keyName = token.group ? token.name.slice(token.group.length + 1) : token.name;
        commitRename(keyName, (event.target as HTMLInputElement).value);
    });

    refs.duplicateBtn.onclick(() => {
        const token = selectedToken();
        const file = selectedFile();
        if (!token || !file) return;
        const to = duplicateName(file, token);
        void save(
            {
                designMdPath: token.designMdPath,
                ops: [
                    {
                        op: 'duplicate',
                        kind: token.kind,
                        section: token.section,
                        name: token.name,
                        to,
                    },
                ],
            },
            tokenKey({ section: token.section, name: to }),
        );
    });
    refs.deleteBtn.onclick(() => {
        const token = selectedToken();
        if (!token) return;
        // No reference check: validation reports broken uses after the delete (DL#271 Q2).
        void save(
            {
                designMdPath: token.designMdPath,
                ops: [{ op: 'delete', kind: token.kind, section: token.section, name: token.name }],
            },
            '',
        );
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

    refs.newDesignMdBtn.onclick(() => openImport(null));
    // New DESIGN.md files live under src/pages (no new project-root file).
    refs.emptyCreateDesignMdBtn.onclick(() => openImport('src/pages'));
    refs.replaceDesignMdBtn.onclick(() => {
        const file = selectedFile();
        if (!file) return;
        const target = targets().find((entry) => entry.designMdPath === file.designMdPath);
        openImport(target ? target.dir : null);
    });
    refs.cancelImportBtn.onclick(() => closeImport());

    refs.importTargetList.onclick(({ event }) => {
        const dir = dataFrom(event, 'data-import-target');
        if (dir !== null) selectTarget(dir);
    });
    refs.importSourceTabList.onclick(({ event }) => {
        const type = dataFrom(event, 'data-import-source') as ImportSourceType | null;
        if (type) selectSource(type);
    });
    refs.useParentSourceBtn.onclick(() => void resolveSource({ type: 'parent' }, 'parent'));
    refs.seedList.onclick(({ event }) => {
        const id = dataFrom(event, 'data-seed');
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
        const slug = dataFrom(event, 'data-library-style');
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
            setSelectedPath(written.designMdPath);
            setSelectedKey(null);
            await loadTokens();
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

    // ── Validation view ─────────────────────────────────────────────────

    refs.toggleAnalysisBtn.onclick(() => {
        setShowAnalysisSection((value) => !value);
    });

    refs.runAnalysisBtn.onclick(async () => {
        showStatus('Running design-system analysis…', 'info');
        try {
            const result = await runDesignSystemAnalysisAction({});
            lastAnalysis = result;
            setShowReport(true);
            setReportSummary(
                `Scanned ${result.filesScanned} file(s) — ${result.errorCount} error(s), ${result.warningCount} warning(s).`,
            );
            setReportBody(formatReportBody(result));
            showStatus(
                'Analysis complete.',
                result.errorCount > 0 ? 'error' : result.warningCount > 0 ? 'warning' : 'success',
            );
        } catch (error) {
            setShowReport(false);
            showStatus(error instanceof Error ? error.message : 'Analysis failed.', 'error');
        }
    });

    refs.sendToAgentBtn.onclick(() => {
        if (!lastAnalysis || lastAnalysis.findings.length === 0) {
            showStatus('Run analysis first and ensure there are findings to send.', 'warning');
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

    // ── Render ──────────────────────────────────────────────────────────

    function boardView() {
        const file = selectedFile();
        if (!file) return { fileRows: [], typeRows: [], boardSections: [] };
        const drafted = draftedFile(draft(), file);
        const sections = buildBoard(file, draft(), search(), selectedKey());
        const cardCount = sections.reduce(
            (n, section) => n + section.groups.reduce((m, group) => m + group.cards.length, 0),
            0,
        );
        return {
            fileRows: buildFileRows(files(), draft(), file.designMdPath),
            typeRows: buildTypeRows(file, activeType()),
            overviewName: drafted.name,
            overviewDescription: drafted.description,
            overviewInstructions: drafted.instructions,
            overviewInstructionsClass: `instructions${instructionsExpanded() ? ' expanded' : ''}`,
            showMoreLabel: instructionsExpanded() ? 'Show less' : 'Show more',
            showFileError: !!file.error,
            fileError: file.error
                ? `The frontmatter is not valid YAML (${file.error}), so its tokens are not shown. Fix the file, or use Replace…`
                : '',
            boardSummary: `${file.tokens.length} token${file.tokens.length === 1 ? '' : 's'} in ${file.designMdPath}`,
            showNoMatches: !!search() && cardCount === 0,
            boardSections: sections,
        };
    }

    function inspectorView() {
        const file = selectedFile();
        const token = selectedToken();
        if (!file || !token) return EMPTY_INSPECTOR;
        const view = buildInspector(file, draft(), token);
        const { preview } = view;
        return {
            showInspector: true,
            showInspectorEmpty: false,
            inspectorBreadcrumb: view.breadcrumb,
            inspectorHeading: view.heading,
            inspectorKeyName: view.keyName,
            inspectorGroupName: view.groupName,
            inspectorShowGroup: view.showGroup,
            inspectorIsScalar: view.isScalar,
            inspectorValue: view.value,
            inspectorResolvedNote: view.resolvedNote,
            inspectorPickerColor: view.pickerColor,
            inspectorShowPicker: view.showPicker && !!view.pickerColor,
            inspectorShowLink: view.isScalar && view.editable,
            linkOptions: view.linkOptions,
            fieldRows: view.fieldRows,
            addFieldOptions: view.addFieldOptions,
            inspectorYaml: view.yaml,
            inspectorReadOnly: !view.editable,
            inspectorReadOnlyReason: view.readOnlyReason,
            inspectorActionsDisabled: saving() || !view.editable,
            previewIsColor: view.isColor,
            previewIsTypography: view.isTypography,
            previewIsSpacing: view.isSpacing,
            previewIsRounded: view.isRounded,
            previewIsMotion: view.isMotion,
            previewIsComponent: view.isComponent,
            previewIsBreakpoint: view.isBreakpoint,
            previewSwatch: preview.swatch,
            previewFontFamily: preview.fontFamily,
            previewFontSize: preview.fontSize,
            previewFontWeight: preview.fontWeight,
            previewLineHeight: preview.lineHeight,
            previewLetterSpacing: preview.letterSpacing,
            previewBarWidth: preview.barWidth,
            previewRadius: preview.radius,
            previewCompBackground: preview.compBackground,
            previewCompColor: preview.compColor,
            previewCompRadius: preview.compRadius,
            previewCompPadding: preview.compPadding,
            previewCompLabel: preview.compLabel,
            previewMeta: preview.meta,
            contrastOnLight: view.contrastOnLight,
            contrastOnDark: view.contrastOnDark,
            contrastOnLightClass: view.contrastOnLightClass,
            contrastOnDarkClass: view.contrastOnDarkClass,
        };
    }

    return {
        render: () => {
            const count = unsavedChangeCount();
            const loaded = !tokensLoading();
            return {
                statusMessage: statusMessage(),
                statusTone: statusTone(),
                showStatusMessage: showStatusMessage(),
                tokensLoading: tokensLoading(),
                showNoDesignMd: loaded && !showAnalysisSection() && files().length === 0,
                // Validation replaces the board.
                showBoard: loaded && !showAnalysisSection() && files().length > 0,
                searchQuery: search(),
                dirtyLabel:
                    count === 0
                        ? 'All changes saved'
                        : `${count} unsaved change${count === 1 ? '' : 's'}`,
                dirtyClass: `dirty-badge${count > 0 ? ' unsaved' : ''}`,
                saveDisabled: tokensLoading() || saving() || count === 0,
                discardDisabled: tokensLoading() || count === 0,
                validationToggleLabel: showAnalysisSection() ? 'Back to tokens' : 'Validation',
                overviewName: '',
                overviewDescription: '',
                overviewInstructions: '',
                overviewInstructionsClass: 'instructions',
                showMoreLabel: 'Show more',
                showFileError: false,
                fileError: '',
                boardSummary: '',
                showNoMatches: false,
                ...boardView(),
                ...inspectorView(),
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
