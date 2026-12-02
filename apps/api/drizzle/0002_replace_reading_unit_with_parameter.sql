ALTER TABLE "task_record_readings" ADD COLUMN "parameter" text NOT NULL;--> statement-breakpoint
ALTER TABLE "task_record_readings" DROP COLUMN "unit";