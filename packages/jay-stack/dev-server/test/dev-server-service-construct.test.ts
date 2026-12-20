import { describe, expect, it } from 'vitest';
import type { ViteDevServer } from 'vite';
import { DevServerService } from '../lib';

/**
 * DL#276 review N3: `hooks` is an optional last constructor parameter so existing
 * `new DevServerService(...)` call sites keep compiling; without hooks the hook APIs fail loudly.
 */
describe('DevServerService constructed without dev server hooks', () => {
    const service = new DevServerService([], {} as ViteDevServer, '/pages', '/project', {});

    it('should throw a descriptive error from addMiddleware', () => {
        expect(() => service.addMiddleware((_req, _res, next) => next())).toThrow(
            /constructed without dev server hooks/,
        );
    });

    it('should throw a descriptive error from addUpgradeHandler', () => {
        expect(() => service.addUpgradeHandler('/_x/', () => {})).toThrow(
            /constructed without dev server hooks/,
        );
    });
});
