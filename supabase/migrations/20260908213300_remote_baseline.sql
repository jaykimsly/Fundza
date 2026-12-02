


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA "public";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "vector" WITH SCHEMA "extensions";






CREATE OR REPLACE FUNCTION "public"."current_student_id"() RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$ select id from public.students where auth_user_id = auth.uid() limit 1; $$;


ALTER FUNCTION "public"."current_student_id"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."papers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "subject_id" "uuid",
    "grade_id" "uuid",
    "year" integer NOT NULL,
    "exam_type" "text" NOT NULL,
    "province" "text",
    "file_url" "text",
    "storage_path" "text",
    "source_name" "text",
    "content_hash" "text",
    "extraction_status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "extracted_text" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "provenance_type" "text" DEFAULT 'past_paper'::"text" NOT NULL,
    "verification_status" "text" DEFAULT 'unverified'::"text" NOT NULL,
    "uploaded_by" "uuid",
    "visibility" "text" DEFAULT 'private'::"text" NOT NULL,
    "sharing_status" "text" DEFAULT 'private'::"text" NOT NULL,
    "review_status" "text" DEFAULT 'needs_review'::"text" NOT NULL,
    "copyright_status" "text" DEFAULT 'unknown'::"text" NOT NULL,
    "reported" boolean DEFAULT false NOT NULL,
    "updated_by" "uuid",
    "page_count" integer,
    "is_immutable" boolean DEFAULT false NOT NULL,
    "catalog_subject_id" "uuid",
    "paper_number" integer,
    "language" "text",
    "session" "text",
    "paper_url" "text",
    "source_page_url" "text",
    "source_key" "text",
    "duration_minutes" integer,
    CONSTRAINT "papers_copyright_status_check" CHECK (("copyright_status" = ANY (ARRAY['unknown'::"text", 'user_owned'::"text", 'permissioned'::"text", 'public_domain'::"text", 'restricted'::"text"]))),
    CONSTRAINT "papers_extraction_status_check" CHECK (("extraction_status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'ready'::"text", 'failed'::"text"]))),
    CONSTRAINT "papers_page_count_check" CHECK ((("page_count" IS NULL) OR ("page_count" > 0))),
    CONSTRAINT "papers_review_status_check" CHECK (("review_status" = ANY (ARRAY['needs_review'::"text", 'in_review'::"text", 'verified'::"text", 'rejected'::"text"]))),
    CONSTRAINT "papers_sharing_status_check" CHECK (("sharing_status" = ANY (ARRAY['private'::"text", 'submitted'::"text", 'approved'::"text", 'rejected'::"text", 'withdrawn'::"text"]))),
    CONSTRAINT "papers_visibility_check" CHECK (("visibility" = ANY (ARRAY['private'::"text", 'fundza'::"text"])))
);


ALTER TABLE "public"."papers" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_recent_paper_uploads"() RETURNS SETOF "public"."papers"
    LANGUAGE "sql"
    SET "search_path" TO 'public'
    AS $$ select p.* from public.papers p where p.uploaded_by = auth.uid() and p.created_at >= timezone('utc', now()) - interval '5 days' order by p.created_at desc $$;


ALTER FUNCTION "public"."get_recent_paper_uploads"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_paper_mutation"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$ begin if old.review_status = 'verified' or old.sharing_status = 'approved' or old.visibility = 'fundza' or old.is_immutable then if new.storage_path is distinct from old.storage_path or new.extracted_text is distinct from old.extracted_text or new.review_status is distinct from old.review_status or new.sharing_status is distinct from old.sharing_status or new.visibility is distinct from old.visibility then raise exception 'PUBLISHED_OR_VERIFIED_PAPER_IMMUTABLE'; end if; end if; if new.review_status in ('verified','rejected') and old.review_status <> new.review_status then new.is_immutable := true; end if; if new.sharing_status = 'approved' or new.visibility = 'fundza' then new.is_immutable := true; end if; new.updated_at := timezone('utc', now()); return new; end; $$;


ALTER FUNCTION "public"."guard_paper_mutation"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_paper_version_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$ begin if new.version_number is null then new.version_number := coalesce((select max(version_number)+1 from public.paper_versions where paper_id = new.paper_id),1); end if; return new; end; $$;


ALTER FUNCTION "public"."guard_paper_version_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."match_knowledge_chunks"("query_embedding" "extensions"."vector", "match_count" integer DEFAULT 8, "filter_subject_code" "text" DEFAULT NULL::"text", "filter_grade" integer DEFAULT NULL::integer) RETURNS TABLE("id" "uuid", "document_id" "uuid", "content" "text", "metadata" "jsonb", "similarity" real, "title" "text", "source_type" "text", "subject_code" "text", "subject_name" "text", "grade" integer, "paper" "text", "exam_year" integer, "source_name" "text")
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'extensions'
    AS $$
select kc.id,kc.document_id,kc.content,kc.metadata,(1-(kc.embedding <=> query_embedding))::real,kd.title,kd.source_type,kd.subject_code,kd.subject_name,kd.grade,kd.paper,kd.exam_year,kd.source_name
from public.knowledge_chunks kc join public.knowledge_documents kd on kd.id=kc.document_id
where kc.embedding is not null and coalesce(kc.embedding_status,'ready')='ready' and coalesce(kd.status,'ready')='ready'
 and (filter_subject_code is null or kd.subject_code=filter_subject_code) and (filter_grade is null or kd.grade=filter_grade)
order by kc.embedding <=> query_embedding limit greatest(1,least(match_count,50));
$$;


ALTER FUNCTION "public"."match_knowledge_chunks"("query_embedding" "extensions"."vector", "match_count" integer, "filter_subject_code" "text", "filter_grade" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."replace_mp_school_catalog"("p" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  total_count integer;
  bad_count integer;
  dup_count integer;
begin
  if jsonb_typeof(p) <> 'array' then raise exception 'Payload must be a JSON array'; end if;
  select count(*) into total_count from jsonb_array_elements(p);
  if total_count <> 1775 then raise exception 'Expected 1775 schools, received %', total_count; end if;
  select count(*) into bad_count from jsonb_array_elements(p) x where coalesce(x->>'province','') <> 'MP';
  if bad_count <> 0 then raise exception 'Non-MP records: %', bad_count; end if;
  select count(*) - count(distinct x->>'emis') into dup_count from jsonb_array_elements(p) x;
  if dup_count <> 0 then raise exception 'Duplicate EMIS records: %', dup_count; end if;
  if (select count(*) from jsonb_array_elements(p) x where nullif(x->>'emis','') is null) <> 0 then raise exception 'Missing EMIS records'; end if;
  if (select count(*) from jsonb_array_elements(p) x where x->>'district' not in ('BOHLABELA','EHLANZENI','GERT SIBANDE','NKANGALA')) <> 0 then raise exception 'Invalid district'; end if;
  delete from public.schools;
  insert into public.schools (
    name, province, town, type, curriculum, emis_number, district, municipality, circuit, area, phase, sector,
    address, phone, email, latitude, longitude, active, data_source, data_source_date, data_year, status, school_type,
    specialisation, owner_land, owner_build, ex_department, persal_paypoint_number, persal_component_number,
    exam_number, exam_centre, ward_id, sp_code, sp_name, addressee, locality, suburb, street_address, postal_address,
    section21, section21_function, quintile, nas, nodal_area, registration_date, no_fee_school, urban_rural, allocation,
    demarcation_from, demarcation_to, old_natemis, new_natemis, learners_2025, educators_2025
  )
  select
    x->>'name','Mpumalanga',nullif(x->>'town',''),nullif(x->>'sector',''), 'CAPS', x->>'emis',
    initcap(lower(x->>'district')), nullif(x->>'municipality',''), nullif(x->>'circuit',''), nullif(x->>'area',''),
    nullif(x->>'phase',''), nullif(x->>'sector',''), nullif(x->>'address',''), nullif(x->>'phone',''), nullif(x->>'email',''),
    nullif(x->>'latitude','')::numeric, nullif(x->>'longitude','')::numeric, true, 'DBE EMIS Q3 2025', '2025-09-30'::date,
    nullif(x->>'data_year','')::integer, nullif(x->>'status',''), nullif(x->>'school_type',''), nullif(x->>'specialisation',''),
    nullif(x->>'owner_land',''), nullif(x->>'owner_build',''), nullif(x->>'ex_department',''), nullif(x->>'persal_paypoint_number',''),
    nullif(x->>'persal_component_number',''), nullif(x->>'exam_number',''), nullif(x->>'exam_centre',''), nullif(x->>'ward_id',''),
    nullif(x->>'sp_code',''), nullif(x->>'sp_name',''), nullif(x->>'addressee',''), nullif(x->>'locality',''), nullif(x->>'suburb',''),
    nullif(x->>'street_address',''), nullif(x->>'postal_address',''), nullif(x->>'section21',''), nullif(x->>'section21_function',''),
    nullif(x->>'quintile',''), nullif(x->>'nas',''), nullif(x->>'nodal_area',''), nullif(x->>'registration_date',''), nullif(x->>'no_fee_school',''),
    nullif(x->>'urban_rural',''), nullif(x->>'allocation',''), nullif(x->>'demarcation_from',''), nullif(x->>'demarcation_to',''),
    nullif(x->>'old_natemis',''), nullif(x->>'new_natemis',''), nullif(x->>'learners_2025','')::integer, nullif(x->>'educators_2025','')::integer
  from jsonb_array_elements(p) x;
  return jsonb_build_object('inserted', total_count);
end;
$$;


ALTER FUNCTION "public"."replace_mp_school_catalog"("p" "jsonb") OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."schools" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "province" "text",
    "town" "text",
    "type" "text" DEFAULT 'public'::"text",
    "curriculum" "text" DEFAULT 'CAPS'::"text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "emis_number" "text",
    "district" "text" DEFAULT 'Ehlanzeni'::"text" NOT NULL,
    "municipality" "text",
    "circuit" "text",
    "area" "text",
    "phase" "text",
    "sector" "text",
    "grades_offered" integer[] DEFAULT '{}'::integer[] NOT NULL,
    "address" "text",
    "phone" "text",
    "email" "text",
    "latitude" numeric,
    "longitude" numeric,
    "active" boolean DEFAULT true NOT NULL,
    "data_source" "text",
    "data_source_date" "date",
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "data_year" integer,
    "status" "text",
    "school_type" "text",
    "specialisation" "text",
    "owner_land" "text",
    "owner_build" "text",
    "ex_department" "text",
    "persal_paypoint_number" "text",
    "persal_component_number" "text",
    "exam_number" "text",
    "exam_centre" "text",
    "ward_id" "text",
    "sp_code" "text",
    "sp_name" "text",
    "addressee" "text",
    "locality" "text",
    "suburb" "text",
    "street_address" "text",
    "postal_address" "text",
    "section21" "text",
    "section21_function" "text",
    "quintile" "text",
    "nas" "text",
    "nodal_area" "text",
    "registration_date" "text",
    "no_fee_school" "text",
    "urban_rural" "text",
    "allocation" "text",
    "demarcation_from" "text",
    "demarcation_to" "text",
    "old_natemis" "text",
    "new_natemis" "text",
    "learners_2025" integer,
    "educators_2025" integer
);


ALTER TABLE "public"."schools" OWNER TO "postgres";


COMMENT ON TABLE "public"."schools" IS 'Fundza school catalogue. DBE EMIS Q3 2025 fields are stored where supplied; missing source values remain NULL.';



COMMENT ON COLUMN "public"."schools"."emis_number" IS 'Official National EMIS school identifier.';



COMMENT ON COLUMN "public"."schools"."grades_offered" IS 'Array of grades offered by the school.';



CREATE OR REPLACE FUNCTION "public"."search_schools"("search_term" "text", "selected_grade" integer DEFAULT NULL::integer, "result_limit" integer DEFAULT 20) RETURNS SETOF "public"."schools"
    LANGUAGE "sql" STABLE
    AS $$
  select * from public.schools
  where active = true and district = 'Ehlanzeni'
    and (search_term is null or search_term = '' or name ilike '%' || search_term || '%' or emis_number ilike '%' || search_term || '%' or coalesce(area, '') ilike '%' || search_term || '%' or coalesce(municipality, '') ilike '%' || search_term || '%')
    and (selected_grade is null or selected_grade = any(grades_offered))
  order by case when lower(name) = lower(search_term) then 0 when lower(name) like lower(search_term) || '%' then 1 else 2 end, name
  limit greatest(1, least(result_limit, 50));
$$;


ALTER FUNCTION "public"."search_schools"("search_term" "text", "selected_grade" integer, "result_limit" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_analysis_jobs_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$ begin new.updated_at = now(); return new; end; $$;


ALTER FUNCTION "public"."set_analysis_jobs_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_job_completed"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
                    begin
                      if new.status in ('done', 'error') and old.status not in ('done', 'error') then
                          new.completed_at = now();
                            end if;
                              return new;
                              end;
                              $$;


ALTER FUNCTION "public"."set_job_completed"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_knowledge_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;


ALTER FUNCTION "public"."set_knowledge_updated_at"() OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ai_knowledge_base" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "category" "text" NOT NULL,
    "grade" integer,
    "curriculum" "text",
    "content" "jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "provenance_type" "text" DEFAULT 'other'::"text" NOT NULL,
    "verification_status" "text" DEFAULT 'unverified'::"text" NOT NULL,
    "source_url" "text",
    "curriculum_version" "text"
);


ALTER TABLE "public"."ai_knowledge_base" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."analysis_jobs" (
    "id" "text" NOT NULL,
    "student_id" "uuid",
    "status" "text" DEFAULT 'pending'::"text",
    "file_name" "text",
    "term" "text",
    "result" "jsonb",
    "error_message" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "completed_at" timestamp with time zone,
    "user_id" "uuid",
    "storage_path" "text",
    "mime_type" "text",
    "mode" "text",
    "document_id" "uuid",
    "attempt_count" integer DEFAULT 0 NOT NULL,
    "max_attempts" integer DEFAULT 3 NOT NULL,
    "started_at" timestamp with time zone,
    "heartbeat_at" timestamp with time zone,
    "next_retry_at" timestamp with time zone,
    "error_code" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "idempotency_key" "text",
    "source_text" "text",
    CONSTRAINT "analysis_jobs_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'done'::"text", 'error'::"text"])))
);


ALTER TABLE "public"."analysis_jobs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."document_analyses" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "document_id" "uuid",
    "student_id" "uuid",
    "overall_summary" "text",
    "subject_analyses" "jsonb" DEFAULT '[]'::"jsonb",
    "recommendations" "jsonb" DEFAULT '[]'::"jsonb",
    "aps_estimate" integer,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."document_analyses" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid",
    "file_name" "text" NOT NULL,
    "file_url" "text",
    "file_type" "text" DEFAULT 'report'::"text",
    "extracted_text" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "document_type" "text",
    "academic_year" integer,
    "grade_id" "uuid",
    "subject_id" "uuid",
    "assessment_term" "text",
    "assessment_name" "text",
    "fingerprint" "text",
    "uploaded_by" "uuid",
    "visibility" "text" DEFAULT 'private'::"text" NOT NULL,
    "original_filename" "text",
    "display_name" "text",
    "detected_grade_id" "uuid",
    "detected_subject_id" "uuid",
    "detection_confidence" numeric(5,4),
    "metadata_verified" boolean DEFAULT false NOT NULL,
    "storage_path" "text",
    CONSTRAINT "documents_visibility_check" CHECK (("visibility" = ANY (ARRAY['private'::"text", 'fundza'::"text"])))
);


ALTER TABLE "public"."documents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."education_districts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "province" "text" NOT NULL,
    "name" "text" NOT NULL,
    "school_count" integer,
    "data_source" "text",
    "data_source_date" "date",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."education_districts" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."ehlanzeni_secondary_schools" AS
 SELECT "id",
    "emis_number",
    "name",
    "municipality",
    "circuit",
    "area",
    "phase",
    "sector",
    "grades_offered",
    "address",
    "phone",
    "email",
    "latitude",
    "longitude"
   FROM "public"."schools"
  WHERE (("active" = true) AND ("district" = 'Ehlanzeni'::"text") AND ((10 = ANY ("grades_offered")) OR (11 = ANY ("grades_offered")) OR (12 = ANY ("grades_offered"))));


ALTER VIEW "public"."ehlanzeni_secondary_schools" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."exam_attempt_answers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "attempt_id" "uuid" NOT NULL,
    "question_id" "uuid" NOT NULL,
    "response_text" "text",
    "selected_option" "text",
    "awarded_marks" numeric(8,2),
    "is_correct" boolean,
    "feedback" "text",
    "answered_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."exam_attempt_answers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."exam_attempts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid" NOT NULL,
    "paper_id" "uuid" NOT NULL,
    "mode" "text" NOT NULL,
    "status" "text" DEFAULT 'in_progress'::"text" NOT NULL,
    "started_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "submitted_at" timestamp with time zone,
    "score_marks" numeric(8,2),
    "total_marks" numeric(8,2),
    "percentage" numeric(5,2),
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "exam_attempts_mode_check" CHECK (("mode" = ANY (ARRAY['take'::"text", 'prep'::"text", 'practice'::"text", 'review'::"text"]))),
    CONSTRAINT "exam_attempts_status_check" CHECK (("status" = ANY (ARRAY['in_progress'::"text", 'submitted'::"text", 'abandoned'::"text"])))
);


ALTER TABLE "public"."exam_attempts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."exam_timetable" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "grade_number" integer NOT NULL,
    "exam_type" "text" DEFAULT 'preparatory'::"text" NOT NULL,
    "exam_date" "date" NOT NULL,
    "start_time" time without time zone NOT NULL,
    "duration_minutes" integer NOT NULL,
    "session" "text" NOT NULL,
    "subject_name" "text" NOT NULL,
    "paper" "text" NOT NULL,
    "source_document" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "source_name" "text",
    "source_url" "text",
    "source_version" "text",
    "verified_at" timestamp with time zone,
    "timezone" "text" DEFAULT 'Africa/Johannesburg'::"text" NOT NULL,
    CONSTRAINT "exam_timetable_duration_check" CHECK (("duration_minutes" > 0)),
    CONSTRAINT "exam_timetable_grade_check" CHECK ((("grade_number" >= 10) AND ("grade_number" <= 12))),
    CONSTRAINT "exam_timetable_session_check" CHECK (("session" = ANY (ARRAY['first'::"text", 'second'::"text"])))
);


ALTER TABLE "public"."exam_timetable" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."exams" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid",
    "subject_name" "text" NOT NULL,
    "exam_date" "date" NOT NULL,
    "exam_time" time without time zone,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."exams" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."grades" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "grade_number" integer NOT NULL,
    "description" "text",
    "next_pathway" "text" DEFAULT 'university'::"text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "grades_grade_number_check" CHECK (("grade_number" = ANY (ARRAY[10, 11, 12])))
);


ALTER TABLE "public"."grades" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."knowledge_chunks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "document_id" "uuid" NOT NULL,
    "chunk_index" integer NOT NULL,
    "content" "text" NOT NULL,
    "grade_id" "uuid",
    "subject_id" "uuid",
    "topic_id" "uuid",
    "curriculum" "text" DEFAULT 'CAPS'::"text",
    "language" "text" DEFAULT 'en'::"text" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "embedding_model" "text",
    "embedding_status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "embedding_error" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "embedding" "extensions"."vector"(768),
    "token_count" integer,
    "provenance_type" "text" DEFAULT 'other'::"text" NOT NULL,
    "verification_status" "text" DEFAULT 'unverified'::"text" NOT NULL,
    CONSTRAINT "knowledge_chunks_embedding_status_check" CHECK (("embedding_status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'ready'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."knowledge_chunks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."knowledge_documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "source_type" "text" DEFAULT 'uploaded'::"text" NOT NULL,
    "source_name" "text",
    "source_url" "text",
    "grade_id" "uuid",
    "subject_id" "uuid",
    "curriculum" "text" DEFAULT 'CAPS'::"text",
    "language" "text" DEFAULT 'en'::"text" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "subject_code" "text",
    "subject_name" "text",
    "grade" integer,
    "paper" "text",
    "exam_year" integer,
    "exam_session" "text",
    "content_hash" "text",
    "source_published_at" timestamp with time zone,
    "curriculum_year" integer,
    "curriculum_version" "text",
    "provenance_type" "text" DEFAULT 'other'::"text" NOT NULL,
    "verification_status" "text" DEFAULT 'unverified'::"text" NOT NULL,
    "verified_at" timestamp with time zone,
    "verified_by" "text",
    CONSTRAINT "knowledge_documents_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'ready'::"text", 'failed'::"text", 'archived'::"text"])))
);


ALTER TABLE "public"."knowledge_documents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."legal_acceptances" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "document_type" "text" NOT NULL,
    "document_version" "text" NOT NULL,
    "accepted_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "acceptance_method" "text" DEFAULT 'web'::"text" NOT NULL,
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "signature_statement" "text",
    "confirmation_email_sent_at" timestamp with time zone,
    "confirmation_email_message_id" "text",
    CONSTRAINT "legal_acceptances_acceptance_method_check" CHECK (("acceptance_method" = ANY (ARRAY['web'::"text", 'google'::"text", 'email_otp'::"text"]))),
    CONSTRAINT "legal_acceptances_document_type_check" CHECK (("document_type" = ANY (ARRAY['terms'::"text", 'privacy'::"text", 'copyright'::"text", 'legal'::"text"])))
);


ALTER TABLE "public"."legal_acceptances" OWNER TO "postgres";


COMMENT ON TABLE "public"."legal_acceptances" IS 'Records user acceptance of Fundza legal documents and their versions.';



COMMENT ON COLUMN "public"."legal_acceptances"."document_type" IS 'Legal document accepted: terms, privacy, or copyright.';



COMMENT ON COLUMN "public"."legal_acceptances"."document_version" IS 'Version of the legal document accepted by the user.';



COMMENT ON COLUMN "public"."legal_acceptances"."accepted_at" IS 'UTC timestamp at which the user accepted the document.';



COMMENT ON COLUMN "public"."legal_acceptances"."acceptance_method" IS 'Authentication/acceptance channel used by the user.';



COMMENT ON COLUMN "public"."legal_acceptances"."signature_statement" IS 'Explicit electronic signature/understanding statement displayed to the user at acceptance time.';



COMMENT ON COLUMN "public"."legal_acceptances"."confirmation_email_sent_at" IS 'Timestamp of the post-acceptance confirmation email, when delivered through the email function.';



CREATE TABLE IF NOT EXISTS "public"."legal_documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "document_type" "text" NOT NULL,
    "version" "text" NOT NULL,
    "title" "text" NOT NULL,
    "summary" "text",
    "content" "text" NOT NULL,
    "required" boolean DEFAULT true NOT NULL,
    "effective_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "legal_documents_document_type_check" CHECK (("document_type" = ANY (ARRAY['terms'::"text", 'privacy'::"text", 'copyright'::"text", 'legal'::"text"])))
);


ALTER TABLE "public"."legal_documents" OWNER TO "postgres";


COMMENT ON TABLE "public"."legal_documents" IS 'Versioned Fundza legal documents that must be accepted before application access.';



CREATE TABLE IF NOT EXISTS "public"."paper_memos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "paper_id" "uuid" NOT NULL,
    "language" "text" DEFAULT ''::"text" NOT NULL,
    "memo_url" "text" NOT NULL,
    "storage_path" "text",
    "extracted_text" "text",
    "verification_status" "text" DEFAULT 'unverified'::"text" NOT NULL,
    "source_name" "text" DEFAULT 'DBE'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "paper_memos_verification_status_check" CHECK (("verification_status" = ANY (ARRAY['unverified'::"text", 'verified'::"text", 'rejected'::"text"])))
);


ALTER TABLE "public"."paper_memos" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."paper_versions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "paper_id" "uuid" NOT NULL,
    "version_number" integer NOT NULL,
    "storage_path" "text" NOT NULL,
    "content_hash" "text",
    "page_count" integer,
    "change_type" "text" NOT NULL,
    "created_by" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "paper_versions_change_type_check" CHECK (("change_type" = ANY (ARRAY['initial'::"text", 'page_added'::"text", 'page_removed'::"text", 'replaced'::"text", 'metadata'::"text"]))),
    CONSTRAINT "paper_versions_page_count_check" CHECK ((("page_count" IS NULL) OR ("page_count" > 0)))
);


ALTER TABLE "public"."paper_versions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."question_answers" (
    "question_id" "uuid" NOT NULL,
    "correct_answer" "text" NOT NULL,
    "explanation" "text",
    "steps" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "paper_memo_id" "uuid"
);


ALTER TABLE "public"."question_answers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."question_options" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "question_id" "uuid",
    "label" "text" NOT NULL,
    "option_text" "text" NOT NULL
);


ALTER TABLE "public"."question_options" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."questions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "topic_id" "uuid",
    "question_text" "text" NOT NULL,
    "question_type" "text" DEFAULT 'multiple_choice'::"text",
    "difficulty" "text" DEFAULT 'medium'::"text",
    "options" "jsonb" DEFAULT '[]'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "learning_stage" "text" DEFAULT 'practice'::"text",
    "source_type" "text" DEFAULT 'fundza_authored'::"text",
    "source_title" "text",
    "source_year" integer,
    "source_question_number" "text",
    "mark_allocation" integer,
    "skill_tag" "text",
    "explanation_level" "text" DEFAULT 'standard'::"text",
    "content_kind" "text" DEFAULT 'practice'::"text" NOT NULL,
    "marks" integer,
    "skill_tags" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "source_paper_id" "uuid",
    "status" "text" DEFAULT 'published'::"text" NOT NULL,
    "origin" "text" DEFAULT 'fundza_authored'::"text" NOT NULL,
    "source_page" integer,
    "question_order" integer,
    CONSTRAINT "questions_content_kind_check" CHECK (("content_kind" = ANY (ARRAY['example'::"text", 'practice'::"text", 'advanced'::"text", 'exam'::"text", 'past_paper'::"text"]))),
    CONSTRAINT "questions_explanation_level_check" CHECK (("explanation_level" = ANY (ARRAY['brief'::"text", 'standard'::"text", 'detailed'::"text", 'step_by_step'::"text"]))),
    CONSTRAINT "questions_learning_stage_check" CHECK (("learning_stage" = ANY (ARRAY['foundation'::"text", 'example'::"text", 'practice'::"text", 'advanced'::"text", 'exam'::"text", 'past_paper'::"text"]))),
    CONSTRAINT "questions_origin_check" CHECK (("origin" = ANY (ARRAY['past_paper'::"text", 'ai_generated'::"text", 'teacher_created'::"text", 'fundza_authored'::"text", 'verified_import'::"text"]))),
    CONSTRAINT "questions_source_type_check" CHECK (("source_type" = ANY (ARRAY['fundza_authored'::"text", 'past_paper'::"text", 'teacher_created'::"text", 'verified_import'::"text", 'generated_reviewed'::"text"]))),
    CONSTRAINT "questions_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'needs_review'::"text", 'published'::"text", 'rejected'::"text"])))
);


ALTER TABLE "public"."questions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."quiz_answers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "attempt_id" "uuid",
    "question_id" "uuid",
    "selected_answer" "text",
    "is_correct" boolean NOT NULL
);


ALTER TABLE "public"."quiz_answers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."quiz_attempts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid",
    "topic_id" "uuid",
    "score" integer NOT NULL,
    "total_questions" integer NOT NULL,
    "completed_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."quiz_attempts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."student_identity_photos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid" NOT NULL,
    "photo_one_path" "text" NOT NULL,
    "photo_two_path" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "student_identity_photos_paths_distinct" CHECK (("photo_one_path" <> "photo_two_path"))
);


ALTER TABLE "public"."student_identity_photos" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."student_profile_media" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid" NOT NULL,
    "avatar_path" "text",
    "background_path" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "student_profile_media_has_media" CHECK ((("avatar_path" IS NOT NULL) OR ("background_path" IS NOT NULL)))
);


ALTER TABLE "public"."student_profile_media" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."student_progress" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid",
    "topic_id" "uuid",
    "attempts" integer DEFAULT 0,
    "correct_answers" integer DEFAULT 0,
    "percentage" integer DEFAULT 0,
    "mastery_level" "text" DEFAULT 'not-mastered'::"text",
    "last_attempted" timestamp with time zone,
    "last_score" integer,
    "best_percentage" integer DEFAULT 0 NOT NULL,
    "average_percentage" numeric(5,2) DEFAULT 0 NOT NULL,
    "current_streak" integer DEFAULT 0 NOT NULL,
    "confidence" numeric(5,2) DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."student_progress" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."student_subjects" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid",
    "subject_id" "uuid",
    "current_percentage" integer DEFAULT 0,
    "target_percentage" integer DEFAULT 0,
    "priority" "text" DEFAULT 'medium'::"text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."student_subjects" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."students" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "auth_user_id" "uuid",
    "full_name" "text" NOT NULL,
    "email" "text",
    "school_id" "uuid",
    "grade_id" "uuid",
    "career_pathway" "text" DEFAULT 'university'::"text",
    "target_degree" "text",
    "target_university" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "grade" integer,
    "profile_completed" boolean DEFAULT false NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    CONSTRAINT "students_grade_check" CHECK ((("grade" IS NULL) OR (("grade" >= 10) AND ("grade" <= 12))))
);


ALTER TABLE "public"."students" OWNER TO "postgres";


COMMENT ON COLUMN "public"."students"."school_id" IS 'Selected school from the Fundza school directory.';



COMMENT ON COLUMN "public"."students"."grade" IS 'Current Grade 10, 11 or 12 of the student.';



CREATE TABLE IF NOT EXISTS "public"."study_sessions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid",
    "topic_id" "uuid",
    "duration_minutes" integer,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."study_sessions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."subject_aliases" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "subject_id" "uuid" NOT NULL,
    "alias" "text" NOT NULL,
    "normalized_alias" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."subject_aliases" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."subjects" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "student_id" "uuid",
    "name" "text" NOT NULL,
    "code" "text" NOT NULL,
    "current_percentage" integer DEFAULT 0,
    "target_percentage" integer DEFAULT 0,
    "priority" "text" DEFAULT 'medium'::"text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."subjects" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."subjects_catalog" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "code" "text" NOT NULL,
    "grade_id" "uuid",
    "curriculum" "text" DEFAULT 'CAPS'::"text",
    "category" "text",
    "is_compulsory" boolean DEFAULT false,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);


ALTER TABLE "public"."subjects_catalog" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."topics" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "subject_id" "uuid",
    "name" "text" NOT NULL,
    "paper" "text",
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "term" integer,
    "week_start" integer,
    "week_end" integer,
    "content" "text",
    "curriculum_source" "text",
    "curriculum_year" integer,
    "grade_number" integer,
    "term_number" integer,
    "topic_number" integer,
    "source_document" "text",
    "sub_topic" "text",
    "learning_objective" "text",
    "material" "text",
    "material_type" "text",
    "curriculum_source_url" "text",
    "curriculum_version" "text",
    "verification_status" "text" DEFAULT 'unverified'::"text" NOT NULL,
    "provenance_type" "text" DEFAULT 'curriculum'::"text" NOT NULL,
    CONSTRAINT "topics_verification_status_check" CHECK (("verification_status" = ANY (ARRAY['unverified'::"text", 'verified'::"text", 'needs_review'::"text"])))
);


ALTER TABLE "public"."topics" OWNER TO "postgres";


ALTER TABLE ONLY "public"."ai_knowledge_base"
    ADD CONSTRAINT "ai_knowledge_base_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."analysis_jobs"
    ADD CONSTRAINT "analysis_jobs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."document_analyses"
    ADD CONSTRAINT "document_analyses_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."education_districts"
    ADD CONSTRAINT "education_districts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."education_districts"
    ADD CONSTRAINT "education_districts_province_name_key" UNIQUE ("province", "name");



ALTER TABLE ONLY "public"."exam_attempt_answers"
    ADD CONSTRAINT "exam_attempt_answers_attempt_id_question_id_key" UNIQUE ("attempt_id", "question_id");



ALTER TABLE ONLY "public"."exam_attempt_answers"
    ADD CONSTRAINT "exam_attempt_answers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."exam_attempts"
    ADD CONSTRAINT "exam_attempts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."exam_timetable"
    ADD CONSTRAINT "exam_timetable_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."exam_timetable"
    ADD CONSTRAINT "exam_timetable_unique_paper" UNIQUE ("grade_number", "exam_type", "exam_date", "start_time", "subject_name", "paper");



ALTER TABLE ONLY "public"."exams"
    ADD CONSTRAINT "exams_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."grades"
    ADD CONSTRAINT "grades_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."knowledge_chunks"
    ADD CONSTRAINT "knowledge_chunks_document_id_chunk_index_key" UNIQUE ("document_id", "chunk_index");



ALTER TABLE ONLY "public"."knowledge_chunks"
    ADD CONSTRAINT "knowledge_chunks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."knowledge_documents"
    ADD CONSTRAINT "knowledge_documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."legal_acceptances"
    ADD CONSTRAINT "legal_acceptances_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."legal_acceptances"
    ADD CONSTRAINT "legal_acceptances_user_id_document_type_document_version_key" UNIQUE ("user_id", "document_type", "document_version");



ALTER TABLE ONLY "public"."legal_documents"
    ADD CONSTRAINT "legal_documents_document_type_version_key" UNIQUE ("document_type", "version");



ALTER TABLE ONLY "public"."legal_documents"
    ADD CONSTRAINT "legal_documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."paper_memos"
    ADD CONSTRAINT "paper_memos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."paper_versions"
    ADD CONSTRAINT "paper_versions_paper_id_version_number_key" UNIQUE ("paper_id", "version_number");



ALTER TABLE ONLY "public"."paper_versions"
    ADD CONSTRAINT "paper_versions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."papers"
    ADD CONSTRAINT "papers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."question_answers"
    ADD CONSTRAINT "question_answers_pkey" PRIMARY KEY ("question_id");



ALTER TABLE ONLY "public"."question_options"
    ADD CONSTRAINT "question_options_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."questions"
    ADD CONSTRAINT "questions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."quiz_answers"
    ADD CONSTRAINT "quiz_answers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."quiz_attempts"
    ADD CONSTRAINT "quiz_attempts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."schools"
    ADD CONSTRAINT "schools_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."student_identity_photos"
    ADD CONSTRAINT "student_identity_photos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."student_identity_photos"
    ADD CONSTRAINT "student_identity_photos_student_unique" UNIQUE ("student_id");



ALTER TABLE ONLY "public"."student_profile_media"
    ADD CONSTRAINT "student_profile_media_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."student_profile_media"
    ADD CONSTRAINT "student_profile_media_student_unique" UNIQUE ("student_id");



ALTER TABLE ONLY "public"."student_progress"
    ADD CONSTRAINT "student_progress_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."student_subjects"
    ADD CONSTRAINT "student_subjects_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."students"
    ADD CONSTRAINT "students_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."study_sessions"
    ADD CONSTRAINT "study_sessions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."subject_aliases"
    ADD CONSTRAINT "subject_aliases_normalized_alias_key" UNIQUE ("normalized_alias");



ALTER TABLE ONLY "public"."subject_aliases"
    ADD CONSTRAINT "subject_aliases_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."subjects_catalog"
    ADD CONSTRAINT "subjects_catalog_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."subjects"
    ADD CONSTRAINT "subjects_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."topics"
    ADD CONSTRAINT "topics_pkey" PRIMARY KEY ("id");



CREATE UNIQUE INDEX "analysis_jobs_idempotency_key_idx" ON "public"."analysis_jobs" USING "btree" ("idempotency_key") WHERE ("idempotency_key" IS NOT NULL);



CREATE INDEX "analysis_jobs_recovery_heartbeat_idx" ON "public"."analysis_jobs" USING "btree" ("status", "heartbeat_at", "created_at") WHERE ("status" = ANY (ARRAY['queued'::"text", 'retrying'::"text", 'processing'::"text", 'extracting'::"text", 'validating'::"text"]));



CREATE INDEX "analysis_jobs_status_retry_idx" ON "public"."analysis_jobs" USING "btree" ("status", "next_retry_at");



CREATE INDEX "analysis_jobs_student_created_idx" ON "public"."analysis_jobs" USING "btree" ("student_id", "created_at" DESC);



CREATE INDEX "exam_attempt_answers_attempt_idx" ON "public"."exam_attempt_answers" USING "btree" ("attempt_id");



CREATE INDEX "exam_attempts_paper_idx" ON "public"."exam_attempts" USING "btree" ("paper_id", "created_at" DESC);



CREATE INDEX "exam_attempts_student_idx" ON "public"."exam_attempts" USING "btree" ("student_id", "created_at" DESC);



CREATE INDEX "exam_timetable_grade_date_idx" ON "public"."exam_timetable" USING "btree" ("grade_number", "exam_date", "start_time");



CREATE INDEX "exam_timetable_subject_idx" ON "public"."exam_timetable" USING "btree" ("subject_name");



CREATE INDEX "idx_analysis_jobs_student_status" ON "public"."analysis_jobs" USING "btree" ("student_id", "status");



CREATE INDEX "idx_documents_academic_lookup" ON "public"."documents" USING "btree" ("uploaded_by", "document_type", "academic_year", "grade_id", "subject_id", "assessment_term");



CREATE INDEX "idx_documents_owner_created_at" ON "public"."documents" USING "btree" ("uploaded_by", "created_at" DESC);



CREATE INDEX "idx_documents_owner_fingerprint" ON "public"."documents" USING "btree" ("uploaded_by", "fingerprint");



CREATE INDEX "idx_exam_timetable_grade_date" ON "public"."exam_timetable" USING "btree" ("grade_number", "exam_date", "start_time");



CREATE INDEX "idx_exam_timetable_subject_date" ON "public"."exam_timetable" USING "btree" ("subject_name", "exam_date");



CREATE INDEX "idx_knowledge_chunks_verification" ON "public"."knowledge_chunks" USING "btree" ("verification_status");



CREATE INDEX "idx_knowledge_documents_grade_subject" ON "public"."knowledge_documents" USING "btree" ("grade", "subject_code");



CREATE INDEX "idx_knowledge_documents_verification" ON "public"."knowledge_documents" USING "btree" ("verification_status");



CREATE INDEX "idx_legal_acceptances_accepted_at" ON "public"."legal_acceptances" USING "btree" ("accepted_at");



CREATE INDEX "idx_legal_acceptances_document" ON "public"."legal_acceptances" USING "btree" ("document_type", "document_version");



CREATE INDEX "idx_legal_acceptances_user_id" ON "public"."legal_acceptances" USING "btree" ("user_id");



CREATE INDEX "idx_paper_versions_paper_created" ON "public"."paper_versions" USING "btree" ("paper_id", "created_at" DESC);



CREATE INDEX "idx_papers_lookup" ON "public"."papers" USING "btree" ("subject_id", "grade_id", "year", "exam_type");



CREATE INDEX "idx_papers_sharing_review" ON "public"."papers" USING "btree" ("visibility", "sharing_status", "review_status");



CREATE INDEX "idx_papers_uploaded_by" ON "public"."papers" USING "btree" ("uploaded_by");



CREATE INDEX "idx_papers_uploaded_recent" ON "public"."papers" USING "btree" ("uploaded_by", "created_at" DESC);



CREATE INDEX "idx_questions_practice_filter" ON "public"."questions" USING "btree" ("topic_id", "content_kind", "difficulty");



CREATE INDEX "idx_questions_review_queue" ON "public"."questions" USING "btree" ("status", "origin", "topic_id");



CREATE INDEX "idx_questions_source" ON "public"."questions" USING "btree" ("source_type", "source_year");



CREATE INDEX "idx_student_progress_student_last_attempted" ON "public"."student_progress" USING "btree" ("student_id", "last_attempted" DESC);



CREATE INDEX "idx_student_progress_student_topic" ON "public"."student_progress" USING "btree" ("student_id", "topic_id");



CREATE INDEX "idx_topics_grade_term_subject" ON "public"."topics" USING "btree" ("grade_number", "term_number", "subject_id");



CREATE INDEX "idx_topics_verification_status" ON "public"."topics" USING "btree" ("verification_status");



CREATE INDEX "knowledge_chunks_document_idx" ON "public"."knowledge_chunks" USING "btree" ("document_id");



CREATE INDEX "knowledge_chunks_embedding_hnsw_idx" ON "public"."knowledge_chunks" USING "hnsw" ("embedding" "extensions"."vector_cosine_ops") WHERE ("embedding" IS NOT NULL);



CREATE INDEX "knowledge_chunks_embedding_status_idx" ON "public"."knowledge_chunks" USING "btree" ("embedding_status");



CREATE INDEX "knowledge_chunks_grade_subject_idx" ON "public"."knowledge_chunks" USING "btree" ("grade_id", "subject_id");



CREATE INDEX "knowledge_chunks_topic_idx" ON "public"."knowledge_chunks" USING "btree" ("topic_id");



CREATE UNIQUE INDEX "knowledge_documents_content_hash_uidx" ON "public"."knowledge_documents" USING "btree" ("content_hash") WHERE ("content_hash" IS NOT NULL);



CREATE INDEX "knowledge_documents_grade_idx" ON "public"."knowledge_documents" USING "btree" ("grade_id");



CREATE INDEX "knowledge_documents_status_idx" ON "public"."knowledge_documents" USING "btree" ("status");



CREATE INDEX "knowledge_documents_subject_grade_idx" ON "public"."knowledge_documents" USING "btree" ("subject_code", "grade");



CREATE INDEX "knowledge_documents_subject_idx" ON "public"."knowledge_documents" USING "btree" ("subject_id");



CREATE UNIQUE INDEX "legal_acceptances_user_document_version_uidx" ON "public"."legal_acceptances" USING "btree" ("user_id", "document_type", "document_version");



CREATE UNIQUE INDEX "paper_memos_paper_language_unique" ON "public"."paper_memos" USING "btree" ("paper_id", COALESCE("language", ''::"text"));



CREATE UNIQUE INDEX "paper_memos_paper_language_unique_v2" ON "public"."paper_memos" USING "btree" ("paper_id", "language");



CREATE INDEX "papers_exam_catalog_subject_idx" ON "public"."papers" USING "btree" ("catalog_subject_id", "grade_id", "year" DESC);



CREATE UNIQUE INDEX "papers_exam_catalog_unique" ON "public"."papers" USING "btree" ("catalog_subject_id", "grade_id", "year", "exam_type", COALESCE("session", ''::"text"), COALESCE("paper_number", 0), COALESCE("language", ''::"text")) WHERE ("catalog_subject_id" IS NOT NULL);



CREATE UNIQUE INDEX "papers_exam_source_key_unique" ON "public"."papers" USING "btree" ("source_key") WHERE ("source_key" IS NOT NULL);



CREATE UNIQUE INDEX "question_answers_question_unique" ON "public"."question_answers" USING "btree" ("question_id");



CREATE INDEX "questions_source_idx" ON "public"."questions" USING "btree" ("source_type", "source_year");



CREATE INDEX "questions_source_paper_order_idx" ON "public"."questions" USING "btree" ("source_paper_id", "question_order");



CREATE INDEX "questions_topic_stage_idx" ON "public"."questions" USING "btree" ("topic_id", "learning_stage", "difficulty");



CREATE INDEX "schools_active_idx" ON "public"."schools" USING "btree" ("active");



CREATE INDEX "schools_district_idx" ON "public"."schools" USING "btree" ("district");



CREATE INDEX "schools_emis_idx" ON "public"."schools" USING "btree" ("emis_number");



CREATE UNIQUE INDEX "schools_emis_number_uidx" ON "public"."schools" USING "btree" ("emis_number") WHERE (("emis_number" IS NOT NULL) AND ("emis_number" <> ''::"text"));



CREATE UNIQUE INDEX "schools_emis_number_unique_idx" ON "public"."schools" USING "btree" ("emis_number") WHERE ("emis_number" IS NOT NULL);



CREATE INDEX "schools_grades_idx" ON "public"."schools" USING "gin" ("grades_offered");



CREATE INDEX "schools_mpumalanga_area_idx" ON "public"."schools" USING "btree" ("province", "area");



CREATE INDEX "schools_mpumalanga_district_idx" ON "public"."schools" USING "btree" ("province", "district");



CREATE INDEX "schools_municipality_idx" ON "public"."schools" USING "btree" ("municipality");



CREATE INDEX "schools_name_lower_idx" ON "public"."schools" USING "btree" ("lower"("name"));



CREATE INDEX "schools_name_trgm_idx" ON "public"."schools" USING "gin" ("name" "public"."gin_trgm_ops");



CREATE INDEX "schools_phase_idx" ON "public"."schools" USING "btree" ("phase");



CREATE INDEX "schools_province_district_idx" ON "public"."schools" USING "btree" ("province", "district");



CREATE INDEX "schools_sector_idx" ON "public"."schools" USING "btree" ("sector");



CREATE INDEX "student_subjects_student_id_idx" ON "public"."student_subjects" USING "btree" ("student_id");



CREATE UNIQUE INDEX "student_subjects_student_subject_unique_idx" ON "public"."student_subjects" USING "btree" ("student_id", "subject_id");



CREATE INDEX "student_subjects_subject_id_idx" ON "public"."student_subjects" USING "btree" ("subject_id");



CREATE UNIQUE INDEX "students_auth_user_id_unique" ON "public"."students" USING "btree" ("auth_user_id") WHERE ("auth_user_id" IS NOT NULL);



CREATE UNIQUE INDEX "students_auth_user_id_unique_idx" ON "public"."students" USING "btree" ("auth_user_id") WHERE ("auth_user_id" IS NOT NULL);



CREATE INDEX "subject_aliases_trgm_idx" ON "public"."subject_aliases" USING "gin" ("normalized_alias" "public"."gin_trgm_ops");



CREATE UNIQUE INDEX "uq_documents_owner_fingerprint" ON "public"."documents" USING "btree" ("uploaded_by", "fingerprint") WHERE ("fingerprint" IS NOT NULL);



CREATE UNIQUE INDEX "uq_papers_content_hash" ON "public"."papers" USING "btree" ("content_hash") WHERE ("content_hash" IS NOT NULL);



CREATE UNIQUE INDEX "uq_student_progress_student_topic" ON "public"."student_progress" USING "btree" ("student_id", "topic_id") WHERE ("topic_id" IS NOT NULL);



CREATE OR REPLACE TRIGGER "analysis_job_completed" BEFORE UPDATE ON "public"."analysis_jobs" FOR EACH ROW EXECUTE FUNCTION "public"."set_job_completed"();



CREATE OR REPLACE TRIGGER "analysis_jobs_updated_at" BEFORE UPDATE ON "public"."analysis_jobs" FOR EACH ROW EXECUTE FUNCTION "public"."set_analysis_jobs_updated_at"();



CREATE OR REPLACE TRIGGER "knowledge_chunks_updated_at" BEFORE UPDATE ON "public"."knowledge_chunks" FOR EACH ROW EXECUTE FUNCTION "public"."set_knowledge_updated_at"();



CREATE OR REPLACE TRIGGER "knowledge_documents_updated_at" BEFORE UPDATE ON "public"."knowledge_documents" FOR EACH ROW EXECUTE FUNCTION "public"."set_knowledge_updated_at"();



CREATE OR REPLACE TRIGGER "trg_guard_paper_mutation" BEFORE UPDATE ON "public"."papers" FOR EACH ROW EXECUTE FUNCTION "public"."guard_paper_mutation"();



CREATE OR REPLACE TRIGGER "trg_paper_version_number" BEFORE INSERT ON "public"."paper_versions" FOR EACH ROW EXECUTE FUNCTION "public"."guard_paper_version_insert"();



ALTER TABLE ONLY "public"."analysis_jobs"
    ADD CONSTRAINT "analysis_jobs_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."document_analyses"
    ADD CONSTRAINT "document_analyses_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."document_analyses"
    ADD CONSTRAINT "document_analyses_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_detected_grade_id_fkey" FOREIGN KEY ("detected_grade_id") REFERENCES "public"."grades"("id");



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_detected_subject_id_fkey" FOREIGN KEY ("detected_subject_id") REFERENCES "public"."subjects"("id");



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id");



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id");



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."exam_attempt_answers"
    ADD CONSTRAINT "exam_attempt_answers_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "public"."exam_attempts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."exam_attempt_answers"
    ADD CONSTRAINT "exam_attempt_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."exam_attempts"
    ADD CONSTRAINT "exam_attempts_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "public"."papers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."exam_attempts"
    ADD CONSTRAINT "exam_attempts_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."knowledge_chunks"
    ADD CONSTRAINT "knowledge_chunks_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "public"."knowledge_documents"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."knowledge_chunks"
    ADD CONSTRAINT "knowledge_chunks_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."knowledge_chunks"
    ADD CONSTRAINT "knowledge_chunks_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects_catalog"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."knowledge_chunks"
    ADD CONSTRAINT "knowledge_chunks_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."knowledge_documents"
    ADD CONSTRAINT "knowledge_documents_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."knowledge_documents"
    ADD CONSTRAINT "knowledge_documents_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects_catalog"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."legal_acceptances"
    ADD CONSTRAINT "legal_acceptances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."paper_memos"
    ADD CONSTRAINT "paper_memos_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "public"."papers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."paper_versions"
    ADD CONSTRAINT "paper_versions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."paper_versions"
    ADD CONSTRAINT "paper_versions_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "public"."papers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."papers"
    ADD CONSTRAINT "papers_catalog_subject_id_fkey" FOREIGN KEY ("catalog_subject_id") REFERENCES "public"."subjects_catalog"("id");



ALTER TABLE ONLY "public"."papers"
    ADD CONSTRAINT "papers_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id");



ALTER TABLE ONLY "public"."papers"
    ADD CONSTRAINT "papers_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects_catalog"("id");



ALTER TABLE ONLY "public"."papers"
    ADD CONSTRAINT "papers_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."papers"
    ADD CONSTRAINT "papers_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."question_answers"
    ADD CONSTRAINT "question_answers_paper_memo_id_fkey" FOREIGN KEY ("paper_memo_id") REFERENCES "public"."paper_memos"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."question_answers"
    ADD CONSTRAINT "question_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."question_options"
    ADD CONSTRAINT "question_options_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."questions"
    ADD CONSTRAINT "questions_source_paper_id_fkey" FOREIGN KEY ("source_paper_id") REFERENCES "public"."papers"("id");



ALTER TABLE ONLY "public"."questions"
    ADD CONSTRAINT "questions_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."quiz_answers"
    ADD CONSTRAINT "quiz_answers_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "public"."quiz_attempts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."quiz_answers"
    ADD CONSTRAINT "quiz_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."quiz_attempts"
    ADD CONSTRAINT "quiz_attempts_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."quiz_attempts"
    ADD CONSTRAINT "quiz_attempts_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."student_identity_photos"
    ADD CONSTRAINT "student_identity_photos_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."student_profile_media"
    ADD CONSTRAINT "student_profile_media_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."student_subjects"
    ADD CONSTRAINT "student_subjects_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."student_subjects"
    ADD CONSTRAINT "student_subjects_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects_catalog"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."students"
    ADD CONSTRAINT "students_auth_user_id_fkey" FOREIGN KEY ("auth_user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."students"
    ADD CONSTRAINT "students_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."students"
    ADD CONSTRAINT "students_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."subject_aliases"
    ADD CONSTRAINT "subject_aliases_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects_catalog"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."subjects_catalog"
    ADD CONSTRAINT "subjects_catalog_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."topics"
    ADD CONSTRAINT "topics_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects_catalog"("id") ON DELETE CASCADE;



CREATE POLICY "Anyone can view active schools" ON "public"."schools" FOR SELECT USING (("active" = true));



CREATE POLICY "Anyone can view exam timetable" ON "public"."exam_timetable" FOR SELECT USING (true);



CREATE POLICY "Authenticated users can read ai knowledge" ON "public"."ai_knowledge_base" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read approved paper memos" ON "public"."paper_memos" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."papers" "p"
  WHERE (("p"."id" = "paper_memos"."paper_id") AND ("p"."visibility" = 'fundza'::"text") AND ("p"."sharing_status" = 'approved'::"text") AND ("p"."review_status" = 'verified'::"text")))));



CREATE POLICY "Authenticated users can read grades" ON "public"."grades" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read knowledge chunks" ON "public"."knowledge_chunks" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read knowledge documents" ON "public"."knowledge_documents" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read question answers" ON "public"."question_answers" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read question options" ON "public"."question_options" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read questions" ON "public"."questions" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read schools" ON "public"."schools" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read subject aliases" ON "public"."subject_aliases" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read subjects_catalog" ON "public"."subjects_catalog" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Authenticated users can read topics" ON "public"."topics" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Legal documents are publicly readable" ON "public"."legal_documents" FOR SELECT TO "authenticated", "anon" USING (("required" = true));



CREATE POLICY "Students can create their analysis jobs" ON "public"."analysis_jobs" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "analysis_jobs"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Students can create their identity photos" ON "public"."student_identity_photos" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "student_identity_photos"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Students can create their profile media" ON "public"."student_profile_media" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "student_profile_media"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Students can delete their profile media" ON "public"."student_profile_media" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "student_profile_media"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Students can read own exam attempt answers" ON "public"."exam_attempt_answers" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."exam_attempts" "a"
  WHERE (("a"."id" = "exam_attempt_answers"."attempt_id") AND ("a"."student_id" = "public"."current_student_id"())))));



CREATE POLICY "Students can read own exam attempts" ON "public"."exam_attempts" FOR SELECT TO "authenticated" USING (("student_id" = "public"."current_student_id"()));



CREATE POLICY "Students can read their analysis jobs" ON "public"."analysis_jobs" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "analysis_jobs"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Students can update their analysis jobs" ON "public"."analysis_jobs" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "analysis_jobs"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid")))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "analysis_jobs"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Students can update their identity photos" ON "public"."student_identity_photos" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "student_identity_photos"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid")))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "student_identity_photos"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Students can update their profile media" ON "public"."student_profile_media" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "student_profile_media"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid")))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "student_profile_media"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Students can view their identity photos" ON "public"."student_identity_photos" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "student_identity_photos"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Students can view their profile media" ON "public"."student_profile_media" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."students" "s"
  WHERE (("s"."id" = "student_profile_media"."student_id") AND ("s"."auth_user_id" = ( SELECT "auth"."uid"() AS "uid"))))));



CREATE POLICY "Users can view their own legal acceptances" ON "public"."legal_acceptances" FOR SELECT TO "authenticated" USING (("auth"."uid"() = "user_id"));



CREATE POLICY "Users cannot delete legal acceptances" ON "public"."legal_acceptances" FOR DELETE TO "authenticated" USING (false);



CREATE POLICY "Users cannot update legal acceptances" ON "public"."legal_acceptances" FOR UPDATE TO "authenticated" USING (false) WITH CHECK (false);



CREATE POLICY "Users own their document analyses" ON "public"."document_analyses" TO "authenticated" USING (("student_id" = "public"."current_student_id"())) WITH CHECK (("student_id" = "public"."current_student_id"()));



CREATE POLICY "Users own their documents" ON "public"."documents" TO "authenticated" USING (("student_id" = "public"."current_student_id"())) WITH CHECK (("student_id" = "public"."current_student_id"()));



CREATE POLICY "Users own their exams" ON "public"."exams" TO "authenticated" USING (("student_id" = "public"."current_student_id"())) WITH CHECK (("student_id" = "public"."current_student_id"()));



CREATE POLICY "Users own their jobs" ON "public"."analysis_jobs" TO "authenticated" USING (("student_id" = "public"."current_student_id"())) WITH CHECK (("student_id" = "public"."current_student_id"()));



CREATE POLICY "Users own their progress" ON "public"."student_progress" TO "authenticated" USING (("student_id" = "public"."current_student_id"())) WITH CHECK (("student_id" = "public"."current_student_id"()));



CREATE POLICY "Users own their quiz answers" ON "public"."quiz_answers" TO "authenticated" USING (("attempt_id" IN ( SELECT "qa"."id"
   FROM "public"."quiz_attempts" "qa"
  WHERE ("qa"."student_id" = "public"."current_student_id"())))) WITH CHECK (("attempt_id" IN ( SELECT "qa"."id"
   FROM "public"."quiz_attempts" "qa"
  WHERE ("qa"."student_id" = "public"."current_student_id"()))));



CREATE POLICY "Users own their quiz attempts" ON "public"."quiz_attempts" TO "authenticated" USING (("student_id" = "public"."current_student_id"())) WITH CHECK (("student_id" = "public"."current_student_id"()));



CREATE POLICY "Users own their student profile" ON "public"."students" TO "authenticated" USING (("auth_user_id" = "auth"."uid"())) WITH CHECK (("auth_user_id" = "auth"."uid"()));



CREATE POLICY "Users own their study sessions" ON "public"."study_sessions" TO "authenticated" USING (("student_id" = "public"."current_student_id"())) WITH CHECK (("student_id" = "public"."current_student_id"()));



CREATE POLICY "Users own their subjects" ON "public"."student_subjects" TO "authenticated" USING (("student_id" = "public"."current_student_id"())) WITH CHECK (("student_id" = "public"."current_student_id"()));



ALTER TABLE "public"."ai_knowledge_base" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."analysis_jobs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."document_analyses" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."documents" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."education_districts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "education_districts_select_public" ON "public"."education_districts" FOR SELECT TO "authenticated", "anon" USING (true);



ALTER TABLE "public"."exam_attempt_answers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."exam_attempts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."exam_timetable" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."exams" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."grades" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."knowledge_chunks" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "knowledge_chunks_authenticated_read" ON "public"."knowledge_chunks" FOR SELECT TO "authenticated" USING (true);



ALTER TABLE "public"."knowledge_documents" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "knowledge_documents_authenticated_read" ON "public"."knowledge_documents" FOR SELECT TO "authenticated" USING (true);



ALTER TABLE "public"."legal_acceptances" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."legal_documents" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."paper_memos" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."paper_versions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "paper_versions_owner_insert" ON "public"."paper_versions" FOR INSERT TO "authenticated" WITH CHECK ((("created_by" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."papers" "p"
  WHERE (("p"."id" = "paper_versions"."paper_id") AND ("p"."uploaded_by" = "auth"."uid"()) AND ("p"."is_immutable" = false) AND ("p"."review_status" <> ALL (ARRAY['verified'::"text", 'rejected'::"text"])) AND ("p"."sharing_status" <> 'approved'::"text") AND ("p"."visibility" <> 'fundza'::"text"))))));



CREATE POLICY "paper_versions_owner_select" ON "public"."paper_versions" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."papers" "p"
  WHERE (("p"."id" = "paper_versions"."paper_id") AND ("p"."uploaded_by" = "auth"."uid"())))));



ALTER TABLE "public"."papers" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "papers_insert_own" ON "public"."papers" FOR INSERT TO "authenticated" WITH CHECK (("uploaded_by" = "auth"."uid"()));



CREATE POLICY "papers_select_own_or_approved" ON "public"."papers" FOR SELECT TO "authenticated" USING ((("uploaded_by" = "auth"."uid"()) OR (("visibility" = 'fundza'::"text") AND ("sharing_status" = 'approved'::"text") AND ("review_status" = 'verified'::"text"))));



CREATE POLICY "papers_update_own_submission" ON "public"."papers" FOR UPDATE TO "authenticated" USING ((("uploaded_by" = "auth"."uid"()) AND ("sharing_status" = ANY (ARRAY['private'::"text", 'submitted'::"text"])))) WITH CHECK (("uploaded_by" = "auth"."uid"()));



ALTER TABLE "public"."question_answers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."question_options" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."questions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."quiz_answers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."quiz_attempts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."schools" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."student_identity_photos" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."student_profile_media" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."student_progress" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."student_subjects" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."students" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."study_sessions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."subject_aliases" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."subjects" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."subjects_catalog" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."topics" ENABLE ROW LEVEL SECURITY;




ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";






ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."analysis_jobs";



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";
















































GRANT ALL ON FUNCTION "public"."gtrgm_in"("cstring") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_in"("cstring") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_in"("cstring") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_in"("cstring") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_out"("public"."gtrgm") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_out"("public"."gtrgm") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_out"("public"."gtrgm") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_out"("public"."gtrgm") TO "service_role";































































































































































































































































































































































































































































REVOKE ALL ON FUNCTION "public"."current_student_id"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."current_student_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."current_student_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."current_student_id"() TO "service_role";



GRANT ALL ON TABLE "public"."papers" TO "anon";
GRANT ALL ON TABLE "public"."papers" TO "authenticated";
GRANT ALL ON TABLE "public"."papers" TO "service_role";



GRANT ALL ON FUNCTION "public"."get_recent_paper_uploads"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_recent_paper_uploads"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_recent_paper_uploads"() TO "service_role";



GRANT ALL ON FUNCTION "public"."gin_extract_query_trgm"("text", "internal", smallint, "internal", "internal", "internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gin_extract_query_trgm"("text", "internal", smallint, "internal", "internal", "internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gin_extract_query_trgm"("text", "internal", smallint, "internal", "internal", "internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gin_extract_query_trgm"("text", "internal", smallint, "internal", "internal", "internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gin_extract_value_trgm"("text", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gin_extract_value_trgm"("text", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gin_extract_value_trgm"("text", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gin_extract_value_trgm"("text", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gin_trgm_consistent"("internal", smallint, "text", integer, "internal", "internal", "internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gin_trgm_consistent"("internal", smallint, "text", integer, "internal", "internal", "internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gin_trgm_consistent"("internal", smallint, "text", integer, "internal", "internal", "internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gin_trgm_consistent"("internal", smallint, "text", integer, "internal", "internal", "internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gin_trgm_triconsistent"("internal", smallint, "text", integer, "internal", "internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gin_trgm_triconsistent"("internal", smallint, "text", integer, "internal", "internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gin_trgm_triconsistent"("internal", smallint, "text", integer, "internal", "internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gin_trgm_triconsistent"("internal", smallint, "text", integer, "internal", "internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_compress"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_compress"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_compress"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_compress"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_consistent"("internal", "text", smallint, "oid", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_consistent"("internal", "text", smallint, "oid", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_consistent"("internal", "text", smallint, "oid", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_consistent"("internal", "text", smallint, "oid", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_decompress"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_decompress"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_decompress"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_decompress"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_distance"("internal", "text", smallint, "oid", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_distance"("internal", "text", smallint, "oid", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_distance"("internal", "text", smallint, "oid", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_distance"("internal", "text", smallint, "oid", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_options"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_options"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_options"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_options"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_penalty"("internal", "internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_penalty"("internal", "internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_penalty"("internal", "internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_penalty"("internal", "internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_picksplit"("internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_picksplit"("internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_picksplit"("internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_picksplit"("internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_same"("public"."gtrgm", "public"."gtrgm", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_same"("public"."gtrgm", "public"."gtrgm", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_same"("public"."gtrgm", "public"."gtrgm", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_same"("public"."gtrgm", "public"."gtrgm", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_union"("internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_union"("internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_union"("internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_union"("internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."guard_paper_mutation"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_paper_mutation"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_paper_mutation"() TO "service_role";



GRANT ALL ON FUNCTION "public"."guard_paper_version_insert"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_paper_version_insert"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_paper_version_insert"() TO "service_role";






REVOKE ALL ON FUNCTION "public"."replace_mp_school_catalog"("p" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."replace_mp_school_catalog"("p" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."replace_mp_school_catalog"("p" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."replace_mp_school_catalog"("p" "jsonb") TO "service_role";



GRANT ALL ON TABLE "public"."schools" TO "anon";
GRANT ALL ON TABLE "public"."schools" TO "authenticated";
GRANT ALL ON TABLE "public"."schools" TO "service_role";



GRANT ALL ON FUNCTION "public"."search_schools"("search_term" "text", "selected_grade" integer, "result_limit" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."search_schools"("search_term" "text", "selected_grade" integer, "result_limit" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."search_schools"("search_term" "text", "selected_grade" integer, "result_limit" integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."set_analysis_jobs_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_analysis_jobs_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_analysis_jobs_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_job_completed"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_job_completed"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_job_completed"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_knowledge_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_knowledge_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_knowledge_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_limit"(real) TO "postgres";
GRANT ALL ON FUNCTION "public"."set_limit"(real) TO "anon";
GRANT ALL ON FUNCTION "public"."set_limit"(real) TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_limit"(real) TO "service_role";



GRANT ALL ON FUNCTION "public"."show_limit"() TO "postgres";
GRANT ALL ON FUNCTION "public"."show_limit"() TO "anon";
GRANT ALL ON FUNCTION "public"."show_limit"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."show_limit"() TO "service_role";



GRANT ALL ON FUNCTION "public"."show_trgm"("text") TO "postgres";
GRANT ALL ON FUNCTION "public"."show_trgm"("text") TO "anon";
GRANT ALL ON FUNCTION "public"."show_trgm"("text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."show_trgm"("text") TO "service_role";



GRANT ALL ON FUNCTION "public"."similarity"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."similarity"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."similarity"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."similarity"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."similarity_dist"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."similarity_dist"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."similarity_dist"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."similarity_dist"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."similarity_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."similarity_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."similarity_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."similarity_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity_commutator_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_commutator_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_commutator_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_commutator_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_commutator_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_commutator_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_commutator_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_commutator_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity_commutator_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity_commutator_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity_commutator_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity_commutator_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity_dist_commutator_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_commutator_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_commutator_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_commutator_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity_dist_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity_op"("text", "text") TO "service_role";






























GRANT ALL ON TABLE "public"."ai_knowledge_base" TO "anon";
GRANT ALL ON TABLE "public"."ai_knowledge_base" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_knowledge_base" TO "service_role";



GRANT ALL ON TABLE "public"."analysis_jobs" TO "anon";
GRANT ALL ON TABLE "public"."analysis_jobs" TO "authenticated";
GRANT ALL ON TABLE "public"."analysis_jobs" TO "service_role";



GRANT ALL ON TABLE "public"."document_analyses" TO "anon";
GRANT ALL ON TABLE "public"."document_analyses" TO "authenticated";
GRANT ALL ON TABLE "public"."document_analyses" TO "service_role";



GRANT ALL ON TABLE "public"."documents" TO "anon";
GRANT ALL ON TABLE "public"."documents" TO "authenticated";
GRANT ALL ON TABLE "public"."documents" TO "service_role";



GRANT ALL ON TABLE "public"."education_districts" TO "anon";
GRANT ALL ON TABLE "public"."education_districts" TO "authenticated";
GRANT ALL ON TABLE "public"."education_districts" TO "service_role";



GRANT ALL ON TABLE "public"."ehlanzeni_secondary_schools" TO "anon";
GRANT ALL ON TABLE "public"."ehlanzeni_secondary_schools" TO "authenticated";
GRANT ALL ON TABLE "public"."ehlanzeni_secondary_schools" TO "service_role";



GRANT ALL ON TABLE "public"."exam_attempt_answers" TO "anon";
GRANT ALL ON TABLE "public"."exam_attempt_answers" TO "authenticated";
GRANT ALL ON TABLE "public"."exam_attempt_answers" TO "service_role";



GRANT ALL ON TABLE "public"."exam_attempts" TO "anon";
GRANT ALL ON TABLE "public"."exam_attempts" TO "authenticated";
GRANT ALL ON TABLE "public"."exam_attempts" TO "service_role";



GRANT ALL ON TABLE "public"."exam_timetable" TO "anon";
GRANT ALL ON TABLE "public"."exam_timetable" TO "authenticated";
GRANT ALL ON TABLE "public"."exam_timetable" TO "service_role";



GRANT ALL ON TABLE "public"."exams" TO "anon";
GRANT ALL ON TABLE "public"."exams" TO "authenticated";
GRANT ALL ON TABLE "public"."exams" TO "service_role";



GRANT ALL ON TABLE "public"."grades" TO "anon";
GRANT ALL ON TABLE "public"."grades" TO "authenticated";
GRANT ALL ON TABLE "public"."grades" TO "service_role";



GRANT ALL ON TABLE "public"."knowledge_chunks" TO "anon";
GRANT ALL ON TABLE "public"."knowledge_chunks" TO "authenticated";
GRANT ALL ON TABLE "public"."knowledge_chunks" TO "service_role";



GRANT ALL ON TABLE "public"."knowledge_documents" TO "anon";
GRANT ALL ON TABLE "public"."knowledge_documents" TO "authenticated";
GRANT ALL ON TABLE "public"."knowledge_documents" TO "service_role";



GRANT ALL ON TABLE "public"."legal_acceptances" TO "anon";
GRANT ALL ON TABLE "public"."legal_acceptances" TO "authenticated";
GRANT ALL ON TABLE "public"."legal_acceptances" TO "service_role";



GRANT ALL ON TABLE "public"."legal_documents" TO "anon";
GRANT ALL ON TABLE "public"."legal_documents" TO "authenticated";
GRANT ALL ON TABLE "public"."legal_documents" TO "service_role";



GRANT ALL ON TABLE "public"."paper_memos" TO "anon";
GRANT ALL ON TABLE "public"."paper_memos" TO "authenticated";
GRANT ALL ON TABLE "public"."paper_memos" TO "service_role";



GRANT ALL ON TABLE "public"."paper_versions" TO "anon";
GRANT ALL ON TABLE "public"."paper_versions" TO "authenticated";
GRANT ALL ON TABLE "public"."paper_versions" TO "service_role";



GRANT ALL ON TABLE "public"."question_answers" TO "anon";
GRANT ALL ON TABLE "public"."question_answers" TO "authenticated";
GRANT ALL ON TABLE "public"."question_answers" TO "service_role";



GRANT ALL ON TABLE "public"."question_options" TO "anon";
GRANT ALL ON TABLE "public"."question_options" TO "authenticated";
GRANT ALL ON TABLE "public"."question_options" TO "service_role";



GRANT ALL ON TABLE "public"."questions" TO "anon";
GRANT ALL ON TABLE "public"."questions" TO "authenticated";
GRANT ALL ON TABLE "public"."questions" TO "service_role";



GRANT ALL ON TABLE "public"."quiz_answers" TO "anon";
GRANT ALL ON TABLE "public"."quiz_answers" TO "authenticated";
GRANT ALL ON TABLE "public"."quiz_answers" TO "service_role";



GRANT ALL ON TABLE "public"."quiz_attempts" TO "anon";
GRANT ALL ON TABLE "public"."quiz_attempts" TO "authenticated";
GRANT ALL ON TABLE "public"."quiz_attempts" TO "service_role";



GRANT ALL ON TABLE "public"."student_identity_photos" TO "anon";
GRANT ALL ON TABLE "public"."student_identity_photos" TO "authenticated";
GRANT ALL ON TABLE "public"."student_identity_photos" TO "service_role";



GRANT ALL ON TABLE "public"."student_profile_media" TO "anon";
GRANT ALL ON TABLE "public"."student_profile_media" TO "authenticated";
GRANT ALL ON TABLE "public"."student_profile_media" TO "service_role";



GRANT ALL ON TABLE "public"."student_progress" TO "anon";
GRANT ALL ON TABLE "public"."student_progress" TO "authenticated";
GRANT ALL ON TABLE "public"."student_progress" TO "service_role";



GRANT ALL ON TABLE "public"."student_subjects" TO "anon";
GRANT ALL ON TABLE "public"."student_subjects" TO "authenticated";
GRANT ALL ON TABLE "public"."student_subjects" TO "service_role";



GRANT ALL ON TABLE "public"."students" TO "anon";
GRANT ALL ON TABLE "public"."students" TO "authenticated";
GRANT ALL ON TABLE "public"."students" TO "service_role";



GRANT ALL ON TABLE "public"."study_sessions" TO "anon";
GRANT ALL ON TABLE "public"."study_sessions" TO "authenticated";
GRANT ALL ON TABLE "public"."study_sessions" TO "service_role";



GRANT ALL ON TABLE "public"."subject_aliases" TO "anon";
GRANT ALL ON TABLE "public"."subject_aliases" TO "authenticated";
GRANT ALL ON TABLE "public"."subject_aliases" TO "service_role";



GRANT ALL ON TABLE "public"."subjects" TO "anon";
GRANT ALL ON TABLE "public"."subjects" TO "authenticated";
GRANT ALL ON TABLE "public"."subjects" TO "service_role";



GRANT ALL ON TABLE "public"."subjects_catalog" TO "anon";
GRANT ALL ON TABLE "public"."subjects_catalog" TO "authenticated";
GRANT ALL ON TABLE "public"."subjects_catalog" TO "service_role";



GRANT ALL ON TABLE "public"."topics" TO "anon";
GRANT ALL ON TABLE "public"."topics" TO "authenticated";
GRANT ALL ON TABLE "public"."topics" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";































