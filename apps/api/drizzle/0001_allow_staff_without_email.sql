ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD COLUMN "position" text;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_position_length" CHECK ("organization_memberships"."position" IS NULL OR char_length("organization_memberships"."position") BETWEEN 1 AND 100);