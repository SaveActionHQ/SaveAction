DROP INDEX "webhooks_user_id_idx";--> statement-breakpoint
DROP INDEX "webhooks_user_url_idx";--> statement-breakpoint
ALTER TABLE "webhooks" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "webhooks" ADD CONSTRAINT "webhooks_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "webhooks_org_id_idx" ON "webhooks" USING btree ("org_id") WHERE "webhooks"."org_id" IS NOT NULL AND "webhooks"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "webhooks_org_url_idx" ON "webhooks" USING btree ("org_id","url") WHERE "webhooks"."org_id" IS NOT NULL AND "webhooks"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "webhooks_user_id_idx" ON "webhooks" USING btree ("user_id") WHERE "webhooks"."org_id" IS NULL AND "webhooks"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "webhooks_user_url_idx" ON "webhooks" USING btree ("user_id","url") WHERE "webhooks"."org_id" IS NULL AND "webhooks"."deleted_at" IS NULL;