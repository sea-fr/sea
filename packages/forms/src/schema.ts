import {
  formatBracketPath,
  formatDotPath,
  formDataToValues,
  getPathAliases,
  sanitizeEmptyStringsDeep,
} from './path.js';
import type {
  ActionResultLike,
  ActionValidationErrorData,
  FieldErrorsMap,
  FormErrors,
  SchemaValidationOutcome,
  StandardSchemaV1,
} from './types.js';

export function isStandardSchema(val: unknown): val is StandardSchemaV1 {
  return (
    typeof val === 'object' &&
    val !== null &&
    '~standard' in val &&
    typeof (val as Record<string, unknown>)['~standard'] === 'object' &&
    (val as Record<string, unknown>)['~standard'] !== null &&
    (val as { '~standard': { version?: unknown; validate?: unknown } })['~standard'].version === 1 &&
    typeof (val as { '~standard': { validate?: unknown } })['~standard'].validate === 'function'
  );
}

export function issuesToErrorMaps(issues: ReadonlyArray<StandardSchemaV1.Issue>): {
  readonly errors: FormErrors;
  readonly fieldErrors: FieldErrorsMap;
  readonly formError?: string;
} {
  const errors: FormErrors = {};
  const fieldErrors: FieldErrorsMap = {};
  let formError: string | undefined;

  for (const issue of issues) {
    const bracketKey = issue.path ? formatBracketPath(issue.path) : '';
    const dotKey = issue.path ? formatDotPath(issue.path) : '';
    const primaryKey = bracketKey || '_root';

    if (primaryKey === '_root') {
      if (!formError) formError = issue.message;
    }

    if (!errors[primaryKey]) {
      errors[primaryKey] = issue.message;
    }
    if (!fieldErrors[primaryKey]) {
      fieldErrors[primaryKey] = [];
    }
    fieldErrors[primaryKey]!.push(issue.message);

    if (dotKey && dotKey !== primaryKey) {
      if (!errors[dotKey]) {
        errors[dotKey] = issue.message;
      }
      if (!fieldErrors[dotKey]) {
        fieldErrors[dotKey] = [];
      }
      fieldErrors[dotKey]!.push(issue.message);
    }
  }

  return { errors, fieldErrors, formError };
}

export async function validateSchema<
  TSchema extends StandardSchemaV1,
  TValues extends Record<string, unknown> = Record<string, unknown>
>(
  values: unknown,
  schema: TSchema,
  options: { readonly emptyStringToUndefined?: boolean } = {}
): Promise<SchemaValidationOutcome<StandardSchemaV1.InferOutput<TSchema>, TValues>> {
  if (!isStandardSchema(schema)) {
    throw new TypeError(
      'Invalid schema passed to validateSchema(): must implement Standard Schema v1 (~standard).'
    );
  }

  const rawValues =
    typeof FormData !== 'undefined' && values instanceof FormData
      ? formDataToValues(values, options)
      : options.emptyStringToUndefined
        ? sanitizeEmptyStringsDeep(values)
        : values;

  const result = await schema['~standard'].validate(rawValues);
  const safeValues = ((rawValues && typeof rawValues === 'object' ? rawValues : {}) as TValues);

  if (!result.issues || result.issues.length === 0) {
    return {
      valid: true,
      data: (result as StandardSchemaV1.SuccessResult<StandardSchemaV1.InferOutput<TSchema>>).value,
      values: safeValues,
      errors: {},
      fieldErrors: {},
      issues: [],
    };
  }

  const mapped = issuesToErrorMaps(result.issues);
  return {
    valid: false,
    values: safeValues,
    errors: mapped.errors,
    fieldErrors: mapped.fieldErrors,
    issues: result.issues,
    formError: mapped.formError ?? (Object.keys(mapped.errors).length === 0 ? result.issues[0]?.message : undefined),
  };
}

function addErrorForAllAliases(
  errors: FormErrors,
  fieldErrors: FieldErrorsMap,
  rawKey: string,
  messages: ReadonlyArray<string>
): void {
  if (messages.length === 0) return;
  const aliases = rawKey === '_root' ? ['_root'] : getPathAliases(rawKey);
  for (const key of aliases) {
    if (!errors[key]) {
      errors[key] = messages[0]!;
    }
    if (!fieldErrors[key]) {
      fieldErrors[key] = [];
    }
    for (const msg of messages) {
      if (!fieldErrors[key]!.includes(msg)) {
        fieldErrors[key]!.push(msg);
      }
    }
  }
}

export interface ExtractedServerResult {
  readonly kind: 'success' | 'failure' | 'redirect' | 'error' | 'unknown';
  readonly data?: unknown;
  readonly errors: FormErrors;
  readonly fieldErrors: FieldErrorsMap;
  readonly formError?: string;
  readonly values?: Record<string, unknown>;
  readonly location?: string;
  readonly status?: number;
}

/**
 * Extracts and normalizes validation errors returned from @sea/kit `action()` / `fail()`,
 * `@sea/router` ActionResultEnvelope, or plain `{ errors, fieldErrors, issues }` objects.
 */
export function extractValidationPayload(input: unknown): ExtractedServerResult {
  if (!input || typeof input !== 'object') {
    return { kind: 'unknown', errors: {}, fieldErrors: {} };
  }

  const obj = input as Record<string, unknown> & ActionResultLike<unknown>;

  if (obj.__seaAction === true) {
    if (obj.type === 'redirect') {
      return {
        kind: 'redirect',
        location: typeof obj.location === 'string' ? obj.location : undefined,
        status: typeof obj.status === 'number' ? obj.status : 303,
        errors: {},
        fieldErrors: {},
      };
    }
    if (obj.type === 'error') {
      return {
        kind: 'error',
        status: typeof obj.status === 'number' ? obj.status : 500,
        formError: obj.error?.message ?? 'Submission failed',
        errors: {},
        fieldErrors: {},
      };
    }
    if (obj.type === 'success') {
      return {
        kind: 'success',
        data: obj.data,
        status: typeof obj.status === 'number' ? obj.status : 200,
        errors: {},
        fieldErrors: {},
      };
    }
    if (obj.type === 'failure') {
      const inner = extractValidationPayload(obj.data);
      return {
        kind: 'failure',
        data: obj.data,
        status: typeof obj.status === 'number' ? obj.status : inner.status ?? 400,
        errors: inner.errors,
        fieldErrors: inner.fieldErrors,
        formError: inner.formError,
        values: inner.values,
      };
    }
  }

  // Handle ActionFailure class instance or __seaActionFailure marker
  if (
    obj.__seaActionFailure === true ||
    ('status' in obj && 'data' in obj && typeof obj.data === 'object' && obj.data !== null)
  ) {
    const inner = extractValidationPayload(obj.data);
    if (
      inner.kind === 'failure' ||
      Object.keys(inner.errors).length > 0 ||
      inner.formError !== undefined
    ) {
      return {
        kind: 'failure',
        data: obj.data,
        status: typeof obj.status === 'number' ? obj.status : 400,
        errors: inner.errors,
        fieldErrors: inner.fieldErrors,
        formError: inner.formError,
        values: inner.values,
      };
    }
    // Check if flat failure shape (router.submit spreads env.data + __seaActionFailure + status)
    if (!obj.__seaActionFailure) {
      return {
        kind: 'success',
        data: obj.data,
        status: typeof obj.status === 'number' ? obj.status : 200,
        errors: {},
        fieldErrors: {},
      };
    }
  }

  const errData = obj as ActionValidationErrorData<Record<string, unknown>>;
  const hasValidationShape =
    (errData.errors !== undefined && typeof errData.errors === 'object') ||
    (errData.fieldErrors !== undefined && typeof errData.fieldErrors === 'object') ||
    Array.isArray(errData.issues) ||
    obj.__seaActionFailure === true;

  if (!hasValidationShape) {
    return {
      kind: 'unknown',
      data: input,
      errors: {},
      fieldErrors: {},
    };
  }

  const errors: FormErrors = {};
  const fieldErrors: FieldErrorsMap = {};
  let formError: string | undefined;

  if (Array.isArray(errData.issues)) {
    const fromIssues = issuesToErrorMaps(errData.issues);
    Object.assign(errors, fromIssues.errors);
    for (const [k, list] of Object.entries(fromIssues.fieldErrors)) {
      fieldErrors[k] = [...list];
    }
    if (fromIssues.formError) {
      formError = fromIssues.formError;
    }
  }

  if (errData.fieldErrors && typeof errData.fieldErrors === 'object') {
    for (const [k, rawMsgs] of Object.entries(errData.fieldErrors)) {
      if (Array.isArray(rawMsgs)) {
        const msgs = rawMsgs.filter((m): m is string => typeof m === 'string' && m.length > 0);
        addErrorForAllAliases(errors, fieldErrors, k, msgs);
        if (k === '_root' && !formError && msgs[0]) {
          formError = msgs[0];
        }
      }
    }
  }

  if (errData.errors && typeof errData.errors === 'object') {
    for (const [k, rawMsg] of Object.entries(errData.errors)) {
      if (typeof rawMsg === 'string' && rawMsg.length > 0) {
        addErrorForAllAliases(errors, fieldErrors, k, [rawMsg]);
        if (k === '_root' && !formError) {
          formError = rawMsg;
        }
      }
    }
  }

  if (!formError && typeof errData.message === 'string' && errData.message.length > 0) {
    // Only expose top-level message as formError if explicitly provided without field errors,
    // or if _root is present; still preserve message when there are no field errors.
    if (Object.keys(errors).length === 0 || errors._root) {
      formError = errors._root ?? errData.message;
    }
  }

  return {
    kind: 'failure',
    data: input,
    status: typeof obj.status === 'number' ? obj.status : 400,
    errors,
    fieldErrors,
    formError,
    values: errData.values && typeof errData.values === 'object' ? errData.values : undefined,
  };
}
