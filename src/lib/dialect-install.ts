import { supabase } from '@/integrations/supabase/client';
import type { DialectSpec } from '@/lang/dialect/spec';

export function upsertInstalledDialect(dialects: DialectSpec[], spec: DialectSpec): DialectSpec[] {
  return [...dialects.filter((item) => item.meta.slug !== spec.meta.slug), spec];
}

export async function recordDialectInstall(dialectId: string): Promise<number | null> {
  const { data, error } = await supabase.rpc('record_dialect_install', { _dialect_id: dialectId });
  return error || typeof data !== 'number' ? null : data;
}
