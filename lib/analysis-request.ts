export function getOptionalTextFields(form: FormData, names: readonly string[]) {
  const values = names.map(name => form.get(name));
  if (values.some(value => value !== null && typeof value !== "string")) return null;
  return values.map(value => typeof value === "string" ? value.trim() : "");
}
