/**
 * Environment configuration.
 *
 * Reads required settings from environment variables. There are no hardcoded
 * fallbacks for connection strings: a missing value fails fast at startup.
 */

/** Error thrown when a required environment variable is absent or empty. */
export class MissingEnvError extends Error {
  public constructor(name: string) {
    super(
      `Missing required environment variable ${name}. ` +
        `Set it before starting the server (e.g. ${name}=mongodb://localhost:27017/campushub).`,
    );
    this.name = "MissingEnvError";
  }
}

/** Return the value of a required environment variable, or throw. */
function requireEnv(name: string): string {
  // `name` is a literal chosen by this module's own callers (getMongoUri,
  // getJwtSecret), never request data, so this is not an injection sink.
  // eslint-disable-next-line security/detect-object-injection
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new MissingEnvError(name);
  }
  return value;
}

/** MongoDB connection URI, from MONGODB_URI. */
export function getMongoUri(): string {
  return requireEnv("MONGODB_URI");
}

/** Shortest JWT signing secret accepted (HS256 wants at least 256 bits). */
const MIN_JWT_SECRET_LENGTH = 32;

/**
 * HS256 signing secret for bearer tokens, from JWT_SECRET. There is no
 * fallback: a missing or short secret fails fast instead of silently running
 * with a guessable one.
 */
export function getJwtSecret(): string {
  const secret = requireEnv("JWT_SECRET");
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long.`,
    );
  }
  return secret;
}
