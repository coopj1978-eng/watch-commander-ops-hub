import { Service } from "encore.dev/service";
import { sentryMiddleware } from "../observability/sentry";
import { keyScopeMiddleware } from "../auth/keyScope";

// The Station Assistant: a chat for WCs and CCs over the SOPs and the hub's
// own records (John, Dec 2026). See prompt.ts and lib/assistantRules.ts.
export default new Service("assistant", { middlewares: [keyScopeMiddleware, sentryMiddleware] });
