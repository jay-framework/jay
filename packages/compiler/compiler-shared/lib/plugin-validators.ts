import { TemplatePart } from './validator-utils';

/** A place in component code, as opposed to the jay-html. */
export interface CodeLocation {
    /** Project-relative path of the `.ts` / `.js` file. */
    file: string;
    /** 1-based. */
    line: number;
}

export interface JayHtmlValidationFinding {
    severity: 'error' | 'warning';
    message: string;
    suggestion?: string;
    element?: string;
    attribute?: string;
    /** `<prefix>/<rule>`, e.g. `a11y/focus-non-focusable-ref`. */
    rule?: string;
    /**
     * Set when the finding is in component code. With `rule`, a `// jay-allow: <rule>` comment at the
     * location suppresses the finding if it is a warning (DL#284).
     */
    location?: CodeLocation;
}

export interface JayHtmlHeadMeta {
    /** `lang` of the template's `<html>` element (DL#277). */
    lang?: TemplatePart[];
    title?: TemplatePart[];
    meta: Array<{
        name?: string;
        property?: string;
        content: TemplatePart[];
    }>;
    links: Array<{
        rel: string;
        href: TemplatePart[];
        [key: string]: any;
    }>;
    /** Non-empty head `<style>` texts, in order (they are also merged into the context's `css`). */
    styles?: string[];
}

/**
 * The head metadata a page serves: lang, title, meta and links. `styles` exists only for validation,
 * so it stays out of build artifacts and the server cache (DL #244).
 */
export function servedHeadMeta(headMeta: JayHtmlHeadMeta | undefined): JayHtmlHeadMeta | undefined {
    if (!headMeta) return undefined;
    const { lang, title, meta, links } = headMeta;
    return { ...(lang && { lang }), ...(title && { title }), meta, links };
}

export interface JayHtmlValidationContext {
    body: any;
    filePath: string;
    projectRoot: string;
    css?: string;
    head?: JayHtmlHeadMeta;
    /** Per-page validation overrides from <script type="application/jay-validations">. Keyed by plugin name. */
    validationOverrides?: Record<string, Record<string, boolean | string[]>>;
    contract?: {
        name: string;
        tags: Array<{
            tag: string;
            type: number[];
            meta?: Record<string, string>;
            tags?: any[];
            repeated?: boolean;
            [key: string]: any;
        }>;
        props?: Array<{ name: string; required?: boolean; [key: string]: any }>;
        params?: Array<{ name: string; kind: string }>;
    };
    headlessImports: Array<{
        key?: string;
        contractName: string;
        contract?: JayHtmlValidationContext['contract'];
        providedHeadTags?: string[];
    }>;
}

export type JayHtmlValidatorFn = (
    context: JayHtmlValidationContext,
) => JayHtmlValidationFinding[] | Promise<JayHtmlValidationFinding[]>;

/**
 * Context for a project-level validator (DL#232). Unlike {@link JayHtmlValidationContext},
 * it is invoked once per project, not once per jay-html file, so it carries no parsed DOM.
 *
 * Deliberately small (DL#232 decision C): `projectRoot` + the plugin's own `settings`. No parsed
 * `.jay` config — `JayConfig` lives in stack-cli, above this package; a validator that needs config
 * loads it via `projectRoot`. Widen only when a validator needs it.
 */
export interface ProjectValidationContext {
    projectRoot: string;
    /** The plugin's own settings, as for other plugin entry points. */
    settings?: unknown;
}

export interface ProjectValidationFinding {
    severity: 'error' | 'warning';
    /** Project-relative path, or `.jay` for a config finding. */
    file: string;
    message: string;
    /** Agent-actionable suggestion, as in DL#145. */
    suggestion?: string;
}

export type ProjectValidatorFn = (
    context: ProjectValidationContext,
) => ProjectValidationFinding[] | Promise<ProjectValidationFinding[]>;
