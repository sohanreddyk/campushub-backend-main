import { createHmac } from "node:crypto";

import { TEST_JWT_SECRET } from "../../test/auth.js";
import { signToken, verifyToken } from "../auth.service.js";
import { UnauthorizedError } from "../errors.js";

const USER_ID = "student-001";
const ISSUED_AT = 1_700_000_000;
const TTL_SECONDS = 60;

function base64Url(value: object): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

/** Build a token with arbitrary header/claims, signed with the test secret. */
function forge(
  header: object,
  claims: object,
  secret: string = TEST_JWT_SECRET,
): string {
  const signingInput = `${base64Url(header)}.${base64Url(claims)}`;
  const signature = createHmac("sha256", secret)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${signature}`;
}

const HS256_HEADER = { alg: "HS256", typ: "JWT" };

describe("auth token service", (): void => {
  it("round-trips: the verified subject is the user the token was issued to", (): void => {
    const token = signToken(USER_ID, TEST_JWT_SECRET, TTL_SECONDS, ISSUED_AT);

    expect(verifyToken(token, TEST_JWT_SECRET, ISSUED_AT + 1)).toBe(USER_ID);
  });

  it("accepts a token until the second it expires", (): void => {
    const token = signToken(USER_ID, TEST_JWT_SECRET, TTL_SECONDS, ISSUED_AT);

    expect(
      verifyToken(token, TEST_JWT_SECRET, ISSUED_AT + TTL_SECONDS - 1),
    ).toBe(USER_ID);
    expect((): string =>
      verifyToken(token, TEST_JWT_SECRET, ISSUED_AT + TTL_SECONDS),
    ).toThrow(UnauthorizedError);
  });

  it("rejects a token signed with a different secret", (): void => {
    const token = signToken(
      USER_ID,
      "another-secret-another-secret-0123456789",
      TTL_SECONDS,
      ISSUED_AT,
    );

    expect((): string =>
      verifyToken(token, TEST_JWT_SECRET, ISSUED_AT + 1),
    ).toThrow(UnauthorizedError);
  });

  it("rejects a token whose payload was swapped to another user", (): void => {
    const [header, , signature] = signToken(
      USER_ID,
      TEST_JWT_SECRET,
      TTL_SECONDS,
      ISSUED_AT,
    ).split(".");
    const swapped = base64Url({
      sub: "student-002",
      iat: ISSUED_AT,
      exp: ISSUED_AT + TTL_SECONDS,
    });

    expect((): string =>
      verifyToken(`${header}.${swapped}.${signature}`, TEST_JWT_SECRET, ISSUED_AT),
    ).toThrow(UnauthorizedError);
  });

  it("rejects an unsigned (alg none) token", (): void => {
    const unsigned = `${base64Url({ alg: "none", typ: "JWT" })}.${base64Url({
      sub: USER_ID,
      exp: ISSUED_AT + TTL_SECONDS,
    })}.`;

    expect((): string =>
      verifyToken(unsigned, TEST_JWT_SECRET, ISSUED_AT),
    ).toThrow(UnauthorizedError);
  });

  it("rejects a correctly signed token that claims another algorithm", (): void => {
    const token = forge(
      { alg: "HS512", typ: "JWT" },
      { sub: USER_ID, exp: ISSUED_AT + TTL_SECONDS },
    );

    expect((): string =>
      verifyToken(token, TEST_JWT_SECRET, ISSUED_AT),
    ).toThrow(UnauthorizedError);
  });

  it.each<[string, object]>([
    ["no sub", { exp: ISSUED_AT + TTL_SECONDS }],
    ["a blank sub", { sub: " ", exp: ISSUED_AT + TTL_SECONDS }],
    ["a non-string sub", { sub: { $ne: "" }, exp: ISSUED_AT + TTL_SECONDS }],
    ["no exp", { sub: USER_ID }],
    ["a non-numeric exp", { sub: USER_ID, exp: "9999999999" }],
  ])(
    "rejects a signed token with %s",
    (_label: string, claims: object): void => {
      const token = forge(HS256_HEADER, claims);

      expect((): string =>
        verifyToken(token, TEST_JWT_SECRET, ISSUED_AT),
      ).toThrow(UnauthorizedError);
    },
  );

  it.each<[string, string]>([
    ["an empty string", ""],
    ["no dots", "abc"],
    ["two segments", "abc.def"],
    ["four segments", "a.b.c.d"],
    ["non-JSON segments", "abc.def.ghi"],
  ])("rejects a malformed token: %s", (_label: string, token: string): void => {
    expect((): string =>
      verifyToken(token, TEST_JWT_SECRET, ISSUED_AT),
    ).toThrow(UnauthorizedError);
  });
});
