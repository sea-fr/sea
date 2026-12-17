import type { ActionReturn } from '@sea/dom';

/**
 * Standard Schema v1 specification (compatible with Zod 3.24+, Zod 4, Valibot, ArkType).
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

export type ValidateTrigger = 'blur' | 'submit' | 'change';

export type FormErrors = Record<string, string>;
export type FieldErrorsMap = Record<string, string[]>;
export type TouchedMap = Record<string, boolean>;
export type DirtyMap = Record<string, boolean>;

export interface ActionValidationErrorData<TValues = Record<string, unknown>> {
  readonly message?: string;
  readonly errors?: Record<string, string>;
  readonly fieldErrors?: Record<string, string[]>;
  readonly issues?: ReadonlyArray<StandardSchemaV1.Issue>;
  readonly values?: TValues;
}

export interface ActionResultLike<TData = unknown> {
  readonly __seaAction?: boolean;
  readonly __seaActionFailure?: boolean;
  readonly type?: 'success' | 'failure' | 'redirect' | 'error';
  readonly status?: number;
  readonly location?: string;
  readonly data?: TData;
  readonly error?: { readonly message?: string; readonly status?: number };
}

export interface SchemaValidationOutcome<TOutput = Record<string, unknown>, TValues = Record<string, unknown>> {
  readonly valid: boolean;
  readonly data?: TOutput;
  readonly values: TValues;
  readonly errors: FormErrors;
  readonly fieldErrors: FieldErrorsMap;
  readonly issues: ReadonlyArray<StandardSchemaV1.Issue>;
  readonly formError?: string;
}

export interface FormSubmitContext<TValues extends Record<string, unknown> = Record<string, unknown>> {
  readonly values: TValues;
  readonly formData: FormData;
  readonly formElement?: HTMLFormElement;
  readonly event?: Event;
  readonly signal: AbortSignal;
}

export interface FormActionHandlerArgs {
  readonly formData: FormData;
  readonly url: URL;
  readonly signal: AbortSignal;
}

export interface EnhanceFormActionOptions {
  readonly action?: string;
  readonly method?: string;
  readonly resetOnSuccess?: boolean;
  readonly revalidate?: boolean;
}

export interface FormOptions<
  TValues extends Record<string, unknown> = Record<string, unknown>,
  TSchema extends StandardSchemaV1 | undefined = StandardSchemaV1<TValues, unknown> | undefined
> {
  readonly schema?: TSchema;
  readonly initialValues?: Partial<TValues>;
  readonly validateOn?: ValidateTrigger;
  readonly revalidateOn?: ValidateTrigger;
  readonly emptyStringToUndefined?: boolean;
  readonly resetOnSuccess?: boolean;
  readonly focusFirstError?: boolean;
  readonly action?: string;
  readonly method?: string;
  readonly syncRouterAction?: boolean;
  readonly onAction?: (args: FormActionHandlerArgs) => unknown | Promise<unknown>;
  readonly onSubmit?: (
    data: TSchema extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<TSchema> : TValues,
    context: FormSubmitContext<TValues>
  ) => unknown | Promise<unknown>;
  readonly onSuccess?: (result: unknown, form: FormHandle<TValues, TSchema>) => void | Promise<void>;
  readonly onError?: (error: unknown, form: FormHandle<TValues, TSchema>) => void | Promise<void>;
}

export interface FieldAttrs {
  readonly name: string;
  readonly 'aria-invalid': 'true' | undefined;
  readonly 'aria-describedby': string | undefined;
}

export interface FieldHandle<TValue = unknown> {
  readonly name: string;
  readonly value: () => TValue;
  readonly error: () => string | undefined;
  readonly errors: () => readonly string[];
  readonly touched: () => boolean;
  readonly dirty: () => boolean;
  readonly valid: () => boolean;
  readonly invalid: () => boolean;
  readonly attrs: () => FieldAttrs;
  setValue(value: TValue, options?: { validate?: boolean; touch?: boolean }): void;
  setError(message: string | readonly string[] | undefined): void;
  clearError(): void;
  blur(): Promise<boolean>;
  validate(): Promise<boolean>;
  reset(): void;
  input(
    node: HTMLElement,
    options?: { errorId?: string }
  ): ActionReturn<{ errorId?: string } | undefined>;
}

export interface FormSubmitResult<
  TData = unknown,
  TValues extends Record<string, unknown> = Record<string, unknown>
> {
  readonly ok: boolean;
  readonly data?: TData;
  readonly values: TValues;
  readonly errors: FormErrors;
  readonly fieldErrors: FieldErrorsMap;
  readonly formError?: string;
  readonly redirected?: string;
  readonly serverStatus?: number;
}

export interface FormHandle<
  TValues extends Record<string, unknown> = Record<string, unknown>,
  TSchema extends StandardSchemaV1 | undefined = StandardSchemaV1<TValues, unknown> | undefined
> {
  readonly values: () => TValues;
  readonly errors: () => FormErrors;
  readonly fieldErrors: () => FieldErrorsMap;
  readonly formError: () => string | undefined;
  readonly touched: () => TouchedMap;
  readonly dirty: () => DirtyMap;
  readonly isDirty: () => boolean;
  readonly isValid: () => boolean;
  readonly isValidating: () => boolean;
  readonly isSubmitting: () => boolean;
  readonly submitCount: () => number;
  readonly isSubmitted: () => boolean;
  readonly data: () => unknown;

  getValue<K extends keyof TValues>(path: K): TValues[K];
  getValue<T = unknown>(path: string): T;
  setValue(path: string, value: unknown, options?: { validate?: boolean; touch?: boolean }): void;
  setValues(next: Partial<TValues>, options?: { replace?: boolean; validate?: boolean }): void;

  getError(path: string): string | undefined;
  getFieldErrors(path: string): readonly string[];
  setError(path: string, message: string | readonly string[] | undefined): void;
  setErrors(errors: Record<string, string | readonly string[] | undefined>, formError?: string): void;
  clearErrors(path?: string): void;

  isTouched(path: string): boolean;
  setTouched(path: string, touched?: boolean, options?: { validate?: boolean }): void;
  isFieldDirty(path: string): boolean;

  field<TValue = unknown>(path: string): FieldHandle<TValue>;
  validateField(path: string): Promise<boolean>;
  validate(): Promise<SchemaValidationOutcome<
    TSchema extends StandardSchemaV1 ? StandardSchemaV1.InferOutput<TSchema> : TValues,
    TValues
  >>;
  applyServerResult(result: unknown): FormSubmitResult<unknown, TValues>;
  submit(targetOrEvent?: HTMLFormElement | Event): Promise<FormSubmitResult<unknown, TValues>>;
  reset(nextValues?: Partial<TValues>): void;

  /** DOM action to attach onto `<form use:form.enhance>` or `<form use:form.action>`. */
  enhance(
    formNode: HTMLFormElement,
    options?: EnhanceFormActionOptions
  ): ActionReturn<EnhanceFormActionOptions | undefined>;
  readonly action: (
    formNode: HTMLFormElement,
    options?: EnhanceFormActionOptions
  ) => ActionReturn<EnhanceFormActionOptions | undefined>;
}
