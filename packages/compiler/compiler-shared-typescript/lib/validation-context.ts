import type { ComponentCode } from './sources/source-file-cache';

declare module '@jay-framework/compiler-shared' {
    interface JayHtmlValidationContext {
        /**
         * The component's parsed code (DL#284). `undefined` when the jay-html has no component file.
         * Typed once a validator imports anything from `@jay-framework/compiler-shared-typescript`.
         */
        code?: ComponentCode;
    }
}
