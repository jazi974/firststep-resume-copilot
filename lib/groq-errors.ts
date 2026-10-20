export function mapGroqProviderError(status: number, code: string, type: string, message: string) {
  const details = `${code} ${type} ${message}`.toLowerCase();

  if (status === 401) {
    return { status: 401, message: "Groq could not authenticate the API key. Check GROQ_API_KEY in the server environment and restart the app." };
  }
  if (status === 403) {
    return { status: 403, message: "This Groq API key does not have permission to use the requested service or model. Check the key and model access in your Groq account." };
  }
  if ((status === 402 || status === 429) && /quota|billing|insufficient[_ -]?quota|credit|usage.?limit|daily.?limit|tokens?.?per.?day|requests?.?per.?day|\btpd\b|\brpd\b|hard.?limit/.test(details)) {
    return { status: 429, message: "The Groq API quota or usage limit has been reached. Check your Groq console limits and billing settings." };
  }
  if (status === 429) {
    return { status: 429, message: "Groq is rate limiting requests. Please wait a moment and try again." };
  }
  if ((status === 400 || status === 404) && /model|unknown model|does not exist/.test(details)) {
    return { status: 400, message: "The configured Groq model is unavailable. Set GROQ_MODEL to an active model supported by your account and restart the app." };
  }
  return { status: 502, message: "We could not complete the analysis right now. Please try again in a moment." };
}
