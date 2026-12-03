ALTER TABLE "task_record_deviations" DROP CONSTRAINT "task_record_deviations_location_id_locations_id_fk";
--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP CONSTRAINT "task_record_deviations_form_version_id_form_versions_id_fk";
--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP CONSTRAINT "task_record_deviations_recorded_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP CONSTRAINT "task_record_deviations_template_location_fk";
--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP CONSTRAINT "task_record_deviations_target_location_fk";
--> statement-breakpoint
DROP INDEX "task_record_deviation_answers_answer_id_idx";--> statement-breakpoint
DROP INDEX "task_record_deviations_location_entry_date_idx";--> statement-breakpoint
DROP INDEX "task_record_deviations_target_entry_date_idx";--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP COLUMN "location_id";--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP COLUMN "task_template_id";--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP COLUMN "form_version_id";--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP COLUMN "target_id";--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP COLUMN "entry_date";--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP COLUMN "failed_field_ids";--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP COLUMN "recorded_at";--> statement-breakpoint
ALTER TABLE "task_record_deviations" DROP COLUMN "recorded_by_user_id";