import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Mail,
  MapPin,
  Phone,
  ShieldCheck
} from 'lucide-react';
import SiteLayout from '../components/SiteLayout';
import { withBase } from '../security/paths';
import { isValidEmail, isValidPhone } from '../security/security';
import { createPqrsSubmissionInFirestore } from '../security/firestoreForms';
import { createPqrsSubmissionInSupabase } from '../security/supabaseForms';
import { isSupabaseConfigured } from '../lib/supabase';
import { getMediaData, getOrgData, getPqrsData } from '../security/vault';

export default function PqrsPage() {
  const org = getOrgData();
  const media = getMediaData();
  const pqrsVault = getPqrsData();
  const pqrsTypes = pqrsVault.types;
  const relatedAreas = pqrsVault.areas;
  // PQRS Form State
  const [pqrsType, setPqrsType] = useState(pqrsTypes[0]);
  const [area, setArea] = useState(relatedAreas[0]);
  const [fullName, setFullName] = useState('');
  const [documentNumber, setDocumentNumber] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRecord, setSubmittedRecord] = useState<{
    radicado: string;
    pqrsType: string;
    fullName: string;
    email: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    if (
      !fullName.trim() ||
      !email.trim() ||
      !phone.trim() ||
      !subject.trim() ||
      !message.trim()
    ) {
      setFormError('Por favor complete todos los campos obligatorios marcados con asterisco (*).');
      return;
    }

    if (!isValidEmail(email)) {
      setFormError('Por favor ingrese un correo electrónico válido.');
      return;
    }

    if (!isValidPhone(phone)) {
      setFormError('Por favor ingrese un número de teléfono válido.');
      return;
    }

    if (!acceptedPolicy) {
      setFormError(
        'Debe aceptar la Política de Privacidad y Tratamiento de Datos Personales para radicar su solicitud.'
      );
      return;
    }

    setFormError('');
    setSubmitting(true);
    try {
      const savedName = fullName.trim();
      const savedEmail = email.trim();
      const savedType = pqrsType;
      const payload = {
        pqrsType: savedType,
        area,
        fullName: savedName,
        documentNumber: documentNumber.trim(),
        email: savedEmail,
        phone: phone.trim(),
        subject: subject.trim(),
        message: message.trim(),
      };
      const result = isSupabaseConfigured
        ? await createPqrsSubmissionInSupabase(payload)
        : await createPqrsSubmissionInFirestore(payload);
      setSubmittedRecord({
        radicado: result.radicado,
        pqrsType: savedType,
        fullName: savedName,
        email: savedEmail,
      });
    } catch {
      setFormError(
        'No fue posible radicar tu solicitud en este momento. Intenta nuevamente en unos segundos.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetForm = () => {
    setPqrsType(pqrsTypes[0]);
    setArea(relatedAreas[0]);
    setFullName('');
    setDocumentNumber('');
    setEmail('');
    setPhone('');
    setSubject('');
    setMessage('');
    setAcceptedPolicy(false);
    setFormError('');
    setSubmittedRecord(null);
  };

  return (
    <SiteLayout>
      <main className="w-full flex-1 bg-surface-secondary">
        {/* Institutional Hero Header */}
        <section className="relative overflow-hidden w-full bg-surface border-b border-border-subtle">
          <img
            src={withBase(media.patternBg)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none hidden sm:block absolute right-0 top-1/2 -translate-y-1/2 h-[125%] w-auto max-w-none object-contain -scale-x-100 opacity-[0.18] mix-blend-multiply"
          />
          <div className="relative z-10 max-w-6xl mx-auto px-5 sm:px-8 py-9 sm:py-16">
            <div className="max-w-3xl">
              <h1 className="text-[1.625rem] leading-[1.18] sm:text-4xl lg:text-[2.75rem] font-extrabold text-brand-dark tracking-tight text-balance">
                Sistema de{' '}
                <span className="text-brand underline decoration-brand decoration-[3px] sm:decoration-4 underline-offset-4">
                  PQRS
                </span>
              </h1>
              <div
                aria-hidden="true"
                className="w-12 sm:w-16 h-1 rounded-full bg-brand-gradient mt-3 sm:mt-4"
              />
              <p className="text-[15px] sm:text-base lg:text-[1.0625rem] text-ink-muted mt-3.5 sm:mt-4 leading-relaxed max-w-2xl">
                Radica tus peticiones, quejas, reclamos, sugerencias o felicitaciones de forma
                formal a través de nuestros canales oficiales.
              </p>
            </div>
          </div>
        </section>

        {/* Section 1: Radicar Solicitud PQRS Form */}
        <section
          id="radicar-solicitud"
          className="scroll-mt-18 sm:scroll-mt-24 max-w-6xl mx-auto px-5 sm:px-8 py-9 sm:py-16"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 lg:gap-10 items-start">
            {/* Main Form Column */}
            <div className="lg:col-span-8 bg-surface rounded-2xl border border-border-subtle p-5 sm:p-9">
              {submittedRecord ? (
                <div className="py-6 sm:py-8 space-y-5 text-center">
                  <div className="w-12 h-12 rounded-xl bg-surface-secondary border border-border-subtle text-brand flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-brand uppercase tracking-wider tabular-nums">
                      Referencia: {submittedRecord.radicado}
                    </p>
                    <h2 className="text-xl sm:text-2xl font-bold text-brand-dark mt-1.5">
                      Solicitud PQRS radicada correctamente
                    </h2>
                    <p className="text-sm sm:text-base text-ink-muted mt-2.5 leading-relaxed max-w-xl mx-auto">
                      Gracias,{' '}
                      <strong className="font-semibold text-ink">
                        {submittedRecord.fullName}
                      </strong>
                      . Hemos enviado tu{' '}
                      <strong className="font-semibold text-ink">
                        {submittedRecord.pqrsType}
                      </strong>{' '}
                      al equipo de atención de La Fundación ULEP. Recibirás respuesta en el correo{' '}
                      <span className="font-medium text-brand break-all">{submittedRecord.email}</span>{' '}
                      dentro de los términos legales vigentes.
                    </p>
                  </div>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleResetForm}
                      className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-on-brand text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Radicar otra solicitud
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5" noValidate>

                  <div className="pb-3.5 sm:pb-4 border-b border-border-subtle flex items-start gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-surface-secondary text-brand border border-border-subtle flex items-center justify-center shrink-0 mt-0.5">
                      <FileText className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div>
                      <h2 className="text-lg sm:text-2xl font-extrabold text-brand-dark tracking-tight">
                        Radicar Solicitud PQRS
                      </h2>
                      <p className="text-xs sm:text-sm text-ink-muted mt-1">
                        Diligencia los datos a continuación. Los campos marcados con asterisco (*)
                        son obligatorios.
                      </p>
                    </div>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                    >
                      {formError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="pqrsType"
                        className="block text-xs font-semibold text-ink mb-1.5"
                      >
                        Tipo de solicitud <span className="text-brand font-bold">*</span>
                      </label>
                      <select
                        id="pqrsType"
                        name="tipo_pqrs"
                        value={pqrsType}
                        onChange={(e) => setPqrsType(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                      >
                        {pqrsTypes.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="relatedArea"
                        className="block text-xs font-semibold text-ink mb-1.5"
                      >
                        Área relacionada <span className="text-brand font-bold">*</span>
                      </label>
                      <select
                        id="relatedArea"
                        name="area_relacionada"
                        value={area}
                        onChange={(e) => setArea(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                      >
                        {relatedAreas.map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="pqrsFullName"
                        className="block text-xs font-semibold text-ink mb-1.5"
                      >
                        Nombre completo <span className="text-brand font-bold">*</span>
                      </label>
                      <input
                        id="pqrsFullName"
                        name="nombre_completo"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Nombres y apellidos"
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="pqrsDocument"
                        className="block text-xs font-semibold text-ink mb-1.5"
                      >
                        Número de documento (opcional)
                      </label>
                      <input
                        id="pqrsDocument"
                        name="documento"
                        type="text"
                        value={documentNumber}
                        onChange={(e) => setDocumentNumber(e.target.value)}
                        placeholder="CC / TI / CE / NIT"
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="pqrsEmail"
                        className="block text-xs font-semibold text-ink mb-1.5"
                      >
                        Correo electrónico <span className="text-brand font-bold">*</span>
                      </label>
                      <input
                        id="pqrsEmail"
                        name="correo"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="correo@ejemplo.com"
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="pqrsPhone"
                        className="block text-xs font-semibold text-ink mb-1.5"
                      >
                        Teléfono / WhatsApp <span className="text-brand font-bold">*</span>
                      </label>
                      <input
                        id="pqrsPhone"
                        name="telefono"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder={org.phonePlaceholder}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted tabular-nums focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="pqrsSubject"
                      className="block text-xs font-semibold text-ink mb-1.5"
                    >
                      Asunto de la solicitud <span className="text-brand font-bold">*</span>
                    </label>
                    <input
                      id="pqrsSubject"
                      name="asunto"
                      type="text"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Resumen breve de tu petición, queja, reclamo o sugerencia"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="pqrsMessage"
                      className="block text-xs font-semibold text-ink mb-1.5"
                    >
                      Descripción detallada <span className="text-brand font-bold">*</span>
                    </label>
                    <textarea
                      id="pqrsMessage"
                      name="descripcion"
                      rows={5}
                      required
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Describe los hechos, fechas, programa o solicitud con el mayor detalle posible para brindarte una respuesta oportuna."
                      className="w-full px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 resize-y"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 py-1 text-xs text-ink-muted cursor-pointer">
                    <input
                      type="checkbox"
                      name="autorizacion_datos"
                      value="Sí, autorizo"
                      checked={acceptedPolicy}
                      onChange={(e) => setAcceptedPolicy(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-border-subtle text-brand focus:ring-brand shrink-0"
                    />
                    <span>
                      Autorizo el tratamiento de mis datos personales conforme a la Ley 1581 de
                      2012 y la{' '}
                      <a
                        href={withBase('/politica-privacidad.html')}
                        className="text-brand hover:text-brand-hover hover:underline underline-offset-2 font-medium"
                      >
                        Política de Privacidad y Tratamiento de Datos Personales
                      </a>{' '}
                      de La Fundación ULEP.
                    </span>
                  </label>

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {submitting ? 'Radicando solicitud...' : 'Radicar solicitud'}
                      <ArrowRight className="w-4 h-4 text-on-brand" />
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Institutional Guidance Sidebar */}
            <aside className="lg:col-span-4 space-y-4 sm:space-y-6">
              <div className="bg-surface rounded-2xl border border-border-subtle border-t-2 border-t-brand p-5 sm:p-6 space-y-3.5 sm:space-y-4">
                <div className="flex items-center gap-2.5">
                  <Clock className="w-5 h-5 text-brand shrink-0" />
                  <h3 className="text-base font-bold text-brand-dark">Tiempos de respuesta</h3>
                </div>
                <ul className="space-y-2.5 text-sm text-ink-muted pt-1">
                  <li className="flex justify-between gap-3 border-b border-border-subtle pb-2">
                    <span>Peticiones generales y sugerencias</span>
                    <span className="font-bold text-brand-dark border-b-2 border-brand tabular-nums shrink-0">
                      15 días
                    </span>
                  </li>
                  <li className="flex justify-between gap-3 border-b border-border-subtle pb-2">
                    <span>Solicitud de documentos o información</span>
                    <span className="font-bold text-brand-dark border-b-2 border-brand tabular-nums shrink-0">
                      10 días
                    </span>
                  </li>
                  <li className="flex justify-between gap-3">
                    <span>Consultas y reclamos Habeas Data</span>
                    <span className="font-bold text-brand-dark border-b-2 border-brand tabular-nums shrink-0">
                      10–15 días
                    </span>
                  </li>
                </ul>
              </div>

              <div className="bg-surface rounded-2xl border border-border-subtle border-t-2 border-t-brand p-5 sm:p-6 space-y-3.5 sm:space-y-4">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-brand shrink-0" />
                  <h3 className="text-base font-bold text-brand-dark">Canales oficiales</h3>
                </div>
                <ul className="space-y-3 text-sm text-ink-muted">
                  <li className="flex items-start gap-2.5">
                    <Mail className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-brand-dark">
                        General y voluntariado
                      </p>
                      <a
                        href={`mailto:${org.emailContact}`}
                        className="text-brand hover:text-brand-hover hover:underline break-all"
                      >
                        {org.emailContact}
                      </a>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Mail className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-brand-dark">
                        Donaciones y contabilidad
                      </p>
                      <a
                        href={`mailto:${org.emailAdmin}`}
                        className="text-brand hover:text-brand-hover hover:underline break-all"
                      >
                        {org.emailAdmin}
                      </a>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Mail className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-brand-dark">
                        Datos personales (PQR) y legal
                      </p>
                      <a
                        href={`mailto:${org.emailLegal}`}
                        className="text-brand hover:text-brand-hover hover:underline break-all"
                      >
                        {org.emailLegal}
                      </a>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Phone className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                    <span className="tabular-nums">{org.phoneMain}</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                    <span>{org.addressShort}</span>
                  </li>
                </ul>
              </div>
            </aside>
          </div>
        </section>
      </main>
    </SiteLayout>
  );
}
