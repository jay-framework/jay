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
    saveDesignSystemTokens,
} from '../../settings-actions.js';
import { buildDesignAnalysisAgentPrompt } from '../../build-analysis-prompt.js';
import type { DesignAnalysisResult } from '../../run-design-analysis.js';
import {
    buildTreeRows,
    draftedInstructions,
    draftedToken,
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
                subheading: `${file.designMdPath} — instructions (markdown after the frontmatter)`,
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

    async function loadTokens(initial: boolean) {
        setTokensLoading(true);
        try {
            const result = await loadDesignSystemTokens({});
            setFiles(result.files);
            setDraft(new Map());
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
        try {
            const result = await saveDesignSystemTokens({ edits });
            await loadTokens(false);
            showStatus(result.message, 'success');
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
                showNoSelection: current.mode === 'none',
                showFileEditor: current.mode === 'file',
                showTokenEditor: current.mode === 'token',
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
            };
        },
    };
}

export const designSystemSettingsPage = makeJayStackComponent()
    .withProps<PageProps>()
    .withFastRender(renderFast)
    .withInteractive(settingsPageConstructor);
