import { batch, computed, createRoot, effect, flushSync, getOwner, onCleanup, signal } from '@sea/reactivity';
import type { ActionReturn } from '@sea/dom';
import {
  cloneDeep,
  deepEqual,
  formatBracketPath,
  formatDotPath,
  formDataToValues,
  getByPath,
  getPathAliases,
  parsePathSegments,
  setByPath,
  valuesToFormData,
} from './path.js';
import { extractValidationPayload, isStandardSchema, validateSchema } from './schema.js';
import type {
  DirtyMap,
  EnhanceFormActionOptions,
  FieldAttrs,
  FieldErrorsMap,
  FieldHandle,
  FormErrors,
  FormHandle,
  FormOptions,
  FormSubmitResult,
  SchemaValidationOutcome,
  StandardSchemaV1,
  TouchedMap,
} from './types.js';

const ROUTER_STATE_KEY = Symbol.for('@sea/router.runtimeContext');

interface ActiveRouterLike {
  readonly actionData?: () => unknown;
  submit?(target: HTMLFormElement | FormData, options?: Record<string, unknown>): Promise<unknown>;
  navigate?(to: string, options?: Record<string, unknown>): Promise<boolean>;
  revalidate?(): Promise<boolean>;
}

function getOptionalActiveRouter(): ActiveRouterLike | null {
  const g = globalThis as Record<symbol, unknown>;
  const state = g[ROUTER_STATE_KEY] as { activeRouter?: ActiveRouterLike | null; routerStack?: ActiveRouterLike[] } | undefined;
  if (!state) return null;
  if (state.routerStack && state.routerStack.length > 0) {
    return state.routerStack[state.routerStack.length - 1] ?? null;
  }
  return state.activeRouter ?? null;
}

function isFieldKeyMatch(candidateKey: string, targetAliases: readonly string[]): boolean {
  for (const alias of targetAliases) {
    if (
      candidateKey === alias ||
      candidateKey.startsWith(`${alias}.`) ||
      candidateKey.startsWith(`${alias}[`)
    ) {
      return true;
    }
  }
  return false;
}

function readDomControlValue(form: HTMLFormElement, el: HTMLElement): unknown {
  const tag = el.tagName.toUpperCase();
  const name = el.getAttribute('name');
  if (tag === 'INPUT') {
    const inp = el as HTMLInputElement;
    const type = (inp.type || 'text').toLowerCase();
    if (type === 'checkbox') {
      if (name) {
        const group = Array.from(form.querySelectorAll('input[type="checkbox"]')).filter(
          (node) => node.getAttribute('name') === name
        ) as HTMLInputElement[];
        if (group.length > 1 || name.endsWith('[]')) {
          return group.filter((g) => g.checked).map((g) => g.value);
        }
      }
      return inp.checked;
    }
    if (type === 'radio') {
      if (name) {
        const checked = Array.from(form.querySelectorAll('input[type="radio"]')).find(
          (node) =>
            node.getAttribute('name') === name && (node as HTMLInputElement).checked
        ) as HTMLInputElement | undefined;
        return checked ? checked.value : '';
      }
      return inp.checked ? inp.value : '';
    }
    if (type === 'file') {
      return inp.multiple ? Array.from(inp.files ?? []) : (inp.files?.[0] ?? null);
    }
    return inp.value;
  }
  if (tag === 'SELECT') {
    const sel = el as HTMLSelectElement;
    if (sel.multiple) {
      return Array.from(sel.selectedOptions).map((opt) => opt.value);
    }
    return sel.value;
  }
  if (tag === 'TEXTAREA') {
    return (el as HTMLTextAreaElement).value;
  }
  return (el as HTMLInputElement).value;
}

function writeDomControlValue(form: HTMLFormElement, el: HTMLElement, value: unknown): void {
  const tag = el.tagName.toUpperCase();
  const name = el.getAttribute('name');
  if (tag === 'INPUT') {
    const inp = el as HTMLInputElement;
    const type = (inp.type || 'text').toLowerCase();
    if (type === 'checkbox') {
      if (Array.isArray(value)) {
        inp.checked = value.map(String).includes(inp.value);
      } else {
        inp.checked = Boolean(value);
      }
      return;
    }
    if (type === 'radio') {
      inp.checked = value !== undefined && value !== null && String(value) === inp.value;
      return;
    }
    if (type === 'file') {
      if (value === null || value === undefined || value === '') {
        inp.value = '';
      }
      return;
    }
    const nextStr = value === undefined || value === null ? '' : String(value);
    if (inp.value !== nextStr) {
      inp.value = nextStr;
    }
    return;
  }
  if (tag === 'SELECT') {
    const sel = el as HTMLSelectElement;
    if (sel.multiple && Array.isArray(value)) {
      const set = new Set(value.map(String));
      for (const opt of Array.from(sel.options)) {
        opt.selected = set.has(opt.value);
      }
    } else {
      const nextStr = value === undefined || value === null ? '' : String(value);
      if (sel.value !== nextStr) {
        sel.value = nextStr;
      }
    }
    return;
  }
  if (tag === 'TEXTAREA') {
    const ta = el as HTMLTextAreaElement;
    const nextStr = value === undefined || value === null ? '' : String(value);
    if (ta.value !== nextStr) {
      ta.value = nextStr;
    }
    return;
  }
  void name;
}

function collectNamedControls(form: HTMLFormElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  const raw = form.querySelectorAll('input[name], select[name], textarea[name]');
  for (let i = 0; i < raw.length; i++) {
    const node = raw[i];
    if (node) out.push(node as HTMLElement);
  }
  return out;
}

/**
 * Creates a fine-grained reactive form controller with blur/submit Standard Schema (Zod) validation
 * and seamless `@sea/kit` server action error mapping.
 */
export function createForm<
  TValues extends Record<string, unknown> = Record<string, unknown>,
  TSchema extends StandardSchemaV1 | undefined = StandardSchemaV1<TValues, unknown> | undefined
>(options: FormOptions<TValues, TSchema> = {}): FormHandle<TValues, TSchema> {
  const validateOn = options.validateOn ?? 'blur';
  const revalidateOn = options.revalidateOn ?? 'change';
  const emptyStringToUndefined = options.emptyStringToUndefined ?? false;
  const resetOnSuccessDefault = options.resetOnSuccess ?? false;
  const focusFirstError = options.focusFirstError ?? true;
  const syncRouterAction = options.syncRouterAction ?? true;

  let baselineValues = cloneDeep((options.initialValues ?? {}) as TValues);

  const valuesSig = signal<TValues>(cloneDeep(baselineValues));
  const errorsSig = signal<FormErrors>({});
  const fieldErrorsSig = signal<FieldErrorsMap>({});
  const formErrorSig = signal<string | undefined>(undefined);
  const touchedSig = signal<TouchedMap>({});
  const dirtySig = signal<DirtyMap>({});
  const submittingSig = signal<boolean>(false);
  const validatingSig = signal<boolean>(false);
  const submitCountSig = signal<number>(0);
  const submittedSig = signal<boolean>(false);
  const dataSig = signal<unknown>(undefined);

  const isDirtyComputed = computed(() => {
    const dirtyMap = dirtySig.get();
    for (const key in dirtyMap) {
      if (dirtyMap[key]) return true;
    }
    return false;
  });

  const isValidComputed = computed(() => {
    const errs = errorsSig.get();
    return Object.keys(errs).length === 0 && !formErrorSig.get();
  });

  let boundFormElement: HTMLFormElement | null = null;
  let boundActionOptions: EnhanceFormActionOptions | undefined;
  let validationCounter = 0;
  let lastSyncedRouterPayload: unknown = undefined;

  const lookupError = (path: string): string | undefined => {
    const errs = errorsSig.get();
    for (const alias of getPathAliases(path)) {
      if (errs[alias]) return errs[alias];
    }
    return undefined;
  };

  const lookupFieldErrors = (path: string): readonly string[] => {
    const map = fieldErrorsSig.get();
    for (const alias of getPathAliases(path)) {
      if (map[alias] && map[alias]!.length > 0) return map[alias]!;
    }
    return [];
  };

  const updateDirtyForPath = (path: string, nextValues: TValues): void => {
    const canonical = formatBracketPath(path) || path;
    const aliases = getPathAliases(path);
    const baseVal = getByPath(baselineValues, canonical);
    const currVal = getByPath(nextValues, canonical);
    const isFieldDirtyNow = !deepEqual(currVal, baseVal);

    const prevDirty = dirtySig.peek();
    const nextDirty: DirtyMap = { ...prevDirty };
    for (const alias of aliases) {
      if (isFieldDirtyNow) {
        nextDirty[alias] = true;
      } else {
        delete nextDirty[alias];
      }
    }
    dirtySig.set(nextDirty);
  };

  const runValidateField = async (path: string): Promise<boolean> => {
    if (!options.schema || !isStandardSchema(options.schema)) {
      return !lookupError(path);
    }

    const mySeq = ++validationCounter;
    validatingSig.set(true);
    try {
      const outcome = await validateSchema(valuesSig.peek(), options.schema, {
        emptyStringToUndefined,
      });

      const aliases = getPathAliases(path);
      const nextErrors: FormErrors = {};
      const nextFieldErrors: FieldErrorsMap = {};

      const prevErrors = errorsSig.peek();
      for (const [k, msg] of Object.entries(prevErrors)) {
        if (!isFieldKeyMatch(k, aliases)) {
          nextErrors[k] = msg;
        }
      }

      const prevFieldErrors = fieldErrorsSig.peek();
      for (const [k, msgs] of Object.entries(prevFieldErrors)) {
        if (!isFieldKeyMatch(k, aliases)) {
          nextFieldErrors[k] = [...msgs];
        }
      }

      let hasTargetError = false;
      for (const [k, msg] of Object.entries(outcome.errors)) {
        if (isFieldKeyMatch(k, aliases)) {
          nextErrors[k] = msg;
          hasTargetError = true;
        }
      }
      for (const [k, msgs] of Object.entries(outcome.fieldErrors)) {
        if (isFieldKeyMatch(k, aliases)) {
          nextFieldErrors[k] = [...msgs];
          hasTargetError = true;
        }
      }

      batch(() => {
        errorsSig.set(nextErrors);
        fieldErrorsSig.set(nextFieldErrors);
        if (Object.keys(nextErrors).length === 0 && !outcome.formError) {
          formErrorSig.set(undefined);
        }
      });
      flushSync();

      return !hasTargetError;
    } finally {
      if (mySeq === validationCounter) {
        validatingSig.set(false);
      }
    }
  };

  const runValidateAll = async (): Promise<SchemaValidationOutcome<
    TSchema extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<TSchema> : TValues,
    TValues
  >> => {
    const currentValues = valuesSig.peek();
    if (!options.schema || !isStandardSchema(options.schema)) {
      return {
        valid: true,
        data: currentValues as unknown as TSchema extends StandardSchemaV1
          ? StandardSchemaV1.InferOutput<TSchema>
          : TValues,
        values: currentValues,
        errors: errorsSig.peek(),
        fieldErrors: fieldErrorsSig.peek(),
        issues: [],
      };
    }

    const mySeq = ++validationCounter;
    validatingSig.set(true);
    try {
      const outcome = await validateSchema(currentValues, options.schema, {
        emptyStringToUndefined,
      });

      batch(() => {
        errorsSig.set(outcome.errors);
        fieldErrorsSig.set(outcome.fieldErrors);
        formErrorSig.set(outcome.formError);
      });
      flushSync();

      return outcome as SchemaValidationOutcome<
        TSchema extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<TSchema> : TValues,
        TValues
      >;
    } finally {
      if (mySeq === validationCounter) {
        validatingSig.set(false);
      }
    }
  };

  const applyServerResult = (rawResult: unknown): FormSubmitResult<unknown, TValues> => {
    const extracted = extractValidationPayload(rawResult);

    if (extracted.kind === 'redirect') {
      batch(() => {
        errorsSig.set({});
        fieldErrorsSig.set({});
        formErrorSig.set(undefined);
      });
      flushSync();
      return {
        ok: true,
        values: valuesSig.peek(),
        errors: {},
        fieldErrors: {},
        redirected: extracted.location,
        serverStatus: extracted.status,
      };
    }

    if (extracted.kind === 'failure' || extracted.kind === 'error') {
      batch(() => {
        errorsSig.set(extracted.errors);
        fieldErrorsSig.set(extracted.fieldErrors);
        formErrorSig.set(extracted.formError);
        if (extracted.data !== undefined) {
          dataSig.set(extracted.data);
        }
        // Mark fields returned with server errors as touched so UI displays them automatically
        const nextTouched: TouchedMap = { ...touchedSig.peek() };
        for (const errKey of Object.keys(extracted.errors)) {
          if (errKey !== '_root') {
            for (const alias of getPathAliases(errKey)) {
              nextTouched[alias] = true;
            }
          }
        }
        touchedSig.set(nextTouched);
      });
      flushSync();

      return {
        ok: false,
        data: extracted.data,
        values: valuesSig.peek(),
        errors: extracted.errors,
        fieldErrors: extracted.fieldErrors,
        formError: extracted.formError,
        serverStatus: extracted.status,
      };
    }

    batch(() => {
      errorsSig.set({});
      fieldErrorsSig.set({});
      formErrorSig.set(undefined);
      dataSig.set(extracted.data ?? rawResult);
    });
    flushSync();

    return {
      ok: true,
      data: extracted.data ?? rawResult,
      values: valuesSig.peek(),
      errors: {},
      fieldErrors: {},
      serverStatus: extracted.status ?? 200,
    };
  };

  const markFieldsTouchedOnSubmit = (extraKeys: readonly string[] = []): void => {
    const nextTouched: TouchedMap = { ...touchedSig.peek() };
    const collectPaths = (obj: unknown, prefix = ''): void => {
      if (obj === null || typeof obj !== 'object') {
        if (prefix) {
          for (const alias of getPathAliases(prefix)) nextTouched[alias] = true;
        }
        return;
      }
      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) {
          collectPaths(obj[i], `${prefix}[${i}]`);
        }
        return;
      }
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        const nextPrefix = prefix ? `${prefix}.${k}` : k;
        collectPaths(v, nextPrefix);
      }
    };

    collectPaths(valuesSig.peek());
    if (boundFormElement) {
      for (const ctrl of collectNamedControls(boundFormElement)) {
        const name = ctrl.getAttribute('name');
        if (name) {
          for (const alias of getPathAliases(name)) nextTouched[alias] = true;
        }
      }
    }
    for (const k of extraKeys) {
      if (k !== '_root') {
        for (const alias of getPathAliases(k)) nextTouched[alias] = true;
      }
    }
    touchedSig.set(nextTouched);
  };

  const focusFirstInvalidControl = (errors: FormErrors): void => {
    if (!focusFirstError || !boundFormElement) return;
    const errorKeys = Object.keys(errors).filter((k) => k !== '_root');
    if (errorKeys.length === 0) return;

    const controls = collectNamedControls(boundFormElement);
    for (const ctrl of controls) {
      const name = ctrl.getAttribute('name');
      if (!name) continue;
      const aliases = getPathAliases(name);
      if (aliases.some((alias) => errors[alias])) {
        if (typeof ctrl.focus === 'function') {
          ctrl.focus();
        }
        break;
      }
    }
  };

  const reset = (
    nextValues?: Partial<TValues>,
    resetOpts?: { readonly keepSubmitted?: boolean }
  ): void => {
    if (nextValues !== undefined) {
      baselineValues = cloneDeep(nextValues as TValues);
    }
    const fresh = cloneDeep(baselineValues);
    batch(() => {
      valuesSig.set(fresh);
      errorsSig.set({});
      fieldErrorsSig.set({});
      formErrorSig.set(undefined);
      touchedSig.set({});
      dirtySig.set({});
      if (!resetOpts?.keepSubmitted) {
        submittedSig.set(false);
      }
    });
    flushSync();

    if (boundFormElement) {
      if (typeof boundFormElement.reset === 'function') {
        boundFormElement.reset();
      }
      for (const ctrl of collectNamedControls(boundFormElement)) {
        const name = ctrl.getAttribute('name');
        if (!name) continue;
        const val = getByPath(fresh, name);
        if (val !== undefined) {
          writeDomControlValue(boundFormElement, ctrl, val);
        }
      }
    }
  };

  const formHandle: FormHandle<TValues, TSchema> = {
    values: () => valuesSig.get(),
    errors: () => errorsSig.get(),
    fieldErrors: () => fieldErrorsSig.get(),
    formError: () => formErrorSig.get(),
    touched: () => touchedSig.get(),
    dirty: () => dirtySig.get(),
    isDirty: () => isDirtyComputed.get(),
    isValid: () => isValidComputed.get(),
    isValidating: () => validatingSig.get(),
    isSubmitting: () => submittingSig.get(),
    submitCount: () => submitCountSig.get(),
    isSubmitted: () => submittedSig.get(),
    data: () => dataSig.get(),

    getValue<T = unknown>(path: string | keyof TValues): T {
      return getByPath<T>(valuesSig.get(), String(path)) as T;
    },

    setValue(path: string, value: unknown, opts?: { validate?: boolean; touch?: boolean }): void {
      const next = setByPath(valuesSig.peek(), path, value);
      batch(() => {
        valuesSig.set(next);
        updateDirtyForPath(path, next);
        if (opts?.touch) {
          const nextTouched = { ...touchedSig.peek() };
          for (const alias of getPathAliases(path)) nextTouched[alias] = true;
          touchedSig.set(nextTouched);
        }
      });
      flushSync();

      const hasExistingError = Boolean(lookupError(path));
      const shouldValidate =
        opts?.validate === true ||
        (opts?.validate !== false &&
          (validateOn === 'change' || (revalidateOn === 'change' && hasExistingError)));

      if (shouldValidate) {
        void runValidateField(path);
      }
    },

    setValues(nextPartial: Partial<TValues>, opts?: { replace?: boolean; validate?: boolean }): void {
      const base = opts?.replace ? ({} as TValues) : valuesSig.peek();
      let next = cloneDeep(base);
      for (const [k, v] of Object.entries(nextPartial as Record<string, unknown>)) {
        next = setByPath(next, k, v);
      }

      batch(() => {
        valuesSig.set(next);
        for (const k of Object.keys(nextPartial)) {
          updateDirtyForPath(k, next);
        }
      });
      flushSync();

      if (opts?.validate) {
        void runValidateAll();
      }
    },

    getError(path: string): string | undefined {
      return lookupError(path);
    },

    getFieldErrors(path: string): readonly string[] {
      return lookupFieldErrors(path);
    },

    setError(path: string, message: string | readonly string[] | undefined): void {
      const aliases = path === '_root' ? ['_root'] : getPathAliases(path);
      const nextErrors: FormErrors = { ...errorsSig.peek() };
      const nextFieldErrors: FieldErrorsMap = { ...fieldErrorsSig.peek() };

      if (
        message === undefined ||
        message === '' ||
        (Array.isArray(message) && message.length === 0)
      ) {
        for (const alias of aliases) {
          delete nextErrors[alias];
          delete nextFieldErrors[alias];
        }
        batch(() => {
          errorsSig.set(nextErrors);
          fieldErrorsSig.set(nextFieldErrors);
          if (path === '_root') formErrorSig.set(undefined);
        });
        flushSync();
        return;
      }

      const list = Array.isArray(message) ? [...message] : [message];
      for (const alias of aliases) {
        nextErrors[alias] = list[0]!;
        nextFieldErrors[alias] = [...list];
      }
      batch(() => {
        errorsSig.set(nextErrors);
        fieldErrorsSig.set(nextFieldErrors);
        if (path === '_root') formErrorSig.set(list[0]);
      });
      flushSync();
    },

    setErrors(errorsInput: Record<string, string | readonly string[] | undefined>, rootError?: string): void {
      const nextErrors: FormErrors = {};
      const nextFieldErrors: FieldErrorsMap = {};

      for (const [k, v] of Object.entries(errorsInput)) {
        if (!v || (Array.isArray(v) && v.length === 0)) continue;
        const list = Array.isArray(v) ? v.filter(Boolean) : [v];
        if (list.length === 0) continue;
        const aliases = k === '_root' ? ['_root'] : getPathAliases(k);
        for (const alias of aliases) {
          nextErrors[alias] = list[0]!;
          nextFieldErrors[alias] = [...list];
        }
      }

      batch(() => {
        errorsSig.set(nextErrors);
        fieldErrorsSig.set(nextFieldErrors);
        formErrorSig.set(rootError ?? nextErrors._root);
      });
      flushSync();
    },

    clearErrors(path?: string): void {
      if (path === undefined) {
        batch(() => {
          errorsSig.set({});
          fieldErrorsSig.set({});
          formErrorSig.set(undefined);
        });
        flushSync();
        return;
      }
      const aliases = path === '_root' ? ['_root'] : getPathAliases(path);
      const nextErrors: FormErrors = {};
      const nextFieldErrors: FieldErrorsMap = {};
      for (const [k, msg] of Object.entries(errorsSig.peek())) {
        if (!isFieldKeyMatch(k, aliases)) nextErrors[k] = msg;
      }
      for (const [k, msgs] of Object.entries(fieldErrorsSig.peek())) {
        if (!isFieldKeyMatch(k, aliases)) nextFieldErrors[k] = [...msgs];
      }
      batch(() => {
        errorsSig.set(nextErrors);
        fieldErrorsSig.set(nextFieldErrors);
        if (path === '_root') formErrorSig.set(undefined);
      });
      flushSync();
    },

    isTouched(path: string): boolean {
      const t = touchedSig.get();
      for (const alias of getPathAliases(path)) {
        if (t[alias]) return true;
      }
      return false;
    },

    setTouched(path: string, touched = true, opts?: { validate?: boolean }): void {
      const next = { ...touchedSig.peek() };
      for (const alias of getPathAliases(path)) {
        next[alias] = touched;
      }
      touchedSig.set(next);
      flushSync();

      const shouldValidate =
        opts?.validate === true ||
        (opts?.validate !== false && touched && (validateOn === 'blur' || validateOn === 'change'));
      if (shouldValidate) {
        void runValidateField(path);
      }
    },

    isFieldDirty(path: string): boolean {
      const d = dirtySig.get();
      for (const alias of getPathAliases(path)) {
        if (d[alias]) return true;
      }
      return false;
    },

    field<TValue = unknown>(path: string): FieldHandle<TValue> {
      const canonical = formatBracketPath(path) || path;
      const dotAlias = formatDotPath(path);
      const errorIdBase = (dotAlias || canonical).replace(/[^a-zA-Z0-9_-]/g, '-');

      return {
        name: canonical,
        value: () => getByPath<TValue>(valuesSig.get(), canonical) as TValue,
        error: () => lookupError(canonical),
        errors: () => lookupFieldErrors(canonical),
        touched: () => formHandle.isTouched(canonical),
        dirty: () => formHandle.isFieldDirty(canonical),
        valid: () => !lookupError(canonical),
        invalid: () => Boolean(lookupError(canonical)),
        attrs: (): FieldAttrs => {
          const hasErr = Boolean(lookupError(canonical));
          return {
            name: canonical,
            'aria-invalid': hasErr ? 'true' : undefined,
            'aria-describedby': hasErr ? `${errorIdBase}-error` : undefined,
          };
        },
        setValue(val: TValue, opts) {
          formHandle.setValue(canonical, val, opts);
        },
        setError(message) {
          formHandle.setError(canonical, message);
        },
        clearError() {
          formHandle.clearErrors(canonical);
        },
        async blur(): Promise<boolean> {
          const next = { ...touchedSig.peek() };
          for (const alias of getPathAliases(canonical)) next[alias] = true;
          touchedSig.set(next);
          flushSync();
          if (validateOn === 'blur' || validateOn === 'change') {
            return runValidateField(canonical);
          }
          return !lookupError(canonical);
        },
        validate: () => runValidateField(canonical),
        reset() {
          const baseVal = getByPath(baselineValues, canonical);
          formHandle.setValue(canonical, cloneDeep(baseVal), { validate: false, touch: false });
          const nextTouched = { ...touchedSig.peek() };
          for (const alias of getPathAliases(canonical)) delete nextTouched[alias];
          touchedSig.set(nextTouched);
          formHandle.clearErrors(canonical);
        },
        input(node: HTMLElement, actionOpts?: { errorId?: string }) {
          if (!node.getAttribute('name')) {
            node.setAttribute('name', canonical);
          }
          const formScope = boundFormElement ?? (node.closest?.('form') as HTMLFormElement | null);
          const initialFieldVal = getByPath(valuesSig.peek(), canonical);
          if (initialFieldVal !== undefined && formScope) {
            writeDomControlValue(formScope, node, initialFieldVal);
          }

          let currentErrorId = actionOpts?.errorId ?? `${errorIdBase}-error`;
          let disposeEffect: (() => void) | null = null;
          createRoot((dispose) => {
            disposeEffect = dispose;
            effect(() => {
              const errMsg = lookupError(canonical);
              if (errMsg) {
                node.setAttribute('aria-invalid', 'true');
                node.setAttribute('aria-describedby', currentErrorId);
              } else {
                node.removeAttribute('aria-invalid');
                node.removeAttribute('aria-describedby');
              }
            });
          });

          const onInput = (): void => {
            const ownerForm = formScope ?? (node.closest?.('form') as HTMLFormElement | null);
            const nextVal = ownerForm ? readDomControlValue(ownerForm, node) : (node as HTMLInputElement).value;
            formHandle.setValue(canonical, nextVal);
          };

          const onBlur = (): void => {
            const next = { ...touchedSig.peek() };
            for (const alias of getPathAliases(canonical)) next[alias] = true;
            touchedSig.set(next);
            flushSync();
            if (validateOn === 'blur' || validateOn === 'change') {
              void runValidateField(canonical);
            }
          };

          node.addEventListener('input', onInput);
          node.addEventListener('blur', onBlur);

          return {
            update(nextOpts?: { errorId?: string }) {
              if (nextOpts?.errorId) currentErrorId = nextOpts.errorId;
            },
            destroy() {
              node.removeEventListener('input', onInput);
              node.removeEventListener('blur', onBlur);
              disposeEffect?.();
            },
          };
        },
      };
    },

    validateField: runValidateField,
    validate: runValidateAll,
    applyServerResult,
    reset,

    async submit(targetOrEvent?: HTMLFormElement | Event): Promise<FormSubmitResult<unknown, TValues>> {
      let formEl = boundFormElement ?? undefined;
      let submitEvent: Event | undefined;

      if (targetOrEvent) {
        if (typeof (targetOrEvent as Event).preventDefault === 'function') {
          submitEvent = targetOrEvent as Event;
          submitEvent.preventDefault();
          const currentTarget = (submitEvent.currentTarget ?? submitEvent.target) as HTMLElement | null;
          if (currentTarget && currentTarget.tagName?.toUpperCase() === 'FORM') {
            formEl = currentTarget as HTMLFormElement;
          }
        } else if ((targetOrEvent as HTMLElement).tagName?.toUpperCase() === 'FORM') {
          formEl = targetOrEvent as HTMLFormElement;
        }
      }

      if (formEl) {
        const extracted = formDataToValues<TValues>(new FormData(formEl), {
          emptyStringToUndefined,
        });
        const deepMergePlain = (
          baseObj: Record<string, unknown>,
          patchObj: Record<string, unknown>
        ): Record<string, unknown> => {
          const out = cloneDeep(baseObj);
          for (const [k, v] of Object.entries(patchObj)) {
            if (
              v !== null &&
              typeof v === 'object' &&
              !Array.isArray(v) &&
              !(typeof File !== 'undefined' && v instanceof File) &&
              !(typeof Blob !== 'undefined' && v instanceof Blob) &&
              out[k] !== null &&
              typeof out[k] === 'object' &&
              !Array.isArray(out[k])
            ) {
              out[k] = deepMergePlain(out[k] as Record<string, unknown>, v as Record<string, unknown>);
            } else {
              out[k] = v;
            }
          }
          return out;
        };
        let merged = deepMergePlain(valuesSig.peek(), extracted) as TValues;
        for (const ctrl of collectNamedControls(formEl)) {
          const name = ctrl.getAttribute('name');
          if (!name) continue;
          const segments = parsePathSegments(name);
          if (segments.length === 0) continue;
          const domVal = readDomControlValue(formEl, ctrl);
          if (ctrl.tagName.toUpperCase() === 'INPUT' && (ctrl as HTMLInputElement).type === 'checkbox') {
            merged = setByPath(merged, name, domVal);
          }
        }
        valuesSig.set(merged);
      }

      submitCountSig.set(submitCountSig.peek() + 1);
      const outcome = await runValidateAll();

      if (!outcome.valid) {
        markFieldsTouchedOnSubmit(Object.keys(outcome.errors));
        focusFirstInvalidControl(outcome.errors);
        const failRes: FormSubmitResult<unknown, TValues> = {
          ok: false,
          values: outcome.values,
          errors: outcome.errors,
          fieldErrors: outcome.fieldErrors,
          formError: outcome.formError,
        };
        await options.onError?.(failRes, formHandle);
        return failRes;
      }

      const formData = formEl ? new FormData(formEl) : valuesToFormData(valuesSig.peek());
      const controller = new AbortController();
      submittingSig.set(true);

      try {
        let rawResponse: unknown;

        if (options.onSubmit) {
          rawResponse = await options.onSubmit(
            outcome.data as TSchema extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<TSchema> : TValues,
            {
              values: outcome.values,
              formData,
              formElement: formEl,
              event: submitEvent,
              signal: controller.signal,
            }
          );
        } else {
          const actionAttr =
            boundActionOptions?.action ??
            options.action ??
            formEl?.getAttribute('action') ??
            '';
          const methodAttr = (
            boundActionOptions?.method ??
            options.method ??
            formEl?.getAttribute('method') ??
            'POST'
          ).toUpperCase();

          const activeRouter = getOptionalActiveRouter();
          if (activeRouter && typeof activeRouter.submit === 'function') {
            rawResponse = await activeRouter.submit(formData, {
              action: actionAttr || undefined,
              method: methodAttr,
              signal: controller.signal,
              onAction: options.onAction,
              revalidate: boundActionOptions?.revalidate,
              resetOnSuccess: false,
            });
          } else if (options.onAction) {
            const origin =
              typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
                ? window.location.origin
                : 'http://localhost';
            const url = new URL(
              actionAttr || (typeof window !== 'undefined' ? window.location.href : 'http://localhost'),
              origin
            );
            rawResponse = await options.onAction({
              formData,
              url,
              signal: controller.signal,
            });
          } else if (typeof fetch === 'function') {
            const origin =
              typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
                ? window.location.origin
                : 'http://localhost';
            const url = new URL(
              actionAttr || (typeof window !== 'undefined' ? window.location.href : 'http://localhost'),
              origin
            );
            const resp = await fetch(url.href, {
              method: methodAttr,
              headers: {
                Accept: 'application/json',
                'x-sea-action': '1',
              },
              body: formData,
              signal: controller.signal,
            });
            const ct = resp.headers.get('content-type') ?? '';
            const parsedBody = ct.includes('application/json') ? await resp.json() : await resp.text();

            if (parsedBody && typeof parsedBody === 'object' && (parsedBody as { __seaAction?: boolean }).__seaAction) {
              rawResponse = parsedBody;
            } else if (!resp.ok) {
              rawResponse = {
                __seaAction: true,
                type: 'failure',
                status: resp.status,
                data: typeof parsedBody === 'object' && parsedBody !== null ? parsedBody : { message: String(parsedBody) },
              };
            } else {
              rawResponse = parsedBody;
            }
          }
        }

        const mapped = applyServerResult(rawResponse);

        if (!mapped.ok) {
          focusFirstInvalidControl(mapped.errors);
          await options.onError?.(mapped, formHandle);
          return mapped;
        }

        submittedSig.set(true);
        const shouldReset = boundActionOptions?.resetOnSuccess ?? resetOnSuccessDefault;
        if (shouldReset) {
          reset(undefined, { keepSubmitted: true });
        }

        if (mapped.redirected) {
          const activeRouter = getOptionalActiveRouter();
          if (activeRouter && typeof activeRouter.navigate === 'function') {
            await activeRouter.navigate(mapped.redirected, { replace: true });
          } else if (typeof window !== 'undefined') {
            window.location.assign(mapped.redirected);
          }
        }

        await options.onSuccess?.(mapped.data, formHandle);
        return mapped;
      } catch (err) {
        const extracted = extractValidationPayload(err);
        if (extracted.kind === 'failure') {
          const mapped = applyServerResult(err);
          focusFirstInvalidControl(mapped.errors);
          await options.onError?.(mapped, formHandle);
          return mapped;
        }

        const msg = err instanceof Error ? err.message : String(err);
        formErrorSig.set(msg);
        flushSync();
        await options.onError?.(err, formHandle);
        return {
          ok: false,
          values: valuesSig.peek(),
          errors: errorsSig.peek(),
          fieldErrors: fieldErrorsSig.peek(),
          formError: msg,
        };
      } finally {
        submittingSig.set(false);
        flushSync();
      }
    },

    enhance(formNode: HTMLFormElement, actionOpts?: EnhanceFormActionOptions): ActionReturn<EnhanceFormActionOptions | undefined> {
      boundFormElement = formNode;
      boundActionOptions = actionOpts;

      // Sync initialValues into DOM controls and capture any SSR-rendered default DOM values
      let initialSnapshot = cloneDeep(valuesSig.peek());
      for (const ctrl of collectNamedControls(formNode)) {
        const name = ctrl.getAttribute('name');
        if (!name) continue;
        const existing = getByPath(initialSnapshot, name);
        const domVal = readDomControlValue(formNode, ctrl);
        const hasNonEmptyDomVal =
          domVal !== '' && domVal !== false && !(Array.isArray(domVal) && domVal.length === 0);

        if (existing !== undefined && !(existing === '' && hasNonEmptyDomVal)) {
          writeDomControlValue(formNode, ctrl, existing);
        } else if (hasNonEmptyDomVal) {
          initialSnapshot = setByPath(initialSnapshot, name, domVal);
        }
      }
      valuesSig.set(initialSnapshot);

      let disposeEffects: (() => void) | null = null;
      createRoot((dispose) => {
        disposeEffects = dispose;

        // Reflect field errors onto ARIA attributes cleanly
        effect(() => {
          const errs = errorsSig.get();
          for (const ctrl of collectNamedControls(formNode)) {
            const name = ctrl.getAttribute('name');
            if (!name) continue;
            const aliases = getPathAliases(name);
            const hasErr = aliases.some((a) => Boolean(errs[a]));
            if (hasErr) {
              ctrl.setAttribute('aria-invalid', 'true');
            } else {
              ctrl.removeAttribute('aria-invalid');
            }
          }
        });

        // Sync router.actionData() updates automatically when inside an active Sea router
        if (syncRouterAction) {
          effect(() => {
            const activeRouter = getOptionalActiveRouter();
            if (!activeRouter || typeof activeRouter.actionData !== 'function') return;
            const latest = activeRouter.actionData();
            if (latest !== undefined && latest !== lastSyncedRouterPayload) {
              lastSyncedRouterPayload = latest;
              const extracted = extractValidationPayload(latest);
              if (extracted.kind === 'failure') {
                applyServerResult(latest);
              }
            }
          });
        }
      });

      const handleInput = (ev: Event): void => {
        const target = ev.target as HTMLElement | null;
        if (!target) return;
        const name = target.getAttribute?.('name');
        if (!name) return;
        const val = readDomControlValue(formNode, target);
        formHandle.setValue(name, val);
      };

      const handleBlur = (ev: Event): void => {
        const target = ev.target as HTMLElement | null;
        if (!target) return;
        const name = target.getAttribute?.('name');
        if (!name) return;
        const val = readDomControlValue(formNode, target);
        const nextValues = setByPath(valuesSig.peek(), name, val);
        const nextTouched = { ...touchedSig.peek() };
        for (const alias of getPathAliases(name)) nextTouched[alias] = true;
        batch(() => {
          valuesSig.set(nextValues);
          updateDirtyForPath(name, nextValues);
          touchedSig.set(nextTouched);
        });
        flushSync();

        if (validateOn === 'blur' || validateOn === 'change') {
          void runValidateField(name);
        }
      };

      const handleSubmit = (ev: Event): void => {
        void formHandle.submit(ev);
      };

      formNode.addEventListener('input', handleInput);
      formNode.addEventListener('change', handleInput);
      formNode.addEventListener('blur', handleBlur, true);
      formNode.addEventListener('submit', handleSubmit);

      return {
        update(nextOpts?: EnhanceFormActionOptions) {
          boundActionOptions = nextOpts;
        },
        destroy() {
          formNode.removeEventListener('input', handleInput);
          formNode.removeEventListener('change', handleInput);
          formNode.removeEventListener('blur', handleBlur, true);
          formNode.removeEventListener('submit', handleSubmit);
          disposeEffects?.();
          if (boundFormElement === formNode) {
            boundFormElement = null;
            boundActionOptions = undefined;
          }
        },
      };
    },

    get action() {
      return formHandle.enhance;
    },
  };

  // Optional initial actionData sync if created synchronously inside an active owner/router
  if (syncRouterAction) {
    const activeRouter = getOptionalActiveRouter();
    if (activeRouter && typeof activeRouter.actionData === 'function') {
      const initialActionPayload = activeRouter.actionData();
      if (initialActionPayload !== undefined) {
        const extracted = extractValidationPayload(initialActionPayload);
        if (extracted.kind === 'failure') {
          lastSyncedRouterPayload = initialActionPayload;
          applyServerResult(initialActionPayload);
        }
      }
      if (getOwner()) {
        onCleanup(() => {
          boundFormElement = null;
        });
      }
    }
  }

  return formHandle;
}
