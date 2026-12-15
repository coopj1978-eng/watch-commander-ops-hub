import { api, APIError } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { Resend } from "resend";
import crypto from "crypto";
import db from "../db";
import { rateLimit, getRequestIp, FORGOT_PASSWORD_LIMIT } from "./rate_limit";
import { looksLikeEmail, nearestEmail, normaliseEmail } from "../lib/emailCheck";
import { askForReset } from "../lib/resetRequests";

const resendApiKeyRef = secret("ResendApiKey");
const frontendUrlRef = secret("FrontendUrl");

interface ForgotPasswordRequest {
  email: string;
}

interface ForgotPasswordResponse {
  success: boolean;
  email_sent: boolean;
  // Always returns success even if email not found — prevents email enumeration
  /** Always true: the page says their Watch Commander's been asked (whether or not the email's on the hub). */
  asked_manager: boolean;
}

export const forgotPassword = api<ForgotPasswordRequest, ForgotPasswordResponse>(
  { expose: true, method: "POST", path: "/auth/forgot-password" },
  async (req) => {
    const email = normaliseEmail(req.email);

    // Rate limit by email AND IP — stops both targeted harassment of one user
    // and mass-enumeration from a single attacker.
    rateLimit(`forgot:email:${email}`, FORGOT_PASSWORD_LIMIT);
    rateLimit(`forgot:ip:${getRequestIp()}`, FORGOT_PASSWORD_LIMIT);

    // Always the same answer — don't reveal whether the email's on the hub.
    const nothing = { success: true, email_sent: false, asked_manager: true };
    if (!looksLikeEmail(email)) return nothing;

    const user = await db.queryRow<{ id: string; name: string; email: string }>`
      SELECT id, name, email FROM users WHERE LOWER(email) = ${email} AND left_at IS NULL
    `;

    if (!user) {
      // A slip either side — theirs, or a typo in the hub's copy (Mark
      // Thompson's was "…gov.yk", Dec 2026). The managers get the request with
      // both addresses to check; no email goes to an address they didn't type.
      const everyone = await db.queryAll<{ id: string; email: string }>`
        SELECT id, email FROM users WHERE left_at IS NULL
      `;
      const near = nearestEmail(email, everyone.map((u) => u.email));
      const match = near ? everyone.find((u) => u.email === near) : null;
      if (match) await askForReset(match.id, email);
      return nothing;
    }

    // Their Watch Commander (and the admin) in the bell — the email below
    // can't reach most crew, so this is how the link gets to them.
    await askForReset(user.id, null);

    // Generate a secure random token (32 bytes = 64 hex chars)
    const token = crypto.randomBytes(32).toString("hex");
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now

    // A link their manager has already sent them stays good if this email
    // can't go (put back below), so asking twice doesn't spoil it.
    const earlier = await db.queryRow<{ token: string | null; expires: Date | null }>`
      SELECT password_reset_token AS token, password_reset_expires AS expires FROM users WHERE id = ${user.id}
    `;
    const putBack = async () => {
      await db.exec`
        UPDATE users SET password_reset_token = ${earlier?.token ?? null}, password_reset_expires = ${earlier?.expires ?? null}
        WHERE id = ${user.id} AND password_reset_token = ${token}
      `;
    };

    await db.exec`
      UPDATE users
      SET password_reset_token = ${token},
          password_reset_expires = ${expires},
          updated_at = NOW()
      WHERE id = ${user.id}
    `;

    // Build reset link
    let frontendUrl = "http://localhost:5173";
    try {
      const val = frontendUrlRef();
      // Tolerate a pasted trailing "." or "/" — either breaks the link.
      if (val) frontendUrl = val.trim().replace(/[./]+$/, "");
    } catch {
      // Not configured — use local dev default
    }
    const resetLink = `${frontendUrl}/reset-password?token=${token}`;

    // Send email via Resend
    let resendKey = "";
    try {
      resendKey = resendApiKeyRef();
    } catch {
      // Not configured
    }

    if (!resendKey || resendKey === "re_placeholder") {
      // Dev mode / not configured: log the link instead of sending email
      console.log(`\n[DEV] Password reset link for ${user.email}:\n${resetLink}\n`);
      return nothing;
    }

    const resend = new Resend(resendKey);
    const { data, error } = await resend.emails.send({
      from: "The Station Hub <onboarding@resend.dev>",
      to: [user.email],
      subject: "Reset your password — The Station Hub",
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
          <div style="background: linear-gradient(135deg, #4f46e5, #7c3aed); border-radius: 12px; padding: 24px; text-align: center; margin-bottom: 24px;">
            <h1 style="color: white; margin: 0; font-size: 20px;">The Station Hub</h1>
          </div>
          <p style="font-size: 16px; color: #111;">Hi ${user.name},</p>
          <p style="color: #444;">We received a request to reset your password. Click the button below to set a new one. This link expires in <strong>1 hour</strong>.</p>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${resetLink}"
               style="background: #4f46e5; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 15px; display: inline-block;">
              Reset my password
            </a>
          </div>
          <p style="color: #888; font-size: 13px;">If you didn't request this, you can safely ignore this email — your password won't change.</p>
          <p style="color: #bbb; font-size: 12px; border-top: 1px solid #eee; padding-top: 16px; margin-top: 24px;">
            The Station Hub · Sent to ${user.email}
          </p>
        </div>
      `,
    });

    if (error) {
      console.error("[Resend] Failed to send password reset email:", error);
      await putBack();
    } else {
      console.log("[Resend] Password reset email sent, id:", data?.id);
    }

    return { success: true, email_sent: !error, asked_manager: true };
  }
);
