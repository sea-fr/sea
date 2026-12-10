import {
  getActiveRouter,
  type ActionResultEnvelope,
  type FormActionHandler,
  type FormMethod,
} from '@sea/router';

export interface SubmitContext {
  /** The <form> element being submitted. */
  readonly formElement: HTMLFormElement;
  /** FormData snapshot for this submission, including submitter button value if present. */
  readonly formData: FormData;
  /** Resolved target URL for this action. */
  readonly action: URL;
  /** HTTP method ('post', 'get', etc.). */
  readonly method: string;
  /** AbortController allowing programmatic abort of the request. */
  readonly controller: AbortController;
  /** The button or input element that triggered the submit event, if any. */
  readonly submitter: HTMLElement | null;
  /** Abort this submission before sending the network request. */
  cancel(): void;
}

export interface ActionResultHandlerArgs {
  /** The parsed action result envelope from the server. */
  readonly result: ActionResultEnvelope;
  /** Default state update handler (resets form on success, follows redirects, invalidates loaders). */
  update(options?: { reset?: boolean; invalidateAll?: boolean }): Promise<void>;
}

export type SubmitResultCallback = (
  args: ActionResultHandlerArgs
) => void | Promise<void>;

export type SubmitFunction = (
  context: SubmitContext
) => void | Promise<void> | SubmitResultCallback | Promise<SubmitResultCallback>;

export interface EnhanceOptions {
  /** Custom submit lifecycle callback. */
  onSubmit?: SubmitFunction;
  /** Optional custom action handler (useful for client-side mutations or testing without HTTP). */
  onAction?: FormActionHandler;
  /** Whether to reset form inputs on successful submission. Defaults to `true` for POST. */
  resetOnSuccess?: boolean;
  /** Invalidation target tags or pattern to invalidate after action. */
  invalidate?: string | RegExp | readonly string[];
}

export type EnhanceParam = SubmitFunction | EnhanceOptions | undefined;

/**
 * SvelteKit-style progressive enhancement action for HTML <form> elements.
 *
 * Usage:
 * ```html
 * <form method="POST" action="?/create" use:enhance>
 *   <input name="title" />
 *   <button type="submit">Add</button>
 * </form>
 * ```
 *
 * With custom optimistic or lifecycle handling:
 * ```html
 * <form method="POST" use:enhance={({ formData, cancel }) => {
 *   // run before submit
 *   return async ({ result, update }) => {
 *     // run after server response
 *     await update();
 *   };
 * }}>
 * ```
 */
export function enhance(
  form: HTMLFormElement,
  param?: EnhanceParam
): { update(newParam?: EnhanceParam): void; destroy(): void } {
  let currentParam = param;

  const handleSubmit = async (event: SubmitEvent) => {
    // If target is external or event was already prevented, let default browser submit happen
    if (form.target && form.target !== '_self') return;
    if (event.defaultPrevented) return;

    event.preventDefault();

    const submitter = (event.submitter ?? null) as HTMLElement | null;
    const formActionAttr =
      submitter?.getAttribute('formaction') ?? form.getAttribute('action') ?? '';
    const formMethodAttr = (
      submitter?.getAttribute('formmethod') ??
      form.getAttribute('method') ??
      'POST'
    ).toUpperCase();

    const currentOrigin =
      typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
        ? window.location.origin
        : 'http://localhost';
    const actionUrl = new URL(formActionAttr || (typeof window !== 'undefined' ? window.location.href : 'http://localhost'), currentOrigin);

    const formData = new FormData(form);
    if (submitter && submitter.getAttribute('name')) {
      const name = submitter.getAttribute('name')!;
      const val = submitter.getAttribute('value') ?? '';
      if (!formData.has(name) || formData.get(name) !== val) {
        formData.append(name, val);
      }
    }

    const controller = new AbortController();
    let isCancelled = false;
    const cancel = () => {
      isCancelled = true;
      controller.abort();
    };

    let callback: SubmitFunction | undefined;
    let customAction: FormActionHandler | undefined;
    let resetOnSuccess = true;
    let invalidateTarget: unknown = undefined;

    if (typeof currentParam === 'function') {
      callback = currentParam;
    } else if (currentParam && typeof currentParam === 'object') {
      callback = currentParam.onSubmit;
      customAction = currentParam.onAction;
      if (currentParam.resetOnSuccess !== undefined) {
        resetOnSuccess = currentParam.resetOnSuccess;
      }
      invalidateTarget = currentParam.invalidate;
    }

    let afterSubmit: SubmitResultCallback | void = undefined;
    if (callback) {
      const res = await callback({
        formElement: form,
        formData,
        action: actionUrl,
        method: formMethodAttr,
        controller,
        submitter,
        cancel,
      });
      if (typeof res === 'function') {
        afterSubmit = res;
      }
    }

    if (isCancelled) {
      return;
    }

    const router = getActiveRouter();

    try {
      let resultEnvelope: ActionResultEnvelope;

      if (router) {
        // Use router.submit to ensure signals (isSubmitting, actionData) update in sync
        const rawRes = await router.submit(formData, {
          action: formActionAttr,
          method: formMethodAttr as FormMethod,
          signal: controller.signal,
          onAction: customAction,
          invalidate: invalidateTarget as any,
          resetOnSuccess: false, // We control reset in update()
        });

        // Shape into standard ActionResultEnvelope
        if (rawRes && typeof rawRes === 'object' && (rawRes as { __seaActionFailure?: boolean }).__seaActionFailure) {
          resultEnvelope = {
            __seaAction: true,
            type: 'failure',
            status: (rawRes as { status?: number }).status ?? 400,
            data: rawRes as Record<string, unknown>,
          };
        } else if (rawRes && typeof rawRes === 'object' && (rawRes as { __seaAction?: boolean }).__seaAction) {
          resultEnvelope = rawRes as ActionResultEnvelope;
        } else {
          resultEnvelope = {
            __seaAction: true,
            type: 'success',
            status: 200,
            data: (rawRes ?? {}) as Record<string, unknown>,
          };
        }
      } else if (customAction) {
        const rawRes = await customAction({
          formData,
          url: actionUrl,
          signal: controller.signal,
        });
        if (rawRes && typeof rawRes === 'object' && (rawRes as { __seaActionFailure?: boolean }).__seaActionFailure) {
          resultEnvelope = {
            __seaAction: true,
            type: 'failure',
            status: (rawRes as { status?: number }).status ?? 400,
            data: rawRes as Record<string, unknown>,
          };
        } else if (rawRes && typeof rawRes === 'object' && (rawRes as { __seaAction?: boolean }).__seaAction) {
          resultEnvelope = rawRes as ActionResultEnvelope;
        } else {
          resultEnvelope = {
            __seaAction: true,
            type: 'success',
            status: 200,
            data: (rawRes ?? {}) as Record<string, unknown>,
          };
        }
      } else {
        // Standalone fetch fallback if router context is not mounted
        const res = await fetch(actionUrl.href, {
          method: formMethodAttr,
          headers: {
            Accept: 'application/json',
            'x-sea-action': '1',
          },
          body: formData,
          signal: controller.signal,
        });

        const contentType = res.headers.get('content-type') ?? '';
        const body = contentType.includes('application/json')
          ? await res.json()
          : await res.text();

        if (body && typeof body === 'object' && (body as { __seaAction?: boolean }).__seaAction) {
          resultEnvelope = body as ActionResultEnvelope;
        } else if (!res.ok) {
          resultEnvelope = {
            __seaAction: true,
            type: 'failure',
            status: res.status,
            data: typeof body === 'object' && body !== null ? body : { message: String(body) },
          };
        } else {
          resultEnvelope = {
            __seaAction: true,
            type: 'success',
            status: res.status,
            data: typeof body === 'object' && body !== null ? body : { value: body },
          };
        }
      }

      const defaultUpdate = async (options?: { reset?: boolean; invalidateAll?: boolean }) => {
        const shouldReset = options?.reset ?? (resultEnvelope.type === 'success' && resetOnSuccess);
        if (shouldReset) {
          form.reset();
        }
        if (resultEnvelope.type === 'redirect' && resultEnvelope.location) {
          if (router) {
            await router.navigate(resultEnvelope.location, { replace: true });
          } else if (typeof window !== 'undefined') {
            window.location.assign(resultEnvelope.location);
          }
        } else if (options?.invalidateAll !== false && router) {
          await router.revalidate();
        }
      };

      if (afterSubmit) {
        await afterSubmit({
          result: resultEnvelope,
          update: defaultUpdate,
        });
      } else {
        await defaultUpdate();
      }
    } catch (err: unknown) {
      if (!controller.signal.aborted) {
        throw err;
      }
    }
  };

  const submitListener: EventListener = (event) => {
    void handleSubmit(event as SubmitEvent);
  };

  form.addEventListener('submit', submitListener);

  return {
    update(newParam?: EnhanceParam) {
      currentParam = newParam;
    },
    destroy() {
      form.removeEventListener('submit', submitListener);
    },
  };
}
