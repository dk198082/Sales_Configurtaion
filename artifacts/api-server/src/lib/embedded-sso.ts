import { createHmac, timingSafeEqual } from "node:crypto";
import { pool } from "@workspace/db";

export type EmbeddedSsoPayload = {
  iss: string;
  aud: string;
  sub: string;
  email: string;
  name: string;
  iat: number;
  exp: number;
  nonce: string;
};

export async function verifyAndConsumeEmbeddedToken(
  token: unknown,
): Promise<EmbeddedSsoPayload> {
  const secret = process.env.EMBEDDED_SSO_SECRET?.trim();

  if (!secret) {
    throw new Error("Embedded SSO secret is not configured");
  }

  if (typeof token !== "string" || token.length > 8192) {
    throw new Error("Invalid embedded SSO token");
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    throw new Error("Invalid embedded SSO token format");
  }

  const [encodedPayload, suppliedSignature] = parts;

  const expectedSignature = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest();

  let actualSignature: Buffer;

  try {
    actualSignature = Buffer.from(suppliedSignature, "base64url");
  } catch {
    throw new Error("Invalid embedded SSO signature");
  }

  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new Error("Invalid embedded SSO signature");
  }

  let payload: EmbeddedSsoPayload;

  try {
    payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    );
  } catch {
    throw new Error("Invalid embedded SSO payload");
  }

  const now = Math.floor(Date.now() / 1000);

  if (
    payload.iss !== "workspace" ||
    payload.aud !== "standalone-management" ||
    typeof payload.sub !== "string" ||
    !payload.sub.trim() ||
    typeof payload.email !== "string" ||
    !payload.email.trim() ||
    typeof payload.name !== "string" ||
    !payload.name.trim() ||
    !Number.isInteger(payload.iat) ||
    !Number.isInteger(payload.exp) ||
    payload.iat > now ||
    payload.exp <= now ||
    payload.exp <= payload.iat ||
    payload.exp - payload.iat > 60 ||
    typeof payload.nonce !== "string" ||
    !/^[a-f0-9]{32}$/i.test(payload.nonce)
  ) {
    throw new Error("Embedded SSO token validation failed");
  }

  await pool.query(`
    create table if not exists app.embedded_sso_nonces (
      nonce varchar(64) primary key,
      expires_at bigint not null
    )
  `);

  await pool.query(
    `delete from app.embedded_sso_nonces where expires_at < $1`,
    [now],
  );

  const consumed = await pool.query(
    `insert into app.embedded_sso_nonces (nonce, expires_at)
     values ($1, $2)
     on conflict (nonce) do nothing
     returning nonce`,
    [payload.nonce, payload.exp],
  );

  if (consumed.rowCount !== 1) {
    throw new Error("Embedded SSO token has already been used");
  }

  return payload;
}