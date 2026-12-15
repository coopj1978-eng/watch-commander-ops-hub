import { api, APIError, Cookie } from "encore.dev/api";
import { secret } from "encore.dev/config";
import * as bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import db from "../db";
import type { User } from "../user/types";
import { logSignIn } from "../auth/login_logger";
import { looksLikeEmail, normaliseEmail } from "../lib/emailCheck";
import {
  rateLimit,
  resetRateLimit,
  getRequestIp,
  SIGNIN_LIMIT,
  SIGNUP_LIMIT,
} from "./rate_limit";

const jwtSecretRef = secret("JWTSecret");

export function getJwtSecret(): string {
  try {
    const val = jwtSecretRef();
    if (val) return val;
  } catch {
    // Secret not configured
  }
  throw new Error("JWTSecret is not configured. Run: encore secret set --type local JWTSecret");
}

interface SignUpRequest {
  email: string;
  password: string;
  name: string;
}

interface SignInRequest {
  email: string;
  password: string;
}

interface AuthResponse {
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
  };
  token: string;
}

export const signUp = api<SignUpRequest, AuthResponse>(
  { expose: true, method: "POST", path: "/auth/signup" },
  async (req) => {
    // Rate limit by IP — prevents scripted mass-signup.
    rateLimit(`signup:ip:${getRequestIp()}`, SIGNUP_LIMIT);
    const email = normaliseEmail(req.email);
    if (!looksLikeEmail(email)) throw APIError.invalidArgument("That doesn't look like an email address.");

    try {
      const existingUser = await db.queryRow<User>`
        SELECT * FROM users WHERE LOWER(email) = LOWER(${email})
      `;

      // ── Account a WC already set up ───────────────────────────────────────
      // The person is on the watch (counted, crewed, sickness recorded) before
      // they ever sign in. They claim it through the invite link or a
      // "Forgot password" email — both prove they own the email address.
      // Knowing the email alone isn't enough, or anyone could take it over.
      if (existingUser && !existingUser.password_hash) {
        throw APIError.failedPrecondition(
          "Your Watch Commander has already set up your account. Use the invite link they sent you, or choose 'Forgot password' on the sign-in page to get a set-up link by email."
        );
      }

      // ── Already fully registered ───────────────────────────────────────────
      if (existingUser) {
        throw APIError.alreadyExists("An account with this email already exists. Please sign in instead.");
      }

      // ── Brand new self-registration ────────────────────────────────────────
      const passwordHash = await bcrypt.hash(req.password, 10);
      const userId = `user_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

      // Check if any WC exists — first-ever user becomes WC + active.
      const existingWC = await db.queryRow<{ id: string }>`
        SELECT id FROM users WHERE role = 'WC' AND is_active = true LIMIT 1
      `;
      const isFirstUser = !existingWC;

      const newUser = await db.queryRow<User>`
        INSERT INTO users (id, email, name, password_hash, role, is_active)
        VALUES (
          ${userId},
          ${email},
          ${req.name},
          ${passwordHash},
          ${isFirstUser ? 'WC' : 'FF'},
          ${isFirstUser}
        )
        RETURNING *
      `;

      if (!newUser) throw APIError.internal("Failed to create user");

      try {
        await db.exec`
          INSERT INTO firefighter_profiles (
            user_id, rolling_sick_episodes, rolling_sick_days,
            trigger_stage, driver_lgv, driver_erd
          )
          VALUES (${userId}, 0, 0, 'None', false, false)
        `;
      } catch (profileErr) {
        console.error("Failed to create firefighter profile (non-fatal):", profileErr);
      }

      const token = jwt.sign(
        { userId: newUser.id, email: newUser.email, role: newUser.role },
        getJwtSecret(),
        { expiresIn: "7d" }
      );

      // Signing up puts an active account (the first-ever user) straight into
      // the app, so that counts as a sign-in. Anyone else waits to be made
      // active and has not signed in yet.
      if (newUser.is_active) await logSignIn(newUser);

      return {
        user: { id: newUser.id, email: newUser.email, name: newUser.name, role: newUser.role },
        token,
      };
    } catch (err) {
      if (err instanceof APIError) throw err;
      console.error("SignUp unexpected error:", err);
      throw APIError.internal(`Sign up failed: ${err instanceof Error ? err.message : "unknown error"}`);
    }
  }
);

export const signIn = api<SignInRequest, AuthResponse>(
  { expose: true, method: "POST", path: "/auth/signin" },
  async (req) => {
    // Rate limit by email AND by IP — either lock trips a block.
    // Email scope stops brute-force against one account from anywhere.
    // IP scope stops password-spraying across many accounts from one attacker.
    const emailKey = `signin:email:${req.email.trim().toLowerCase()}`;
    const ipKey = `signin:ip:${getRequestIp()}`;
    rateLimit(emailKey, SIGNIN_LIMIT);
    rateLimit(ipKey, SIGNIN_LIMIT);

    try {
      // Email comparison is case-insensitive — the local-part of an email
      // technically allows case sensitivity per RFC 5321 but in practice
      // every mail provider folds case, and users absolutely don't track
      // whether they typed "Kenny@test.com" vs "kenny@test.com" when they
      // created the account. Storing as-typed and matching exactly is a
      // recipe for "Invalid email or password" support tickets.
      const user = await db.queryRow<User>`
        SELECT * FROM users WHERE LOWER(email) = LOWER(${req.email})
      `;

      if (!user || !user.password_hash) {
        throw APIError.unauthenticated("Invalid email or password");
      }

      if (!user.is_active) {
        throw APIError.permissionDenied("Account is inactive. Please contact your administrator.");
      }

      const isValidPassword = await bcrypt.compare(req.password, user.password_hash);

      if (!isValidPassword) {
        throw APIError.unauthenticated("Invalid email or password");
      }

      // Successful login — clear rate-limit counters so a returning user isn't
      // penalised for typos earlier in the session.
      resetRateLimit(emailKey);
      resetRateLimit(ipKey);

      const token = jwt.sign(
        {
          userId: user.id,
          email: user.email,
          role: user.role
        },
        getJwtSecret(),
        { expiresIn: "7d" }
      );

      // The one place a sign-in is logged (activity log + "Last login").
      await logSignIn(user);

      return {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        },
        token,
      };
    } catch (err) {
      if (err instanceof APIError) throw err;
      console.error("SignIn unexpected error:", err);
      throw APIError.internal(`Sign in failed: ${err instanceof Error ? err.message : "unknown error"}`);
    }
  }
);

export const signOut = api<void, { success: boolean }>(
  { expose: true, method: "POST", path: "/auth/signout" },
  async () => {
    return { success: true };
  }
);
