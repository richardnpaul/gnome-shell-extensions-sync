#!@GJS@ -m
/**
 * Entry point of the Extensions Sync app, a separate GJS process. The
 * extension spawns it with `gjs -m <extension>/app/main.js` in `enable()` and
 * asks it to quit over D-Bus in `disable()`. All sync logic runs here, never
 * in the GNOME Shell process.
 */
import System from 'system';
import { run } from './bootstrap.js';

const status = await run(import.meta.url, [System.programInvocationName, ...ARGV]);
System.exit(status);
