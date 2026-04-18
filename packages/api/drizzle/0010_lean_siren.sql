CREATE TYPE "public"."extension_auth_session_status" AS ENUM('pending', 'approved', 'cancelled');--> statement-breakpoint
CREATE TABLE "extension_auth_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" varchar(64) NOT NULL,
	"source" varchar(50) NOT NULL,
	"verification_code" varchar(32) NOT NULL,
	"status" "extension_auth_session_status" DEFAULT 'pending' NOT NULL,
	"approved_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"refresh_token_expires_at" timestamp with time zone,
	"token_version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "extension_auth_sessions" ADD CONSTRAINT "extension_auth_sessions_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "extension_auth_sessions_session_id_unique_idx" ON "extension_auth_sessions" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "extension_auth_sessions_status_idx" ON "extension_auth_sessions" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "extension_auth_sessions_approved_by_idx" ON "extension_auth_sessions" USING btree ("approved_by_user_id");--> statement-breakpoint
CREATE INDEX "extension_auth_sessions_refresh_active_idx" ON "extension_auth_sessions" USING btree ("refresh_token_expires_at") WHERE "extension_auth_sessions"."revoked_at" IS NULL AND "extension_auth_sessions"."status" = 'approved';