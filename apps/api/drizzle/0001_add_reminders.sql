CREATE TABLE "reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"check_id" uuid NOT NULL,
	"offset_minutes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminders_check_id_offset_minutes_unique" UNIQUE("check_id","offset_minutes"),
	CONSTRAINT "reminders_offset_minutes_range" CHECK ("reminders"."offset_minutes" BETWEEN -1440 AND 1440)
);
--> statement-breakpoint
ALTER TABLE "reminders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_location_organization_fk" FOREIGN KEY ("location_id","organization_id") REFERENCES "public"."locations"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_check_location_fk" FOREIGN KEY ("check_id","location_id") REFERENCES "public"."checks"("id","location_id") ON DELETE cascade ON UPDATE no action;