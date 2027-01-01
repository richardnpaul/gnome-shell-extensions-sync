import { format, logger } from '../../src/shared/utils.js';

describe('shared/utils', () => {
  describe('logger', () => {
    it('logs debug output with the extension and module prefix', () => {
      logger('module').debug('hello');
      expect(console.debug).toHaveBeenCalledWith('[extensions-sync] [module] hello');
    });

    it('logs warnings with the extension and module prefix', () => {
      logger('module').warn('careful');
      expect(console.warn).toHaveBeenCalledWith('[extensions-sync] [module] careful');
    });
  });

  describe('format', () => {
    it('replaces each %s in order', () => {
      expect(format('%s and %s', 'a', 'b')).toBe('a and b');
    });

    it('replaces missing arguments with an empty string', () => {
      expect(format('%s-%s', 'a')).toBe('a-');
    });

    it('stringifies non-string arguments', () => {
      expect(format('%s', 42)).toBe('42');
    });

    it('leaves strings without specifiers untouched', () => {
      expect(format('plain', 'unused')).toBe('plain');
    });
  });
});
