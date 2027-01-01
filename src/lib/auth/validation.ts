import { z } from "zod";
import {
  BUSINESS_TYPE_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  MERCHANT_NAME_MAX_LENGTH,
  MERCHANT_NAME_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PROFILE_NAME_MAX_LENGTH,
} from "./constants";

export const emailSchema = z
  .string({ error: "Enter your email address." })
  .trim()
  .toLowerCase()
  .min(1, "Enter your email address.")
  .max(EMAIL_MAX_LENGTH, "Email address is too long.")
  .email("Enter a valid email address.");

export const passwordSchema = z
  .string({ error: "Enter a password." })
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`);

export const signUpSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string({ error: "Confirm your password." }),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.password !== value.confirmPassword) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }
  });

export const signInSchema = z
  .object({
    email: emailSchema,
    password: z
      .string({ error: "Enter your password." })
      .min(1, "Enter your password.")
      .max(PASSWORD_MAX_LENGTH, "Password is too long."),
  })
  .strict();

export const resendConfirmationSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const otpTokenSchema = z
  .string({ error: "Enter the 6-digit confirmation code." })
  .trim()
  .regex(/^\d{6}$/, "Enter the 6-digit confirmation code.");

export const otpTypeSchema = z.enum(["signup", "email"]);

export const verifyEmailOtpSchema = z
  .object({
    email: emailSchema,
    token: otpTokenSchema,
    type: otpTypeSchema.default("signup"),
  })
  .strict();

export const profileInputSchema = z
  .object({
    displayName: z
      .string({ error: "Enter a display name." })
      .trim()
      .min(1, "Enter a display name.")
      .max(
        PROFILE_NAME_MAX_LENGTH,
        `Display name must be ${PROFILE_NAME_MAX_LENGTH} characters or fewer.`,
      ),
  })
  .strict();

function optionalBusinessType(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export const merchantInputSchema = z
  .object({
    displayName: z
      .string({ error: "Enter a workspace name." })
      .trim()
      .min(
        MERCHANT_NAME_MIN_LENGTH,
        `Workspace name must be at least ${MERCHANT_NAME_MIN_LENGTH} characters.`,
      )
      .max(
        MERCHANT_NAME_MAX_LENGTH,
        `Workspace name must be ${MERCHANT_NAME_MAX_LENGTH} characters or fewer.`,
      ),
    businessType: z.preprocess(
      optionalBusinessType,
      z
        .string()
        .max(
          BUSINESS_TYPE_MAX_LENGTH,
          `Business type must be ${BUSINESS_TYPE_MAX_LENGTH} characters or fewer.`,
        )
        .nullable(),
    ),
  })
  .strict();

export function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the form and try again.";
}
