export function isNotFoundError(error) {
  if (!error) return false;
  if (Number(error.status) === 404) return true;
  const code = String(error.details?.code || error.code || "").toUpperCase();
  return code === "NOT_FOUND" || code.endsWith("_NOT_FOUND");
}
