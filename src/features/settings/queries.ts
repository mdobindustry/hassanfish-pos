import "server-only";
import { cache } from "react";
import { db } from "@/lib/db/client";
import { defaultSettings, settingsSchema, type Settings } from "./schema";

export const getSettings = cache(async (): Promise<Settings> => {
  const row = await db.setting.findUnique({ where: { key: "pos" } });
  if (!row) return defaultSettings();
  const parsed = settingsSchema.safeParse(row.value);
  return parsed.success ? parsed.data : defaultSettings();
});
