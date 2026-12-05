import { SeaError } from '@sea/shared';

export type RouterErrorCode =
  | 'INVALID_ROUTE_MANIFEST'
  | 'INVALID_ROUTE_PATH'
  | 'INVALID_ROUTE_CONVENTION'
  | 'DUPLICATE_ROUTE'
  | 'CONFLICTING_DYNAMIC_SEGMENT'
  | 'INVALID_CATCH_ALL_SEGMENT'
  | 'REDIRECT_LOOP'
  | 'NAVIGATION_ABORTED'
  | 'NAVIGATION_CANCELLED'
  | 'ROUTER_NOT_FOUND'
  | 'ROUTER_CONTEXT_MISSING'
  | 'LOADER_ERROR'
  | 'ACTION_ERROR';

export class SeaRouterError extends SeaError {
  override readonly code: RouterErrorCode;

  constructor(code: RouterErrorCode, message: string, options?: ErrorOptions) {
    super(code, message, options);
    this.name = 'SeaRouterError';
    this.code = code;
  }
}
