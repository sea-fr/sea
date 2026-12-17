# @sea/forms

Reactive form state management and Zod / Standard Schema v1 validation integrated directly with `@sea/kit` server actions.

## Features

- Fine-grained `@sea/reactivity` signals for `values`, `errors`, `fieldErrors`, `touched`, `dirty`, and `isSubmitting`.
- Client-side validation triggered on `blur` and `submit` (with automatic revalidation on input change for errored fields).
- Zero-config integration with `@sea/kit` `action(schema, handler)` validation failures, mapping `errors`, `fieldErrors`, and nested issue paths back to form fields automatically.
- Progressive enhancement DOM action (`use:form.enhance`) with ARIA attributes (`aria-invalid`, `aria-describedby`).
