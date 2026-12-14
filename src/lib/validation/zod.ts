import { z } from "zod";

/**
 * Configure Zod v4 globally in JIT-less mode before any schema is constructed so
 * browsers enforcing strict CSP (`script-src` without `'unsafe-eval'`) never trigger
 * runtime `Function("")` `securitypolicyviolation` errors during schema initialization.
 */
z.config({ jitless: true });

export { z };
