import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  GraduationCap,
  Users,
  Briefcase,
  Award,
  Handshake,
  Headphones,
  ShieldCheck,
  Mail,
  Phone,
  Clock,
} from 'lucide-react';
import SiteLayout from '../components/SiteLayout';
import { withBase } from '../security/paths';
import { isValidEmail, isValidPhone } from '../security/security';
import { createEmpresaSubmissionInFirestore } from '../security/firestoreForms';
import { createEmpresaSubmissionInSupabase } from '../security/supabaseForms';
import { isSupabaseConfigured } from '../lib/supabase';
import { getEmpresaData, getOrgData } from '../security/vault';
import { getCurrentVirtualRoute } from '../security/navigation';

const benefitIconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  grad: GraduationCap,
  briefcase: Briefcase,
  users: Users,
  award: Award,
  handshake: Handshake,
  headphones: Headphones,
};

function getInitialRequestType(requestTypes: string[]): string {
  if (typeof window === 'undefined') return requestTypes[0];
  const virtualSearch = getCurrentVirtualRoute().search || window.location.search;
  const param = new URLSearchParams(virtualSearch).get('tipo');
  if (param && requestTypes.includes(param)) {
    return param;
  }
  return requestTypes[0];
}

export default function EmpresaPage() {
  const org = getOrgData();
  const empresaVault = getEmpresaData();
  const requestTypes = empresaVault.requestTypes;
  const agreementBenefits = empresaVault.benefits.map((b) => ({
    ...b,
    icon: benefitIconMap[b.key] || GraduationCap,
  }));
  const activeProjects = empresaVault.projects;
  const institutionalGuarantees = empresaVault.guarantees;

  const [companyName, setCompanyName] = useState('');
  const [nit, setNit] = useState('');
  const [contactName, setContactName] = useState('');
  const [role, setRole] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [requestType, setRequestType] = useState<string>(() =>
    getInitialRequestType(requestTypes)
  );
  const [details, setDetails] = useState('');
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRecord, setSubmittedRecord] = useState<{
    companyName: string;
    requestType: string;
    email: string;
  } | null>(null);

  const scrollToSection = (id: string) => {
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSelectAndScroll = (type: string) => {
    setRequestType(type);
    setSubmittedRecord(null);
    setFormError('');
    scrollToSection('formulario-empresa');
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    if (!companyName.trim() || !contactName.trim() || !email.trim() || !phone.trim()) {
      setFormError('Por favor complete los campos obligatorios marcados con asterisco (*).');
      return;
    }
    if (!isValidEmail(email)) {
      setFormError('Por favor ingrese un correo electrónico corporativo válido.');
      return;
    }
    if (!isValidPhone(phone)) {
      setFormError('Por favor ingrese un número de teléfono válido.');
      return;
    }
    if (!acceptedPolicy) {
      setFormError(
        'Debe aceptar la Política de Privacidad y Tratamiento de Datos Personales para continuar.'
      );
      return;
    }

    setFormError('');
    setSubmitting(true);
    try {
      const savedCompany = companyName.trim();
      const savedType = requestType;
      const savedEmail = email.trim();
      const payload = {
        companyName: savedCompany,
        nit: nit.trim(),
        contactName: contactName.trim(),
        role: role.trim(),
        email: savedEmail,
        phone: phone.trim(),
        requestType: savedType,
        details: details.trim(),
      };
      if (isSupabaseConfigured) {
        await createEmpresaSubmissionInSupabase(payload);
      } else {
        await createEmpresaSubmissionInFirestore(payload);
      }
      setSubmittedRecord({
        companyName: savedCompany,
        requestType: savedType,
        email: savedEmail,
      });
    } catch {
      setFormError(
        'No fue posible enviar la solicitud empresarial en este momento. Intenta nuevamente.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetForm = () => {
    setCompanyName('');
    setNit('');
    setContactName('');
    setRole('');
    setEmail('');
    setPhone('');
    setDetails('');
    setAcceptedPolicy(false);
    setFormError('');
    setSubmittedRecord(null);
  };

  return (
    <SiteLayout>
      <main className="w-full flex-1 bg-surface-secondary">
        {/* Clean Editorial Hero */}
        <section className="w-full bg-surface border-b border-border-subtle">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 pt-9 pb-10 sm:pt-16 sm:pb-16">
            <div className="max-w-3xl">
              <p className="text-[12.5px] sm:text-sm font-semibold text-ink-muted mb-2.5">
                <span className="text-brand">La Fundación ULEP</span>
                <span aria-hidden="true" className="mx-2 text-border-subtle">
                  ·
                </span>
                <span>Portal Empresarial</span>
              </p>

              <h1 className="text-[1.625rem] leading-[1.18] sm:text-4xl lg:text-[2.75rem] font-extrabold text-ink tracking-tight text-balance">
                Alianzas empresariales que{' '}
                <span className="text-brand">impulsan talento</span> y transforman vidas
              </h1>

              <p className="text-[15px] sm:text-base lg:text-[1.0625rem] text-ink-muted mt-3.5 sm:mt-5 leading-relaxed max-w-2xl">
                Únase a la red de empresas aliadas de La Fundación ULEP. Fortalezca su equipo con
                formación especializada, incorpore talento regional y participe en proyectos
                sociales con respaldo legal y certificación oficial.
              </p>

              <div className="mt-7 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-5">
                <button
                  type="button"
                  onClick={() => handleSelectAndScroll('Convenio Marco de Cooperación')}
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-3 rounded-lg bg-brand hover:bg-brand-hover text-on-brand text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                >
                  <span>Unirme al convenio</span>
                  <ArrowRight className="w-4 h-4 text-on-brand" />
                </button>

                <a
                  href="#proyectos"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('proyectos');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-2 py-2 text-sm font-semibold text-ink hover:text-brand transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Explorar proyectos vigentes</span>
                </a>
              </div>

              {/* Quick section navigation */}
              <nav
                aria-label="Secciones del portal empresarial"
                className="mt-8 pt-6 border-t border-border-subtle flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-ink-muted"
              >
                <a
                  href="#beneficios"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('beneficios');
                  }}
                  className="hover:text-brand transition-colors whitespace-nowrap"
                >
                  01. Beneficios
                </a>
                <span aria-hidden="true" className="text-border-subtle">
                  /
                </span>
                <a
                  href="#proyectos"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('proyectos');
                  }}
                  className="hover:text-brand transition-colors whitespace-nowrap"
                >
                  02. Proyectos
                </a>
                <span aria-hidden="true" className="text-border-subtle">
                  /
                </span>
                <a
                  href="#garantias"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('garantias');
                  }}
                  className="hover:text-brand transition-colors whitespace-nowrap"
                >
                  03. Garantías
                </a>
                <span aria-hidden="true" className="text-border-subtle">
                  /
                </span>
                <a
                  href="#formulario-empresa"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('formulario-empresa');
                  }}
                  className="hover:text-brand transition-colors whitespace-nowrap"
                >
                  04. Vinculación
                </a>
              </nav>
            </div>

            {/* Clean Full-Width Institutional Key Facts Strip */}
            <div className="mt-10 sm:mt-14 pt-6 border-t border-border-subtle grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-8">
              <div>
                <p className="text-xs font-semibold text-brand">Vinculación ágil</p>
                <p className="mt-1 text-sm font-bold text-ink">
                  Sin costo de inscripción al convenio marco
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-brand">Formalidad garantizada</p>
                <p className="mt-1 text-sm font-bold text-ink tabular-nums">
                  Entidad legalmente constituida · NIT {org.nit}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-brand">Atención dedicada</p>
                <p className="mt-1 text-sm font-bold text-ink">
                  Respuesta institucional en máximo 2 días hábiles
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 01: Benefits — Clean Asymmetric 2-Column Editorial Index */}
        <section
          id="beneficios"
          className="scroll-mt-18 sm:scroll-mt-24 max-w-7xl mx-auto px-5 sm:px-8 py-10 sm:py-20"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-12 items-start">
            <div className="lg:col-span-4 lg:sticky lg:top-24">
              <p className="text-[12.5px] font-semibold text-brand mb-1.5 tabular-nums">
                01. Ventajas para su organización
              </p>
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl font-extrabold text-ink tracking-tight text-balance">
                Beneficios de ser parte del convenio
              </h2>
              <p className="text-[14.5px] sm:text-base text-ink-muted mt-3 leading-relaxed">
                Herramientas concretas para fortalecer su talento humano, optimizar procesos de
                formación y generar impacto social verificable.
              </p>
              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => handleSelectAndScroll('Convenio Marco de Cooperación')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:text-brand-hover transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Solicitar convenio marco</span>
                  <ArrowRight className="w-4 h-4 text-brand" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-8 bg-surface rounded-2xl border border-border-subtle divide-y sm:divide-y-0 sm:grid sm:grid-cols-2 overflow-hidden">
              {agreementBenefits.map(({ title, description, icon: Icon }, idx) => (
                <div
                  key={title}
                  className={`p-6 sm:p-8 flex flex-col gap-3 ${
                    idx % 2 === 1 ? 'sm:border-l sm:border-border-subtle' : ''
                  } ${idx >= 2 ? 'sm:border-t sm:border-border-subtle' : ''}`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-surface-secondary border border-border-subtle text-brand flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <h3 className="text-base font-bold text-ink leading-snug">{title}</h3>
                  </div>
                  <p className="text-sm text-ink-muted leading-relaxed">{description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Section 02: Active Projects — Visual 2x2 Photography Showcase */}
        <section
          id="proyectos"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-surface border-y border-border-subtle py-10 sm:py-20"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-7 sm:mb-10">
              <div className="max-w-2xl">
                <p className="text-[12.5px] font-semibold text-brand mb-1.5 tabular-nums">
                  02. Impacto compartido
                </p>
                <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl font-extrabold text-ink tracking-tight text-balance">
                  Proyectos vigentes para empresas aliadas
                </h2>
                <p className="text-[14.5px] sm:text-base text-ink-muted mt-2.5 leading-relaxed">
                  Sume a su organización a nuestras iniciativas activas en educación, tecnología,
                  voluntariado y empleabilidad regional.
                </p>
              </div>
              <p className="text-[12.5px] font-semibold text-ink-muted tabular-nums shrink-0">
                {activeProjects.length} líneas de acción activas
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-8">
              {activeProjects.map((project) => (
                <article
                  key={project.index}
                  className="group bg-surface-secondary rounded-2xl border border-border-subtle p-5 sm:p-8 flex flex-col justify-between transition-colors hover:border-brand/60"
                >
                  <div>
                    <p className="text-xs text-ink-muted mb-2.5">
                      <span className="font-bold text-brand tabular-nums">
                        Proyecto {project.index}
                      </span>
                      <span aria-hidden="true" className="mx-2 text-border-subtle">
                        ·
                      </span>
                      <span>{project.scope}</span>
                    </p>
                    <h3 className="text-lg sm:text-xl font-bold text-ink leading-snug mb-2.5">
                      {project.title}
                    </h3>
                    <p className="text-sm text-ink-muted leading-relaxed">
                      {project.description}
                    </p>
                  </div>

                  <div className="mt-6 pt-4 border-t border-border-subtle">
                    <button
                      type="button"
                      onClick={() => handleSelectAndScroll(project.formType)}
                      className="inline-flex items-center gap-1.5 min-h-[40px] text-sm font-semibold text-brand hover:text-brand-hover transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Unir mi empresa a este proyecto</span>
                      <ArrowRight className="w-4 h-4 text-brand transition-transform duration-200 group-hover:translate-x-0.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Section 03: Institutional Guarantees */}
        <section
          id="garantias"
          className="scroll-mt-18 sm:scroll-mt-24 max-w-7xl mx-auto px-5 sm:px-8 py-10 sm:py-20"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 sm:gap-6 mb-7 sm:mb-10">
            <div className="max-w-2xl">
              <p className="text-[12.5px] font-semibold text-brand mb-1.5 tabular-nums">
                03. Confianza y transparencia
              </p>
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl font-extrabold text-ink tracking-tight text-balance">
                Garantías que respaldan su alianza
              </h2>
              <p className="text-[14.5px] sm:text-base text-ink-muted mt-2.5 leading-relaxed">
                Operamos bajo estrictos criterios de formalidad legal, rendición de cuentas y
                seguimiento documental para brindar total seguridad a su organización.
              </p>
            </div>

            <div className="flex items-center gap-2.5 text-sm font-semibold text-ink shrink-0">
              <ShieldCheck className="w-5 h-5 text-brand shrink-0" />
              <span className="tabular-nums">
                NIT {org.nit} · Popayán, Cauca
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-8">
            {institutionalGuarantees.map((item) => (
              <div
                key={item.number}
                className="pt-4 sm:pt-5 border-t border-border-subtle flex flex-col gap-2"
              >
                <p className="text-[12px] font-bold text-brand tabular-nums">
                  {item.number}. Garantía institucional
                </p>
                <h3 className="text-[15.5px] sm:text-base font-bold text-ink leading-snug">{item.title}</h3>
                <p className="text-[14px] text-ink-muted leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Section 04: Clean Organized Corporate Application Form */}
        <section
          id="formulario-empresa"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-surface border-t border-border-subtle py-10 sm:py-20"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-12 items-start">
              {/* Left Institutional Contact & Guidance Column */}
              <div className="lg:col-span-4 space-y-6">
                <div>
                  <p className="text-[12.5px] font-semibold text-brand mb-1.5 tabular-nums">
                    04. Vinculación empresarial
                  </p>
                  <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl font-extrabold text-ink tracking-tight text-balance">
                    Convierta a su empresa en aliada
                  </h2>
                  <p className="text-[14px] sm:text-[15px] text-ink-muted mt-3 leading-relaxed">
                    Diligencie el formulario y nuestro equipo se comunicará para estructurar una
                    alianza a la medida de su organización.
                  </p>
                </div>

                <div className="pt-6 border-t border-border-subtle space-y-4">
                  <div className="flex items-start gap-3">
                    <Mail className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink">Correo institucional</p>
                      <a
                        href={`mailto:${org.emailAdmin}`}
                        className="text-sm text-brand hover:text-brand-hover hover:underline break-all"
                      >
                        {org.emailAdmin}
                      </a>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Phone className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-ink">Línea de atención</p>
                      <p className="text-sm text-ink-muted tabular-nums">{org.phoneMain}</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Clock className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-ink">Horario de atención</p>
                      <p className="text-sm text-ink-muted">{org.schedule}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Structured Form */}
              <div className="lg:col-span-8 bg-surface-secondary rounded-2xl border border-border-subtle p-5 sm:p-10">
                {submittedRecord ? (
                  <div className="py-8 space-y-5 text-center">
                    <div className="w-12 h-12 rounded-xl bg-surface border border-border-subtle text-brand flex items-center justify-center mx-auto">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-2xl font-bold text-ink">
                        Solicitud enviada correctamente
                      </h3>
                      <p className="text-sm sm:text-base text-ink-muted mt-2 leading-relaxed max-w-xl mx-auto">
                        Gracias,{' '}
                        <strong className="font-semibold text-ink">
                          {submittedRecord.companyName}
                        </strong>
                        . Hemos recibido su solicitud para{' '}
                        <strong className="font-semibold text-ink">
                          {submittedRecord.requestType}
                        </strong>
                        . Nuestro equipo se pondrá en contacto al correo{' '}
                        <span className="font-medium text-brand">{submittedRecord.email}</span>{' '}
                        dentro de los próximos 2 días hábiles.
                      </p>
                    </div>
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={handleResetForm}
                        className="px-5 py-2.5 rounded-lg bg-brand hover:bg-brand-hover text-on-brand text-sm font-semibold transition-colors cursor-pointer"
                      >
                        Enviar otra solicitud
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                    <div className="pb-4 border-b border-border-subtle">
                      <h3 className="text-lg sm:text-xl font-bold text-ink tracking-tight">
                        Formulario de Vinculación Empresarial
                      </h3>
                      <p className="text-xs sm:text-sm text-ink-muted mt-1">
                        Los campos marcados con asterisco (*) son obligatorios.
                      </p>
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
                          htmlFor="companyName"
                          className="block text-xs font-semibold text-ink mb-1.5"
                        >
                          Razón social / Empresa <span className="text-brand font-bold">*</span>
                        </label>
                        <input
                          id="companyName"
                          name="empresa"
                          type="text"
                          required
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          placeholder="Ej. Industrias del Cauca S.A.S."
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="nit"
                          className="block text-xs font-semibold text-ink mb-1.5"
                        >
                          NIT (opcional)
                        </label>
                        <input
                          id="nit"
                          name="nit"
                          type="text"
                          value={nit}
                          onChange={(e) => setNit(e.target.value)}
                          placeholder="Ej. 900.123.456-7"
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted tabular-nums focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="contactName"
                          className="block text-xs font-semibold text-ink mb-1.5"
                        >
                          Nombre de contacto <span className="text-brand font-bold">*</span>
                        </label>
                        <input
                          id="contactName"
                          name="contacto"
                          type="text"
                          required
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          placeholder="Nombre completo"
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="role"
                          className="block text-xs font-semibold text-ink mb-1.5"
                        >
                          Cargo o área
                        </label>
                        <input
                          id="role"
                          name="cargo"
                          type="text"
                          value={role}
                          onChange={(e) => setRole(e.target.value)}
                          placeholder="Ej. Gestión Humana / Gerencia"
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="email"
                          className="block text-xs font-semibold text-ink mb-1.5"
                        >
                          Correo electrónico corporativo{' '}
                          <span className="text-brand font-bold">*</span>
                        </label>
                        <input
                          id="email"
                          name="correo"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="correo@empresa.com"
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="phone"
                          className="block text-xs font-semibold text-ink mb-1.5"
                        >
                          Teléfono / WhatsApp <span className="text-brand font-bold">*</span>
                        </label>
                        <input
                          id="phone"
                          name="telefono"
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder={org.phonePlaceholder}
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted tabular-nums focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="requestType"
                        className="block text-xs font-semibold text-ink mb-1.5"
                      >
                        Tipo de alianza, convenio o proyecto{' '}
                        <span className="text-brand font-bold">*</span>
                      </label>
                      <select
                        id="requestType"
                        name="tipo_solicitud"
                        value={requestType}
                        onChange={(e) => setRequestType(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-base sm:text-sm text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                      >
                        {requestTypes.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="details"
                        className="block text-xs font-semibold text-ink mb-1.5"
                      >
                        Descripción de la propuesta o necesidad
                      </label>
                      <textarea
                        id="details"
                        name="mensaje"
                        rows={4}
                        value={details}
                        onChange={(e) => setDetails(e.target.value)}
                        placeholder="Cuéntenos brevemente sobre su empresa, el convenio de interés o el proyecto al que desea unirse."
                        className="w-full px-3.5 py-2.5 rounded-lg bg-surface border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 resize-y"
                      />
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-ink-muted cursor-pointer">
                      <input
                        type="checkbox"
                        name="autorizacion_datos"
                        value="Sí, autorizo"
                        checked={acceptedPolicy}
                        onChange={(e) => setAcceptedPolicy(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-border-subtle accent-brand shrink-0"
                      />
                      <span>
                        Autorizo el tratamiento de los datos suministrados conforme a la{' '}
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
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-3 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-60 text-on-brand text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                      >
                        <span>
                          {submitting ? 'Enviando solicitud...' : 'Enviar solicitud empresarial'}
                        </span>
                        <ArrowRight className="w-4 h-4 text-on-brand" />
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>
    </SiteLayout>
  );
}
