import { pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./common";
import { user } from "./auth";

export const userPreferences = pgTable("user_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  displayLanguage: text("display_language", { enum: ["en", "fr"] })
    .notNull()
    .default("en"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
