ALTER TABLE "forms" DROP CONSTRAINT "forms_name_length";--> statement-breakpoint
ALTER TABLE "forms" ADD CONSTRAINT "forms_name_length" CHECK (char_length("forms"."name") BETWEEN 1 AND 100);