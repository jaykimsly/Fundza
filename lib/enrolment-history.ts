import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingSchema } from '@/lib/schema-guard';

export type EnrolmentYear = { academic_year: number; grade: number; source?: string | null };

/**
 * The learner's grade per school year, read with their own (RLS-limited) client. Null when it cannot
 * be read (before migration 20261203130000, or a failed read), so callers fall back to older rules.
 */
export async function loadEnrolmentYears(supabase: SupabaseClient, studentId: string): Promise<EnrolmentYear[] | null> {
  const { data, error } = await supabase.from('enrolments').select('academic_year, grade, source').eq('student_id', studentId);
  if (error) {
    if (!isMissingSchema(error)) console.error('Enrolments read failed', error);
    return null;
  }
  return (data as EnrolmentYear[]) || [];
}
