export interface Logger {
  debug(message: string): void;
  warn(message: string): void;
}

/**
 * Creates a module logger. Debug output goes to the journal at debug level,
 * which is hidden unless G_MESSAGES_DEBUG is set, so normal use stays quiet.
 */
export const logger = (prefix: string): Logger => ({
  debug: (message: string) => console.debug(`[extensions-sync] [${prefix}] ${message}`),
  warn: (message: string) => console.warn(`[extensions-sync] [${prefix}] ${message}`),
});

/** Replaces each `%s` in a (translated) string with the next argument. */
export const format = (str: string, ...args: unknown[]): string => {
  let index = 0;
  return str.replace(/%s/g, () => (index < args.length ? String(args[index++]) : ''));
};
