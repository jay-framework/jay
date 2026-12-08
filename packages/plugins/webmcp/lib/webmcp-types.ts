/**
 * Type declarations for the WebMCP API (document.modelContext; navigator.modelContext is
 * the deprecated fallback, DL#259)
 *
 * Based on Chrome Canary's actual ModelContext API:
 *   - clearContext
 *   - provideContext
 *   - registerTool
 *   - unregisterTool
 */

// ── Tool Types ──────────────────────────────────────────────────────────────

export interface ToolInputSchema {
    type: 'object';
    properties: Record<string, { type: string; description?: string; enum?: string[] }>;
    required?: string[];
}

export interface ToolContentItem {
    type: 'text' | 'image' | 'resource';
    text?: string;
    data?: string;
    mimeType?: string;
}

export interface ToolResult {
    content: ToolContentItem[];
    isError?: boolean;
}

export interface Agent {
    requestUserInteraction: <T>(callback: () => T | Promise<T>) => Promise<T>;
}

/** WebMCP tool annotations (hints for the agent; not enforced). */
export interface ToolAnnotations {
    /** The tool does not change page state */
    readOnlyHint?: boolean;
    /** The result can contain user-authored (untrusted) text */
    untrustedContentHint?: boolean;
}

export interface ToolDescriptor {
    name: string;
    description: string;
    inputSchema: ToolInputSchema;
    annotations?: ToolAnnotations;
    execute: (params: Record<string, unknown>, agent: Agent) => ToolResult | Promise<ToolResult>;
}

// ── ModelContextContainer ───────────────────────────────────────────────────

export interface ModelContextContainer {
    /** Clear all registered tools and context */
    clearContext(): void;
    /** Set all tools at once (replaces previously registered tools) */
    provideContext(params: { tools: ToolDescriptor[] }): void;
    /** Register an individual tool (additive) */
    registerTool(tool: ToolDescriptor): void;
    /** Unregister a previously registered tool by name */
    unregisterTool(name: string): void;
}

declare global {
    interface Document {
        modelContext?: ModelContextContainer;
    }
    interface Navigator {
        /** @deprecated use document.modelContext */
        modelContext?: ModelContextContainer;
    }
}
