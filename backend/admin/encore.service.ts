import { Service } from "encore.dev/service";
import { sentryMiddleware } from "../observability/sentry";
import { keyScopeMiddleware } from "../auth/keyScope";

export default new Service("admin", { middlewares: [keyScopeMiddleware, sentryMiddleware] });
