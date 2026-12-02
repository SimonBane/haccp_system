ALTER TABLE "task_occurrences" ADD COLUMN "target_area_id" uuid;--> statement-breakpoint
ALTER TABLE "task_occurrences" ADD COLUMN "target_area_name" text;--> statement-breakpoint
ALTER TABLE "task_records" ADD COLUMN "target_area_id" uuid;--> statement-breakpoint
ALTER TABLE "task_records" ADD COLUMN "target_area_name" text;--> statement-breakpoint
ALTER TABLE "task_occurrences" ADD CONSTRAINT "task_occurrences_target_area_location_fk" FOREIGN KEY ("target_area_id","location_id") REFERENCES "public"."targets"("id","location_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_records" ADD CONSTRAINT "task_records_target_area_location_fk" FOREIGN KEY ("target_area_id","location_id") REFERENCES "public"."targets"("id","location_id") ON DELETE restrict ON UPDATE no action;