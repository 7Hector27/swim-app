export interface FormValues {
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  isDefault: boolean;
}

export const EMPTY_FORM: FormValues = {
  name: "",
  address: "",
  city: "",
  state: "CA",
  zip: "",
  isDefault: false,
};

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

export function validateForm(form: FormValues): string | null {
  if (
    form.name.length === 0 ||
    form.address.length === 0 ||
    form.city.length === 0 ||
    form.state.length === 0 ||
    form.zip.length === 0
  ) {
    return "Fill in every field, please.";
  }
  return null;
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
