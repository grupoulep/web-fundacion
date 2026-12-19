import {
  getSupabaseClient,
  requireVerifiedSupabaseAdmin,
} from '../lib/supabase';
import type {
  EmpresaCreateInput,
  EmpresaSubmissionRecord,
  PqrsCreateInput,
  PqrsStatus,
  PqrsSubmissionRecord,
} from './firestoreForms';

export interface CourseEnrollmentCreateInput {
  courseId: string;
  courseName: string;
  courseCategory: string;
  studentName: string;
  studentEmail: string;
  studentPhone: string;
}

interface PqrsRow {
  id: string;
  radicado: string;
  pqrs_type: string;
  area: string;
  full_name: string;
  document_number: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  status: string;
  completed_by: string;
  created_at: string;
  updated_at: string;
}

interface EmpresaRow {
  id: string;
  company_name: string;
  nit: string;
  contact_name: string;
  role: string;
  email: string;
  phone: string;
  request_type: string;
  details: string;
  created_at: string;
}

function clampSingleLine(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function clampMultiline(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .trim()
    .slice(0, maxLen);
}

function generatePqrsRadicado(): string {
  const year = new Date().getFullYear();
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return `PQRS-${year}-${suffix}`;
}

function mapRowToPqrs(row: PqrsRow): PqrsSubmissionRecord {
  const createdIso = row.created_at || new Date().toISOString();
  const parsedMs = Date.parse(createdIso);
  const status: PqrsStatus = row.status === 'HECHO' ? 'HECHO' : 'PENDIENTE';
  return {
    id: String(row.id),
    radicado: String(row.radicado ?? ''),
    pqrsType: String(row.pqrs_type ?? ''),
    area: String(row.area ?? ''),
    fullName: String(row.full_name ?? ''),
    documentNumber: String(row.document_number ?? ''),
    email: String(row.email ?? ''),
    phone: String(row.phone ?? ''),
    subject: String(row.subject ?? ''),
    message: String(row.message ?? ''),
    status,
    completedBy: String(row.completed_by ?? ''),
    createdAt: createdIso,
    updatedAt: row.updated_at || createdIso,
    createdAtMs: Number.isNaN(parsedMs) ? Date.now() : parsedMs,
  };
}

function mapRowToEmpresa(row: EmpresaRow): EmpresaSubmissionRecord {
  const createdIso = row.created_at || new Date().toISOString();
  const parsedMs = Date.parse(createdIso);
  return {
    id: String(row.id),
    companyName: String(row.company_name ?? ''),
    nit: String(row.nit ?? ''),
    contactName: String(row.contact_name ?? ''),
    role: String(row.role ?? ''),
    email: String(row.email ?? ''),
    phone: String(row.phone ?? ''),
    requestType: String(row.request_type ?? ''),
    details: String(row.details ?? ''),
    createdAt: createdIso,
    createdAtMs: Number.isNaN(parsedMs) ? Date.now() : parsedMs,
  };
}

export async function createPqrsSubmissionInSupabase(
  input: PqrsCreateInput
): Promise<{ id: string; radicado: string }> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase no está configurado.');

  const radicado = clampSingleLine(generatePqrsRadicado(), 40);
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const { error } = await client.from('pqrs_submissions').insert({
    id,
    radicado,
    pqrs_type: clampSingleLine(input.pqrsType, 80),
    area: clampSingleLine(input.area, 100),
    full_name: clampSingleLine(input.fullName, 140),
    document_number: clampSingleLine(input.documentNumber ?? '', 40),
    email: clampSingleLine(input.email, 160),
    phone: clampSingleLine(input.phone, 40),
    subject: clampSingleLine(input.subject, 200),
    message: clampMultiline(input.message, 2000),
    status: 'PENDIENTE',
    completed_by: '',
  });

  if (error) {
    throw new Error(error.message || 'No se pudo radicar la solicitud PQRS en Supabase.');
  }
  return { id, radicado };
}

export function subscribeAdminPqrsSubmissionsSupabase(
  onData: (records: PqrsSubmissionRecord[]) => void,
  onError?: (friendlyMessage: string) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) {
    onData([]);
    return () => undefined;
  }

  let active = true;
  const load = async () => {
    const { data, error } = await client
      .from('pqrs_submissions')
      .select('*')
      .order('created_at', { ascending: false });
    if (!active) return;
    if (error) {
      onError?.('No se pudieron leer las solicitudes PQRS desde Supabase.');
      return;
    }
    onData(((data ?? []) as PqrsRow[]).map(mapRowToPqrs));
  };

  void load();

  const channel = client
    .channel(`admin-pqrs-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pqrs_submissions' }, () => {
      void load();
    })
    .subscribe();

  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}

export async function updatePqrsStatusInSupabase(
  id: string,
  status: PqrsStatus
): Promise<void> {
  const { client, user } = await requireVerifiedSupabaseAdmin();
  const completedBy =
    status === 'HECHO' ? clampSingleLine(user.email || user.id, 160) : '';

  const { error } = await client
    .from('pqrs_submissions')
    .update({ status, completed_by: completedBy })
    .eq('id', id);

  if (error) {
    throw new Error(error.message || 'No se pudo actualizar el estado del PQRS en Supabase.');
  }
}

export async function deletePqrsSubmissionInSupabase(id: string): Promise<void> {
  const { client } = await requireVerifiedSupabaseAdmin();
  const { error } = await client.from('pqrs_submissions').delete().eq('id', id);
  if (error) {
    throw new Error(error.message || 'No se pudo eliminar la solicitud PQRS en Supabase.');
  }
}

export async function createEmpresaSubmissionInSupabase(
  input: EmpresaCreateInput
): Promise<{ id: string }> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase no está configurado.');

  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const { error } = await client.from('empresa_submissions').insert({
    id,
    company_name: clampSingleLine(input.companyName, 160),
    nit: clampSingleLine(input.nit ?? '', 40),
    contact_name: clampSingleLine(input.contactName, 140),
    role: clampSingleLine(input.role ?? '', 120),
    email: clampSingleLine(input.email, 160),
    phone: clampSingleLine(input.phone, 40),
    request_type: clampSingleLine(input.requestType, 140),
    details: clampMultiline(input.details ?? '', 2000),
  });

  if (error) {
    throw new Error(error.message || 'No se pudo registrar la solicitud empresarial en Supabase.');
  }
  return { id };
}

export function subscribeAdminEmpresaSubmissionsSupabase(
  onData: (records: EmpresaSubmissionRecord[]) => void,
  onError?: (friendlyMessage: string) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) {
    onData([]);
    return () => undefined;
  }

  let active = true;
  const load = async () => {
    const { data, error } = await client
      .from('empresa_submissions')
      .select('*')
      .order('created_at', { ascending: false });
    if (!active) return;
    if (error) {
      onError?.('No se pudieron leer los formularios de empresas desde Supabase.');
      return;
    }
    onData(((data ?? []) as EmpresaRow[]).map(mapRowToEmpresa));
  };

  void load();

  const channel = client
    .channel(`admin-empresa-${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'empresa_submissions' },
      () => {
        void load();
      }
    )
    .subscribe();

  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}

export async function deleteEmpresaSubmissionInSupabase(id: string): Promise<void> {
  const { client } = await requireVerifiedSupabaseAdmin();
  const { error } = await client.from('empresa_submissions').delete().eq('id', id);
  if (error) {
    throw new Error(error.message || 'No se pudo eliminar la solicitud empresarial en Supabase.');
  }
}

export async function createCourseEnrollmentInSupabase(
  input: CourseEnrollmentCreateInput
): Promise<{ id: string }> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase no está configurado.');

  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const { error } = await client.from('course_enrollments').insert({
    id,
    course_id: clampSingleLine(input.courseId, 120),
    course_name: clampSingleLine(input.courseName, 160),
    course_category: clampSingleLine(input.courseCategory, 80),
    student_name: clampSingleLine(input.studentName, 140),
    student_email: clampSingleLine(input.studentEmail, 160),
    student_phone: clampSingleLine(input.studentPhone, 40),
  });

  if (error) {
    throw new Error(error.message || 'No se pudo guardar la inscripción al curso en Supabase.');
  }
  return { id };
}
