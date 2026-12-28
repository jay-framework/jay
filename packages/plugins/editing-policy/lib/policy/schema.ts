// Policy file schema (DL#231 §6.1). All rules hang off selectors; a policy is read from the baseline.

/** Rule names. What each governs is decided by file type, not by the selector (DL#291 §1 table). */
export const RULE_NAMES = [
    'content',
    'design',
    'code',
    'create',
    'delete',
    'overrideRoute',
    'policy',
    'edit',
    'publish',
    'onViolation',
] as const;
export type RuleName = (typeof RULE_NAMES)[number];

/** Rules that DL#291 removed, with what to write instead. */
export const REMOVED_RULES: Record<string, string> = {
    rename: 'Remove it. Moving a page needs `delete` at the old place and `create` at the new one; any other file needs the rule for its type on both paths',
    dependencies:
        'Remove it; `code` covers `package.json` and lockfiles. To keep packages locked where `code` is `yes`, add a selector for those files with `code: no`',
    config: 'Remove it; `code` covers config files. To open a single file, add a selector for it with `code: yes`',
    css: 'Remove it; `design` covers CSS and `.css` files. To keep stylesheets closed where `design` is `yes`, add a selector for them with `design: no`',
};

/**
 * The rules that allow or deny a kind of edit, in the order they are reported (DL#285). Leaves out
 * `overrideRoute` (`compare` never enforces it) and the modifiers `edit`, `publish` and `onViolation`.
 */
export const EDIT_RULES = [
    'content',
    'design',
    'create',
    'code',
    'delete',
    'policy',
] as const satisfies readonly RuleName[];
export type EditRule = (typeof EDIT_RULES)[number];

/**
 * Allowed values per rule. YAML 1.2 parses bare `yes`/`no` as the strings `"yes"`/`"no"`; booleans
 * (`true`/`false`) are normalised to `"yes"`/`"no"` by the parser so every value here is a string.
 */
export const RULE_VALUES: Record<RuleName, readonly string[]> = {
    content: ['yes', 'no'],
    design: ['yes', 'no', 'designSystemOnly'],
    code: ['yes', 'no'],
    create: ['yes', 'no', 'from-template'],
    delete: ['yes', 'no'],
    overrideRoute: ['any', 'from-template', 'no'],
    policy: ['yes', 'no'],
    edit: ['no'],
    publish: ['direct', 'review'],
    onViolation: ['review', 'block'],
};

export type RuleSet = Partial<Record<RuleName, string>>;

export interface RoleSelectorRule {
    selector: string;
    rules: RuleSet;
}

export interface Correctness {
    /** The candidate must pass `jay-stack validate` (checked by the caller, passed in via --validated). */
    validate?: boolean;
}

export interface PolicyFile {
    version: number;
    /** Fail-safe role when the caller passes none; point it at the most restrictive role. */
    defaultRole?: string;
    /** Globs selecting the components that are templates (DL#196). Default `src/components/templates/**`. */
    templates?: string[];
    correctness?: Correctness;
    roles: Record<string, RoleSelectorRule[]>;
    /** The markdown body: agent guidelines, exposed verbatim through the agent-kit. */
    body: string;
}

/** The reserved role: no role rules, still subject to `correctness`. Never inferred from a name. */
export const ADMIN_ROLE = 'admin';

/** Default templates glob when the policy omits `templates`. */
export const DEFAULT_TEMPLATES_GLOB = 'src/components/templates/**';

export const SUPPORTED_VERSION = 1;
