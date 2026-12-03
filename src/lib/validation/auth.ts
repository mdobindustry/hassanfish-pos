import { z } from "zod";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password";

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "At least 3 characters")
  .max(32)
  .regex(/^[a-z0-9._-]+$/, "Use letters, numbers, dot, dash or underscore only");

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `At least ${PASSWORD_MIN_LENGTH} characters`)
  .max(200)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Use letters and at least one number");

export const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, "Enter your username").max(32),
  password: z.string().min(1, "Enter your password").max(200),
});
