import {
  fail,
  isActionFailure,
  ActionFailure,
  type RequestEvent,
} from './kit';

/**
 * Standard Schema v1 specification.
 * Supported by Zod 3.24+, Valibot 1.0+, ArkType 2.0+, TypeBox, and other modern TypeScript validation libraries.
 */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': StandardSchemaV1.Props<Input, Output>;
}

export namespace StandardSchemaV1 {
  export interface Props<Input = unknown, Output = Input> {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown
    ) => Result<Output> | Promise<Result<Output>>;
    readonly types?: Types<Input, Output> | undefined;
  }

  export type Result<Output> = SuccessResult<Output> | FailureResult;

  export interface SuccessResult<Output> {
    readonly value: Output;
    readonly issues?: undefined;
  }

  export interface FailureResult {
    readonly issues: ReadonlyArray<Issue>;
  }

  export interface Issue {
    readonly message: string;
    readonly path?: ReadonlyArray<PropertyKey | PathSegment> | undefined;
  }

  export interface PathSegment {
    readonly key: PropertyKey;
  }

  export interface Types<Input = unknown, Output = Input> {
    readonly input: Input;
    readonly output: Output;
  }

  export type InferInput<TSchema extends StandardSchemaV1> =
    TSchema extends StandardSchemaV1<infer Input, unknown> ? Input : never;

  export type InferOutput<TSchema extends StandardSchemaV1> =
    TSchema extends StandardSchemaV1<unknown, infer Output> ? Output : never;
}

export type InferSchemaInput<TSchema extends StandardSchemaV1> =
  StandardSchemaV1.InferInput<TSchema>;

export type InferSchemaOutput<TSchema extends StandardSchemaV1> =
  StandardSchemaV1.InferOutput<TSchema>;

/**
 * Type guard to check if an object implements the official Standard Schema v1 specification.
 */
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

function extractSegmentKey(seg: PropertyKey | StandardSchemaV1.PathSegment): PropertyKey {
  if (typeof seg === 'object' && seg !== null && 'key' in seg) {
    return (seg as StandardSchemaV1.PathSegment).key;
  }
  return seg;
}

/**
 * Formats a Standard Schema issue path into a string path (e.g. "user.profile.name" or "items[0].title").
 */
export function formatIssuePath(
  path?: ReadonlyArray<PropertyKey | StandardSchemaV1.PathSegment>
): string {
  if (!path || path.length === 0) return '';
  let result = '';
  for (let i = 0; i < path.length; i++) {
    const rawSeg = path[i];
    if (rawSeg === undefined) continue;
    const key = extractSegmentKey(rawSeg);
    const keyStr = String(key);
    const isNum = /^[0-9]+$/.test(keyStr);
    if (i === 0) {
      result = isNum ? `[${keyStr}]` : keyStr;
    } else if (isNum) {
      result += `[${keyStr}]`;
    } else {
      result += `.${keyStr}`;
    }
  }
  return result;
}

/**
 * Formats a Standard Schema issue path using plain dot notation (e.g. "items.0.title").
 */
export function formatIssueDotPath(
  path?: ReadonlyArray<PropertyKey | StandardSchemaV1.PathSegment>
): string {
  if (!path || path.length === 0) return '';
  return path.map((p) => String(extractSegmentKey(p))).join('.');
}

export interface ActionValidationOptions {
  /**
   * If true, converts empty string ("") form inputs into undefined.
   * Useful when optional schema fields shouldn't fail on empty form fields.
   * Default is false.
   */
  readonly emptyStringToUndefined?: boolean;

  /**
   * HTTP status code to return when validation fails.
   * Default is 400.
   */
  readonly failureStatus?: number;

  /**
   * Custom top-level error message summary.
   */
  readonly errorMessage?: string;
}

export interface ActionValidationErrorData<TValues = Record<string, unknown>> {
  readonly message: string;
  readonly errors: Record<string, string>;
  readonly fieldErrors: Record<string, string[]>;
  readonly issues: ReadonlyArray<StandardSchemaV1.Issue>;
  readonly values: TValues;
}

export type ActionValidationResult<TOutput, TValues = Record<string, unknown>> =
  | {
      readonly success: true;
      readonly data: TOutput;
      readonly values: TValues;
      readonly failure?: undefined;
      readonly errors?: undefined;
      readonly fieldErrors?: undefined;
      readonly issues?: undefined;
      readonly message?: undefined;
    }
  | {
      readonly success: false;
      readonly data?: undefined;
      readonly values: TValues;
      readonly failure: ActionFailure<ActionValidationErrorData<TValues>>;
      readonly errors: Record<string, string>;
      readonly fieldErrors: Record<string, string[]>;
      readonly issues: ReadonlyArray<StandardSchemaV1.Issue>;
      readonly message: string;
    };

export type ActionConfig<TSchema extends StandardSchemaV1> = ActionValidationOptions & {
  readonly schema: TSchema;
};

/**
 * Parses FormData into a deeply nested object, supporting dot notation ("user.name"),
 * bracket notation ("user[address][city]"), array indices ("items[0].title"),
 * explicit array suffixes ("tags[]"), and multiple values per key.
 *
 * Fully protected against prototype pollution attacks (__proto__, constructor, prototype).
 */
export function formDataToObject<T = Record<string, unknown>>(
  formData: FormData,
  options: ActionValidationOptions = {}
): T {
  const result: Record<string, unknown> = Object.create(null);
  const emptyStringToUndefined = options.emptyStringToUndefined ?? false;

  const sanitizeVal = (val: unknown): unknown => {
    if (typeof val === 'string' && emptyStringToUndefined && val === '') {
      return undefined;
    }
    return val;
  };

  const keys = Array.from(new Set(Array.from(formData.keys())));

  for (const rawKey of keys) {
    const values = formData.getAll(rawKey);
    const isExplicitArray = rawKey.endsWith('[]');
    const cleanKey = isExplicitArray ? rawKey.slice(0, -2) : rawKey;
    const segments = cleanKey
      .replace(/\[([^\]]*)\]/g, '.$1')
      .split('.')
      .filter((s) => s.length > 0);

    const finalValue =
      isExplicitArray || values.length > 1
        ? values.map(sanitizeVal)
        : sanitizeVal(values[0]);

    if (segments.length === 0) continue;

    let curr: any = result;
    let skip = false;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg === undefined) continue;
      if (seg === '__proto__' || seg === 'constructor' || seg === 'prototype') {
        skip = true;
        break;
      }

      const isLast = i === segments.length - 1;
      if (isLast) {
        if (/^[0-9]+$/.test(seg) && Array.isArray(curr)) {
          curr[Number(seg)] = finalValue;
        } else {
          curr[seg] = finalValue;
        }
      } else {
        const nextSeg = segments[i + 1];
        const isNextIndex = nextSeg !== undefined && /^[0-9]+$/.test(nextSeg);

        if (curr[seg] === undefined || curr[seg] === null) {
          curr[seg] = isNextIndex ? [] : Object.create(null);
        }
        curr = curr[seg];
      }
    }

    if (skip) continue;
  }

  function toPlain(obj: any): any {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(toPlain);
    const plain: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      plain[k] = toPlain(v);
    }
    return plain;
  }

  return toPlain(result) as T;
}

function sanitizeEmptyStringsDeep(val: unknown): unknown {
  if (typeof val === 'string' && val === '') return undefined;
  if (Array.isArray(val)) return val.map(sanitizeEmptyStringsDeep);
  if (val !== null && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = sanitizeEmptyStringsDeep(v);
    }
    return out;
  }
  return val;
}

/**
 * Validates any values against a Standard Schema v1 compliant schema.
 */
export async function validateSchema<TSchema extends StandardSchemaV1>(
  values: unknown,
  schema: TSchema,
  options: ActionValidationOptions = {}
): Promise<ActionValidationResult<StandardSchemaV1.InferOutput<TSchema>>> {
  if (!isStandardSchema(schema)) {
    throw new TypeError(
      'Invalid schema passed to validateSchema(): must be a Standard Schema v1 compliant schema.'
    );
  }

  const rawValues =
    typeof FormData !== 'undefined' && values instanceof FormData
      ? formDataToObject(values, options)
      : options.emptyStringToUndefined
        ? sanitizeEmptyStringsDeep(values)
        : values;

  const result = await schema['~standard'].validate(rawValues);

  if (!result.issues || result.issues.length === 0) {
    return {
      success: true,
      data: (result as StandardSchemaV1.SuccessResult<StandardSchemaV1.InferOutput<TSchema>>).value,
      values: (rawValues ?? {}) as Record<string, unknown>,
    };
  }

  const issues = result.issues;
  const errors: Record<string, string> = {};
  const fieldErrors: Record<string, string[]> = {};

  for (const issue of issues) {
    const formatted = formatIssuePath(issue.path);
    const key = formatted.length > 0 ? formatted : '_root';

    if (!errors[key]) {
      errors[key] = issue.message;
    }

    if (!fieldErrors[key]) {
      fieldErrors[key] = [];
    }
    fieldErrors[key].push(issue.message);

    // Also populate dot-path alias if it differs (e.g. items[0].title vs items.0.title)
    const dotFormatted = formatIssueDotPath(issue.path);
    if (dotFormatted.length > 0 && dotFormatted !== key) {
      if (!errors[dotFormatted]) {
        errors[dotFormatted] = issue.message;
      }
      if (!fieldErrors[dotFormatted]) {
        fieldErrors[dotFormatted] = [];
      }
      fieldErrors[dotFormatted].push(issue.message);
    }
  }

  const message =
    options.errorMessage ??
    issues[0]?.message ??
    'Validation failed';

  const status = options.failureStatus ?? 400;

  const failureData: ActionValidationErrorData = {
    message,
    errors,
    fieldErrors,
    issues,
    values: (rawValues ?? {}) as Record<string, unknown>,
  };

  return {
    success: false,
    values: failureData.values,
    failure: fail(status, failureData),
    errors,
    fieldErrors,
    issues,
    message,
  };
}

/**
 * Validates incoming Server Action data from a RequestEvent or Request against a Standard Schema v1 schema.
 * Supports multipart/form-data, application/x-www-form-urlencoded, and application/json bodies.
 */
export async function validateAction<TSchema extends StandardSchemaV1>(
  eventOrRequest: RequestEvent | Request,
  schema: TSchema,
  options: ActionValidationOptions = {}
): Promise<ActionValidationResult<StandardSchemaV1.InferOutput<TSchema>>> {
  const req: Request =
    'request' in eventOrRequest && eventOrRequest.request instanceof Request
      ? eventOrRequest.request
      : (eventOrRequest as Request);

  let values: unknown = {};
  const contentType = req.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    try {
      values = await req.clone().json();
    } catch {
      try {
        values = await req.json();
      } catch {
        values = {};
      }
    }
  } else if (
    contentType.includes('multipart/form-data') ||
    contentType.includes('application/x-www-form-urlencoded')
  ) {
    let fd: FormData;
    try {
      fd = await req.clone().formData();
    } catch {
      try {
        fd = await req.formData();
      } catch {
        fd = new FormData();
      }
    }
    values = formDataToObject(fd, options);
  } else {
    try {
      const fd = await req.clone().formData();
      values = formDataToObject(fd, options);
    } catch {
      try {
        values = await req.clone().json();
      } catch {
        values = {};
      }
    }
  }

  return validateSchema(values, schema, options);
}

export type Action<T = unknown> = (
  event: RequestEvent
) => T | ActionFailure<unknown> | Promise<T | ActionFailure<unknown>>;

export type Actions = Record<string, Action>;

/**
 * Creates a type-safe Server Action handler guarded by a Standard Schema v1 schema.
 *
 * If incoming data fails schema validation, it automatically halts execution and returns
 * fail(400, { message, errors, fieldErrors, issues, values }) without calling the handler.
 * If validation succeeds, it calls handler(data, event) with strongly-typed output data.
 */
export function action<
  TSchema extends StandardSchemaV1,
  TResult = unknown
>(
  schemaOrConfig: TSchema | ActionConfig<TSchema>,
  handler: (
    data: StandardSchemaV1.InferOutput<TSchema>,
    event: RequestEvent
  ) => TResult | Promise<TResult>
): Action {
  const schema = isStandardSchema(schemaOrConfig)
    ? schemaOrConfig
    : (schemaOrConfig as ActionConfig<TSchema>).schema;

  if (!isStandardSchema(schema)) {
    throw new TypeError(
      'Invalid schema passed to action(): must be a Standard Schema v1 compliant schema.'
    );
  }

  const options: ActionValidationOptions = isStandardSchema(schemaOrConfig)
    ? {}
    : schemaOrConfig;

  return async (event: RequestEvent) => {
    const result = await validateAction(event, schema, options);
    if (!result.success) {
      return result.failure;
    }
    return handler(result.data, event);
  };
}
