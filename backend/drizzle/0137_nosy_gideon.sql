ALTER TABLE "truck_cap_table" ADD COLUMN "user_id" integer;--> statement-breakpoint
ALTER TABLE "truck_cap_table" ADD CONSTRAINT "truck_cap_table_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "truck_cap_table_user_idx" ON "truck_cap_table" USING btree ("user_id");