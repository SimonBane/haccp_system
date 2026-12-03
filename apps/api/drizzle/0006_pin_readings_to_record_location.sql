ALTER TABLE "task_record_readings" DROP CONSTRAINT "task_record_readings_task_record_id_task_records_id_fk";
--> statement-breakpoint
ALTER TABLE "task_record_readings" DROP CONSTRAINT "task_record_readings_location_id_locations_id_fk";
--> statement-breakpoint
ALTER TABLE "task_record_readings" ADD CONSTRAINT "task_record_readings_record_location_fk" FOREIGN KEY ("task_record_id","location_id") REFERENCES "public"."task_records"("id","location_id") ON DELETE cascade ON UPDATE no action;