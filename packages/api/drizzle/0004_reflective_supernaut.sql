DROP INDEX "projects_user_name_unique_idx";--> statement-breakpoint
DROP INDEX "projects_user_slug_unique_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "projects_user_name_unique_idx" ON "projects" USING btree ("user_id",LOWER("name")) WHERE "projects"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "projects_user_slug_unique_idx" ON "projects" USING btree ("user_id",LOWER("slug")) WHERE "projects"."deleted_at" IS NULL;