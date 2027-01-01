import {
  CreateParentHomePoolBodySchema,
  PatchParentHomePoolBodySchema,
  type CreateParentHomePoolBody,
  type LessonLocation,
  type PatchParentHomePoolBody,
} from "@swim-app/shared";

export interface FormValues {
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  isDefault: boolean;
}

export type PoolField = "name" | "address" | "city" | "state" | "zip";
export type FieldErrors = Partial<Record<PoolField, string>>;

interface SchemaIssue {
  path: PropertyKey[];
  message: string;
}

const ADDRESS_FIELDS = ["address", "city", "state", "zip"] as const;

export const EMPTY_FORM: FormValues = {
  name: "",
  address: "",
  city: "",
  state: "CA",
  zip: "",
  isDefault: false,
};

export const NOT_ROUTABLE_MESSAGE =
  "Google couldn't find a driving route to that address. Check the street, city, state, and zip.";

export function formOf(pool: LessonLocation): FormValues {
  return {
    name: pool.name,
    address: pool.address,
    city: pool.city,
    state: pool.state,
    zip: pool.zip,
    isDefault: pool.isDefaultHomePool,
  };
}

export function trimForm(form: FormValues): FormValues {
  return {
    name: form.name.trim(),
    address: form.address.trim(),
    city: form.city.trim(),
    state: form.state.trim().toUpperCase(),
    zip: form.zip.trim(),
    isDefault: form.isDefault,
  };
}

// The first problem for each field.
function fieldErrorsOf(issues: SchemaIssue[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of issues) {
    const field = issue.path[0] as PoolField;
    errors[field] ??= issue.message;
  }
  return errors;
}

export function validateNewPool(form: FormValues): {
  body: CreateParentHomePoolBody | null;
  errors: FieldErrors;
} {
  const parsed = CreateParentHomePoolBodySchema.safeParse(trimForm(form));
  return parsed.success
    ? { body: parsed.data, errors: {} }
    : { body: null, errors: fieldErrorsOf(parsed.error.issues) };
}

// Sends only what changed, so renaming a pool never counts as moving it.
export function validatePoolEdit(
  form: FormValues,
  pool: LessonLocation,
): { body: PatchParentHomePoolBody | null; errors: FieldErrors; isAddressChange: boolean } {
  const next = trimForm(form);
  const current = trimForm(formOf(pool));
  const isAddressChange = ADDRESS_FIELDS.some((field) => next[field] !== current[field]);
  const parsed = PatchParentHomePoolBodySchema.safeParse({
    ...(next.name !== current.name && { name: next.name }),
    ...(isAddressChange && {
      address: next.address,
      city: next.city,
      state: next.state,
      zip: next.zip,
    }),
    ...(next.isDefault !== current.isDefault && { isDefault: next.isDefault }),
  });
  return parsed.success
    ? { body: parsed.data, errors: {}, isAddressChange }
    : { body: null, errors: fieldErrorsOf(parsed.error.issues), isAddressChange };
}

export function addedMessage(pool: LessonLocation, driveMinutes: number | null): string {
  const distance =
    driveMinutes === null ? "" : ` It's about ${driveMinutes} min from Coach Jason's closest pool.`;
  return `${pool.name} is waiting for Coach Jason's approval.${distance} You'll get an email when he decides.`;
}

export function editedMessage(pool: LessonLocation, isAddressChange: boolean): string {
  return isAddressChange
    ? `${pool.name} has a new address, so it's waiting for Coach Jason's approval. You'll get an email when he decides.`
    : `Your changes to ${pool.name} are saved.`;
}

export function keptDefaultMessage(defaultName: string | undefined): string | null {
  if (defaultName === undefined) return null;
  return `${defaultName} stays your default for now. You can switch once Coach Jason approves this pool.`;
}

export function formatLessonStart(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}
