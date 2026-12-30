CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_org_id" text NOT NULL,
	"name" text NOT NULL,
	"timezone" text DEFAULT 'Europe/Sofia' NOT NULL,
	"locale" text DEFAULT 'bg' NOT NULL,
	"multiple_locations_enabled" boolean DEFAULT false NOT NULL,
	"image_url" text DEFAULT '' NOT NULL,
	"has_image" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"email" text,
	"image_url" text DEFAULT '' NOT NULL,
	"has_image" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organization_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"status" text NOT NULL,
	"position" text,
	"clerk_invitation_id" text,
	"invited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_memberships_id_organization_id_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "organization_memberships_role_valid" CHECK ("organization_memberships"."role" IN ('org:admin', 'org:employee')),
	CONSTRAINT "organization_memberships_status_valid" CHECK ("organization_memberships"."status" IN ('draft', 'invited', 'active')),
	CONSTRAINT "organization_memberships_position_length" CHECK ("organization_memberships"."position" IS NULL OR char_length("organization_memberships"."position") BETWEEN 1 AND 100)
);
--> statement-breakpoint
ALTER TABLE "organization_memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organization_member_locations" (
	"membership_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_member_locations_membership_id_location_id_pk" PRIMARY KEY("membership_id","location_id")
);
--> statement-breakpoint
ALTER TABLE "organization_member_locations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locations_id_organization_id_unique" UNIQUE("id","organization_id")
);
--> statement-breakpoint
ALTER TABLE "locations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"parent_id" uuid,
	"parent_kind" text GENERATED ALWAYS AS (CASE WHEN "parent_id" IS NOT NULL THEN 'area' END) STORED,
	"limits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "targets_id_location_id_unique" UNIQUE("id","location_id"),
	CONSTRAINT "targets_id_location_id_kind_unique" UNIQUE("id","location_id","kind"),
	CONSTRAINT "targets_name_length" CHECK (char_length("targets"."name") BETWEEN 1 AND 100),
	CONSTRAINT "targets_kind_valid" CHECK ("targets"."kind" IN ('equipment', 'area', 'component')),
	CONSTRAINT "targets_component_has_parent" CHECK ("targets"."kind" <> 'component' OR "targets"."parent_id" IS NOT NULL),
	CONSTRAINT "targets_component_no_limits" CHECK ("targets"."kind" <> 'component' OR "targets"."limits" = '{}'::jsonb),
	CONSTRAINT "targets_parent_not_self" CHECK ("targets"."parent_id" IS NULL OR "targets"."parent_id" <> "targets"."id")
);
--> statement-breakpoint
ALTER TABLE "targets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"applies_to" text NOT NULL,
	"on_demand" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checks_id_location_id_unique" UNIQUE("id","location_id"),
	CONSTRAINT "checks_name_length" CHECK (char_length("checks"."name") BETWEEN 1 AND 100),
	CONSTRAINT "checks_applies_to_valid" CHECK ("checks"."applies_to" IN ('per_item', 'location'))
);
--> statement-breakpoint
ALTER TABLE "checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "check_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"check_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"definition" jsonb NOT NULL,
	"has_measurement" boolean GENERATED ALWAYS AS (jsonb_path_exists("definition", '$.fields[*] ? (@.type == "measurement")')) STORED NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "check_versions_id_location_id_unique" UNIQUE("id","location_id"),
	CONSTRAINT "check_versions_check_id_version_unique" UNIQUE("check_id","version"),
	CONSTRAINT "check_versions_version_positive" CHECK ("check_versions"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "check_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "check_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"check_id" uuid NOT NULL,
	"weekdays" text[] NOT NULL,
	"scheduled_times" text[] NOT NULL,
	"completion_opens_before_minutes" integer DEFAULT 1440 NOT NULL,
	"completion_due_after_minutes" integer DEFAULT 0,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "check_schedules_id_location_id_unique" UNIQUE("id","location_id"),
	CONSTRAINT "check_schedules_weekdays_valid" CHECK (cardinality("check_schedules"."weekdays") > 0 AND "check_schedules"."weekdays" <@ ARRAY['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']::text[]),
	CONSTRAINT "check_schedules_scheduled_times_valid" CHECK (array_to_string("check_schedules"."scheduled_times", ',', '?') ~ '^([01][0-9]|2[0-3]):[0-5][0-9](,([01][0-9]|2[0-3]):[0-5][0-9])*$'),
	CONSTRAINT "check_schedules_completion_opens_before_range" CHECK ("check_schedules"."completion_opens_before_minutes" >= 0 AND "check_schedules"."completion_opens_before_minutes" <= 1440),
	CONSTRAINT "check_schedules_completion_due_after_range" CHECK ("check_schedules"."completion_due_after_minutes" IS NULL OR ("check_schedules"."completion_due_after_minutes" >= 0 AND "check_schedules"."completion_due_after_minutes" <= 1440))
);
--> statement-breakpoint
ALTER TABLE "check_schedules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "check_schedule_targets" (
	"check_schedule_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	CONSTRAINT "check_schedule_targets_check_schedule_id_target_id_pk" PRIMARY KEY("check_schedule_id","target_id")
);
--> statement-breakpoint
ALTER TABLE "check_schedule_targets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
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
CREATE TABLE "check_occurrences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"check_schedule_id" uuid NOT NULL,
	"occurrence_date" date NOT NULL,
	"scheduled_time" text NOT NULL,
	"available_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone,
	"title" text NOT NULL,
	"check_version_id" uuid NOT NULL,
	"target_id" uuid,
	"target_name" text,
	"target_area_id" uuid,
	"target_area_name" text,
	"resolved_limits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "check_occurrences_schedule_target_date_time_unique" UNIQUE NULLS NOT DISTINCT("check_schedule_id","target_id","occurrence_date","scheduled_time"),
	CONSTRAINT "check_occurrences_id_location_id_unique" UNIQUE("id","location_id"),
	CONSTRAINT "check_occurrences_scheduled_time_valid" CHECK ("check_occurrences"."scheduled_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
--> statement-breakpoint
ALTER TABLE "check_occurrences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "check_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"check_schedule_id" uuid,
	"occurrence_id" uuid,
	"title" text NOT NULL,
	"check_version_id" uuid NOT NULL,
	"target_id" uuid,
	"target_name" text,
	"target_area_id" uuid,
	"target_area_name" text,
	"resolved_limits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"entry_date" date NOT NULL,
	"entry_time" text NOT NULL,
	"values" jsonb NOT NULL,
	"result" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"recorded_by_user_id" uuid NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_user_id" uuid,
	CONSTRAINT "check_records_id_location_id_unique" UNIQUE("id","location_id"),
	CONSTRAINT "check_records_schedule_with_occurrence" CHECK (("check_records"."occurrence_id" IS NULL) = ("check_records"."check_schedule_id" IS NULL)),
	CONSTRAINT "check_records_voided_with_actor" CHECK (("check_records"."voided_at" IS NULL) = ("check_records"."voided_by_user_id" IS NULL)),
	CONSTRAINT "check_records_entry_time_valid" CHECK ("check_records"."entry_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "check_records_result_valid" CHECK ("check_records"."result" IN ('pass', 'fail', 'not_evaluated'))
);
--> statement-breakpoint
ALTER TABLE "check_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "check_record_readings" (
	"check_record_id" uuid NOT NULL,
	"field_id" text NOT NULL,
	"location_id" uuid NOT NULL,
	"target_id" uuid,
	"parameter" text NOT NULL,
	"value" numeric(12, 4) NOT NULL,
	"min_value" numeric(12, 4),
	"max_value" numeric(12, 4),
	"fails" boolean NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "check_record_readings_check_record_id_field_id_pk" PRIMARY KEY("check_record_id","field_id")
);
--> statement-breakpoint
ALTER TABLE "check_record_readings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "check_record_deviation_answers" (
	"deviation_id" uuid NOT NULL,
	"answer_id" text NOT NULL,
	"label" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "check_record_deviation_answers_deviation_id_answer_id_pk" PRIMARY KEY("deviation_id","answer_id")
);
--> statement-breakpoint
ALTER TABLE "check_record_deviation_answers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "check_record_deviations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"check_record_id" uuid NOT NULL,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "check_record_deviations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"location_id" uuid,
	"kind" text NOT NULL,
	"data" jsonb NOT NULL,
	"dedupe_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "notifications_membership_id_dedupe_key_unique" UNIQUE("membership_id","dedupe_key")
);
--> statement-breakpoint
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"locale" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
ALTER TABLE "push_subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notification_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" uuid NOT NULL,
	"push_subscription_id" uuid NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_deliveries_notification_id_subscription_id_unique" UNIQUE("notification_id","push_subscription_id")
);
--> statement-breakpoint
ALTER TABLE "notification_deliveries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notification_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"paused_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notification_working_hours" (
	"user_id" uuid NOT NULL,
	"weekday" text NOT NULL,
	"starts_at" text NOT NULL,
	"ends_at" text NOT NULL,
	CONSTRAINT "notification_working_hours_user_id_weekday_pk" PRIMARY KEY("user_id","weekday"),
	CONSTRAINT "notification_working_hours_weekday_valid" CHECK ("notification_working_hours"."weekday" IN ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')),
	CONSTRAINT "notification_working_hours_times_valid" CHECK ("notification_working_hours"."starts_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "notification_working_hours"."ends_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "notification_working_hours_range_valid" CHECK ("notification_working_hours"."ends_at" = '00:00' OR "notification_working_hours"."starts_at" < "notification_working_hours"."ends_at")
);
--> statement-breakpoint
ALTER TABLE "notification_working_hours" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_member_locations" ADD CONSTRAINT "organization_member_locations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_member_locations" ADD CONSTRAINT "organization_member_locations_membership_id_organization_id_organization_memberships_id_organization_id_fk" FOREIGN KEY ("membership_id","organization_id") REFERENCES "public"."organization_memberships"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_member_locations" ADD CONSTRAINT "organization_member_locations_location_id_organization_id_locations_id_organization_id_fk" FOREIGN KEY ("location_id","organization_id") REFERENCES "public"."locations"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "targets" ADD CONSTRAINT "targets_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "targets" ADD CONSTRAINT "targets_parent_area_fk" FOREIGN KEY ("parent_id","location_id","parent_kind") REFERENCES "public"."targets"("id","location_id","kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checks" ADD CONSTRAINT "checks_location_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_versions" ADD CONSTRAINT "check_versions_check_location_fk" FOREIGN KEY ("check_id","location_id") REFERENCES "public"."checks"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_schedules" ADD CONSTRAINT "check_schedules_location_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_schedules" ADD CONSTRAINT "check_schedules_check_location_fk" FOREIGN KEY ("check_id","location_id") REFERENCES "public"."checks"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_schedule_targets" ADD CONSTRAINT "check_schedule_targets_schedule_location_fk" FOREIGN KEY ("check_schedule_id","location_id") REFERENCES "public"."check_schedules"("id","location_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_schedule_targets" ADD CONSTRAINT "check_schedule_targets_target_location_fk" FOREIGN KEY ("target_id","location_id") REFERENCES "public"."targets"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_location_organization_fk" FOREIGN KEY ("location_id","organization_id") REFERENCES "public"."locations"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_check_location_fk" FOREIGN KEY ("check_id","location_id") REFERENCES "public"."checks"("id","location_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_occurrences" ADD CONSTRAINT "check_occurrences_location_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_occurrences" ADD CONSTRAINT "check_occurrences_check_version_location_fk" FOREIGN KEY ("check_version_id","location_id") REFERENCES "public"."check_versions"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_occurrences" ADD CONSTRAINT "check_occurrences_check_schedule_id_location_id_check_schedules_id_location_id_fk" FOREIGN KEY ("check_schedule_id","location_id") REFERENCES "public"."check_schedules"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_occurrences" ADD CONSTRAINT "check_occurrences_target_location_fk" FOREIGN KEY ("target_id","location_id") REFERENCES "public"."targets"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_occurrences" ADD CONSTRAINT "check_occurrences_target_area_location_fk" FOREIGN KEY ("target_area_id","location_id") REFERENCES "public"."targets"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_records" ADD CONSTRAINT "check_records_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_records" ADD CONSTRAINT "check_records_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_records" ADD CONSTRAINT "check_records_voided_by_user_id_users_id_fk" FOREIGN KEY ("voided_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_records" ADD CONSTRAINT "check_records_location_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_records" ADD CONSTRAINT "check_records_check_version_location_fk" FOREIGN KEY ("check_version_id","location_id") REFERENCES "public"."check_versions"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_records" ADD CONSTRAINT "check_records_schedule_location_fk" FOREIGN KEY ("check_schedule_id","location_id") REFERENCES "public"."check_schedules"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_records" ADD CONSTRAINT "check_records_occurrence_location_fk" FOREIGN KEY ("occurrence_id","location_id") REFERENCES "public"."check_occurrences"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_records" ADD CONSTRAINT "check_records_target_location_fk" FOREIGN KEY ("target_id","location_id") REFERENCES "public"."targets"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_records" ADD CONSTRAINT "check_records_target_area_location_fk" FOREIGN KEY ("target_area_id","location_id") REFERENCES "public"."targets"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_record_readings" ADD CONSTRAINT "check_record_readings_record_location_fk" FOREIGN KEY ("check_record_id","location_id") REFERENCES "public"."check_records"("id","location_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_record_readings" ADD CONSTRAINT "check_record_readings_target_location_fk" FOREIGN KEY ("target_id","location_id") REFERENCES "public"."targets"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_record_deviation_answers" ADD CONSTRAINT "check_record_deviation_answers_deviation_id_check_record_deviations_id_fk" FOREIGN KEY ("deviation_id") REFERENCES "public"."check_record_deviations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_record_deviations" ADD CONSTRAINT "check_record_deviations_check_record_id_check_records_id_fk" FOREIGN KEY ("check_record_id") REFERENCES "public"."check_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_membership_organization_fk" FOREIGN KEY ("membership_id","organization_id") REFERENCES "public"."organization_memberships"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_location_organization_fk" FOREIGN KEY ("location_id","organization_id") REFERENCES "public"."locations"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_push_subscription_fk" FOREIGN KEY ("push_subscription_id") REFERENCES "public"."push_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_working_hours" ADD CONSTRAINT "notification_working_hours_settings_fk" FOREIGN KEY ("user_id") REFERENCES "public"."notification_settings"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "organizations_clerk_org_id_unique" ON "organizations" USING btree ("clerk_org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_clerk_user_id_unique" ON "users" USING btree ("clerk_user_id") WHERE "users"."clerk_user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "organization_memberships_org_user_unique" ON "organization_memberships" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "organization_memberships_org_active_created_idx" ON "organization_memberships" USING btree ("organization_id","created_at") WHERE "organization_memberships"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "organization_member_locations_location_id_organization_id_idx" ON "organization_member_locations" USING btree ("location_id","organization_id");--> statement-breakpoint
CREATE INDEX "organization_member_locations_organization_id_idx" ON "organization_member_locations" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "locations_organization_id_name_unique" ON "locations" USING btree ("organization_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "locations_organization_id_is_default_unique" ON "locations" USING btree ("organization_id") WHERE "locations"."is_default" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "targets_location_id_name_scope_active_unique" ON "targets" USING btree ("location_id",lower("name"),(CASE WHEN "kind" = 'component' THEN "parent_id" ELSE "location_id" END)) WHERE "targets"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "targets_parent_id_idx" ON "targets" USING btree ("parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "checks_location_id_name_active_unique" ON "checks" USING btree ("location_id",lower("name")) WHERE "checks"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "check_schedules_location_id_idx" ON "check_schedules" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "check_schedules_check_id_idx" ON "check_schedules" USING btree ("check_id");--> statement-breakpoint
CREATE INDEX "check_schedule_targets_target_id_idx" ON "check_schedule_targets" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "check_occurrences_location_date_time_id_idx" ON "check_occurrences" USING btree ("location_id","occurrence_date","scheduled_time","id");--> statement-breakpoint
CREATE UNIQUE INDEX "check_records_occurrence_id_unique" ON "check_records" USING btree ("occurrence_id");--> statement-breakpoint
CREATE INDEX "check_records_location_entry_idx" ON "check_records" USING btree ("location_id","entry_date","entry_time","id");--> statement-breakpoint
CREATE INDEX "check_record_readings_target_field_recorded_at_idx" ON "check_record_readings" USING btree ("target_id","field_id","recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "check_record_deviations_check_record_id_unique" ON "check_record_deviations" USING btree ("check_record_id");--> statement-breakpoint
CREATE INDEX "notifications_membership_id_created_at_id_idx" ON "notifications" USING btree ("membership_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "notifications_membership_id_unread_idx" ON "notifications" USING btree ("membership_id") WHERE "notifications"."read_at" is null;--> statement-breakpoint
CREATE INDEX "notifications_location_id_organization_id_idx" ON "notifications" USING btree ("location_id","organization_id");--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notification_deliveries_push_subscription_id_idx" ON "notification_deliveries" USING btree ("push_subscription_id");--> statement-breakpoint
CREATE INDEX "notification_deliveries_next_attempt_at_waiting_idx" ON "notification_deliveries" USING btree ("next_attempt_at") WHERE "notification_deliveries"."sent_at" is null and "notification_deliveries"."failed_at" is null;