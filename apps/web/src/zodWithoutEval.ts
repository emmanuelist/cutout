import { config } from "zod";

// zod (the SDK's validator) tries `new Function` once to see if it may compile schemas. Our CSP
// blocks it and zod falls back, but each try is reported as a violation, which would hide a real
// one. This is zod's own switch for strict policies; it has to run before the SDK loads.
config({ jitless: true });
