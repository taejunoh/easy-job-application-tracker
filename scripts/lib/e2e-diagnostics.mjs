// Never include arbitrary environment values or user-defined error names.
export function failureMetadata(attempt, error) {
  let runAttempt = "unknown";
  if (attempt === "1") runAttempt = "initial";
  else if (typeof attempt === "string" && /^[1-9]\d*$/u.test(attempt)) {
    runAttempt = "rerun";
  }

  let failureType = "UnknownError";
  if (error instanceof Error) {
    const name = error.name;
    failureType = ["TimeoutError", "TypeError", "SyntaxError"].includes(name)
      ? name
      : "Error";
  }
  return { runAttempt, failureType };
}
