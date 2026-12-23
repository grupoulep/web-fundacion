import React, { useState } from 'react';
import {
  ShieldCheck,
  Building2,
  Scale,
  FileText,
  Lock,
  Landmark,
  Users,
  Eye,
  Mail,
  Phone,
  MapPin,
  Clock,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  HeartHandshake
} from 'lucide-react';
import SiteLayout from '../components/SiteLayout';
import { withBase } from '../security/paths';
import { getMediaData, getOrgData } from '../security/vault';

type DocCategory = 'Todos' | 'Legal y Políticas' | 'Gestión y Gobierno' | 'Control y Atención';

interface TransparencyDocument {
  id: string;
  title: string;
  category: Exclude<DocCategory, 'Todos'>;
  reference: string;
  description: string;
  actionLabel: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

export default function TransparenciaPage() {
  const org = getOrgData();
  const media = getMediaData();
  const [selectedCategory, setSelectedCategory] = useState<DocCategory>('Todos');

  const categories: DocCategory[] = [
    'Todos',
    'Legal y Políticas',
    'Gestión y Gobierno',
    'Control y Atención'
  ];

  const governancePrinciples = [
    {
      icon: Scale,
      title: 'Legalidad y Cumplimiento',
      description:
        'Actuamos en estricto apego a la normatividad colombiana aplicable a las Entidades Sin Ánimo de Lucro (ESAL), nuestras obligaciones tributarias y estatutos internos.'
    },
    {
      icon: Landmark,
      title: 'Uso Responsable de Recursos',
      description:
        'Cada aporte, donación y convenio se destina exclusivamente al fortalecimiento de programas educativos, formación práctica y proyectos de impacto social.'
    },
    {
      icon: ShieldCheck,
      title: 'Ética e Integridad',
      description:
        'Promovemos la prevención de conflictos de interés, la transparencia en alianzas y criterios objetivos en la gestión administrativa y académica.'
    },
    {
      icon: Eye,
      title: 'Rendición de Cuentas',
      description:
        'Facilitamos el acceso oportuno a la información pública institucional y garantizamos trazabilidad en la atención de solicitudes ciudadanas y PQRS.'
    }
  ];

  const transparencyDocuments: TransparencyDocument[] = [
    {
      id: 'politica-privacidad',
      title: 'Política de Privacidad y Tratamiento de Datos Personales',
      category: 'Legal y Políticas',
      reference: 'Ley 1581 de 2012 · Decreto 1377 de 2013',
      description:
        'Lineamientos sobre recolección, almacenamiento, uso, circulación y derechos de los titulares de datos personales administrados por La Fundación ULEP.',
      actionLabel: 'Consultar política',
      href: withBase('/politica-privacidad.html'),
      icon: Lock
    },
    {
      id: 'terminos-uso',
      title: 'Términos y Condiciones de Uso de la Plataforma',
      category: 'Legal y Políticas',
      reference: 'Normativa digital y propiedad intelectual',
      description:
        'Condiciones de acceso, responsabilidades de los usuarios, canales oficiales y reglas de uso del portal web y servicios en línea.',
      actionLabel: 'Leer términos',
      href: withBase('/terminos-de-uso.html'),
      icon: FileText
    },
    {
      id: 'rte-esal',
      title: 'Documentación ESAL y Régimen Tributario Especial',
      category: 'Gestión y Gobierno',
      reference: 'Estatutos · Existencia y Representación Legal · Memoria Económica',
      description:
        'Información jurídica y financiera de soporte sobre la constitución, representación legal y destinación social de excedentes de la Fundación.',
      actionLabel: 'Solicitar copia oficial',
      href: withBase('/tramites.html#pqrs'),
      icon: Building2
    },
    {
      id: 'informes-gestion',
      title: 'Informes de Gestión y Ejecución de Proyectos',
      category: 'Gestión y Gobierno',
      reference: 'Rendición de cuentas y cobertura nacional',
      description:
        'Resultados de nuestros programas de formación, iniciativas comunitarias, convenios empresariales y alcance territorial desde Popayán para Colombia.',
      actionLabel: 'Solicitar informe',
      href: withBase('/tramites.html#pqrs'),
      icon: ClipboardCheck
    },
    {
      id: 'transparencia-donaciones',
      title: 'Transparencia en Donaciones y Aportes Sociales',
      category: 'Control y Atención',
      reference: 'Trazabilidad de aportes y respaldo institucional',
      description:
        'Información sobre canales autorizados para donaciones, destino educativo de los recursos recibidos y canales de verificación oficial.',
      actionLabel: 'Ver donaciones',
      href: withBase('/tramites.html#donaciones'),
      icon: HeartHandshake
    },
    {
      id: 'verificacion-tramites',
      title: 'Consulta de Pagos, Paz y Salvo y Atención PQRS',
      category: 'Control y Atención',
      reference: 'Ley 1755 de 2015 · Derecho de Petición',
      description:
        'Mecanismos digitales abiertos para verificar estado de pagos, solicitar Paz y Salvo y radicar peticiones, quejas, reclamos o sugerencias.',
      actionLabel: 'Ir a trámites',
      href: withBase('/tramites.html'),
      icon: Users
    }
  ];

  const filteredDocuments =
    selectedCategory === 'Todos'
      ? transparencyDocuments
      : transparencyDocuments.filter((doc) => doc.category === selectedCategory);

  const quickLinks = [
    { label: 'Identidad jurídica', href: '#identidad-juridica' },
    { label: 'Buen gobierno', href: '#principios' },
    { label: 'Documentos y normatividad', href: '#documentos-publicos' },
    { label: 'Protección de datos', href: '#proteccion-datos' },
    { label: 'Canales de control', href: '#canales-control' }
  ];

  return (
    <SiteLayout>
      <main className="w-full flex-1 bg-surface">
        {/* Institutional Transparency Header */}
        <section className="relative overflow-hidden w-full bg-surface border-b border-border-subtle py-9 sm:py-16">
          <img
            src={withBase(media.patternBg)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none hidden sm:block absolute right-0 top-1/2 -translate-y-1/2 h-[120%] w-auto max-w-none object-contain -scale-x-100 opacity-[0.1] mix-blend-multiply"
          />
          <div className="relative z-10 max-w-5xl mx-auto px-5 sm:px-8 text-center">
            <p className="text-[12px] sm:text-[13px] font-semibold text-brand tracking-wide mb-2">
              <span
                aria-hidden="true"
                className="inline-block w-3.5 sm:w-4 h-0.5 bg-accent align-middle mr-2"
              />
              Ley 1712 de 2014 · Acceso a la Información Pública
              <span
                aria-hidden="true"
                className="inline-block w-3.5 sm:w-4 h-0.5 bg-accent align-middle ml-2"
              />
            </p>
            <h1 className="text-[1.625rem] leading-[1.18] sm:text-4xl lg:text-[2.7rem] font-extrabold text-ink tracking-tight text-balance">
              Transparencia{' '}
              <span className="text-brand underline decoration-brand/30 decoration-[3px] sm:decoration-4 underline-offset-4">
                Institucional
              </span>
            </h1>
            <div
              aria-hidden="true"
              className="w-12 sm:w-16 h-1 rounded-full bg-brand-gradient mx-auto mt-3 sm:mt-4"
            />
            <p className="text-[15px] sm:text-base lg:text-[1.0625rem] text-ink-muted mt-3.5 sm:mt-5 leading-relaxed max-w-3xl mx-auto">
              En La Fundación ULEP creemos que la confianza se construye con claridad. Aquí ponemos a
              disposición de estudiantes, aliados, empresas y ciudadanía nuestra información
              jurídica, principios de buen gobierno, marco legal y canales oficiales de atención y
              rendición de cuentas.
            </p>

            {/* Quick Section Navigation */}
            <nav
              aria-label="Secciones de transparencia"
              className="mt-6 sm:mt-8 flex flex-wrap items-center justify-center gap-2 sm:gap-2.5"
            >
              {quickLinks.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="inline-flex items-center min-h-[40px] px-3.5 py-1.5 rounded-lg bg-surface-secondary hover:bg-brand text-ink hover:text-on-brand border border-border-subtle hover:border-brand text-[13px] sm:text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {link.label}
                </a>
              ))}
            </nav>
          </div>
        </section>

        {/* Section 1: Legal Identity & Institutional Registry */}
        <section
          id="identidad-juridica"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-surface-secondary border-b border-border-subtle py-10 sm:py-16"
        >
          <div className="max-w-5xl mx-auto px-5 sm:px-8">
            <div className="mb-6 sm:mb-9">
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl font-extrabold text-ink tracking-tight">
                Identidad jurídica y datos oficiales
              </h2>
              <div
                aria-hidden="true"
                className="w-12 h-1 rounded-full bg-brand-gradient mt-2.5"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
              {/* Structured Registry Details */}
              <div className="lg:col-span-7 bg-surface rounded-2xl border border-border-subtle overflow-hidden">
                <div className="px-5 py-4 bg-brand-dark text-on-brand flex items-center gap-2.5">
                  <Building2 className="w-5 h-5 text-accent shrink-0" />
                  <h3 className="text-sm sm:text-base font-bold">
                    Ficha de identificación institucional
                  </h3>
                </div>
                <dl className="divide-y divide-border-subtle text-[14px]">
                  <div className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <dt className="font-semibold text-ink-muted">Razón social</dt>
                    <dd className="sm:col-span-2 font-bold text-ink">La Fundación ULEP</dd>
                  </div>
                  <div className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <dt className="font-semibold text-ink-muted">Naturaleza jurídica</dt>
                    <dd className="sm:col-span-2 font-medium text-ink">
                      Entidad Sin Ánimo de Lucro (ESAL)
                    </dd>
                  </div>
                  <div className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <dt className="font-semibold text-ink-muted">NIT</dt>
                    <dd className="sm:col-span-2 font-bold text-brand tabular-nums">{org.nit}</dd>
                  </div>
                  <div className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <dt className="font-semibold text-ink-muted">Representación legal</dt>
                    <dd className="sm:col-span-2 font-medium text-ink">{org.legalRep}</dd>
                  </div>
                  <div className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <dt className="font-semibold text-ink-muted">Domicilio principal</dt>
                    <dd className="sm:col-span-2 text-ink leading-relaxed">{org.addressFull}</dd>
                  </div>
                  <div className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4">
                    <dt className="font-semibold text-ink-muted">Cobertura</dt>
                    <dd className="sm:col-span-2 text-ink">
                      Popayán, Cauca y territorio nacional (modalidad virtual y convenios)
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Social Purpose & Mission */}
              <div className="lg:col-span-5 bg-surface rounded-2xl border border-border-subtle p-5 sm:p-7 flex flex-col justify-between gap-5">
                <div>
                  <h3 className="text-[16px] sm:text-lg font-extrabold text-ink">
                    Objeto social y propósito
                  </h3>
                  <p className="text-[14px] text-ink-muted mt-3 leading-relaxed">
                    La Fundación ULEP desarrolla programas de formación práctica, educación para el
                    emprendimiento, fortalecimiento empresarial y acompañamiento social orientados a
                    ampliar oportunidades de desarrollo personal y comunitario en Colombia.
                  </p>
                  <ul className="mt-4 space-y-2.5 text-[14px] text-ink">
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                      <span>
                        Operación sin ánimo de lucro con reinversión en fines educativos y sociales.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                      <span>
                        Información verificable y canales oficiales únicos para trámites y pagos.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                      <span>
                        Acompañamiento cercano y transparente para estudiantes y empresas aliadas.
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="pt-4 border-t border-border-subtle">
                  <a
                    href={withBase('/tramites.html#pqrs')}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-brand hover:text-brand-hover hover:underline underline-offset-4 transition-colors"
                  >
                    <span>Solicitar certificación o información institucional</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Good Governance Principles */}
        <section
          id="principios"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-surface border-b border-border-subtle py-10 sm:py-16"
        >
          <div className="max-w-5xl mx-auto px-5 sm:px-8">
            <div className="text-center max-w-2xl mx-auto mb-7 sm:mb-12">
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl font-extrabold text-ink tracking-tight text-balance">
                Principios de buen gobierno y rendición de cuentas
              </h2>
              <div
                aria-hidden="true"
                className="w-12 h-1 rounded-full bg-brand-gradient mx-auto mt-2.5"
              />
              <p className="text-[14.5px] sm:text-base text-ink-muted mt-3 leading-relaxed">
                Nuestra gestión administrativa, financiera y académica se rige por estándares de
                integridad y responsabilidad pública.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-5">
              {governancePrinciples.map(({ icon: Icon, title, description }) => (
                <article
                  key={title}
                  className="rounded-xl bg-surface-secondary border border-border-subtle p-4 sm:p-5 flex flex-col gap-2.5 sm:gap-3 transition-colors hover:border-brand hover:bg-surface"
                >
                  <div className="w-10 h-10 rounded-lg bg-brand/10 text-brand flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-[15.5px] sm:text-base font-bold text-ink leading-snug">{title}</h3>
                  <p className="text-[14px] text-ink-muted leading-relaxed">{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Section 3: Public Documents, Policies & Regulatory Framework */}
        <section
          id="documentos-publicos"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-surface-secondary border-b border-border-subtle py-10 sm:py-16"
        >
          <div className="max-w-5xl mx-auto px-5 sm:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6 sm:mb-9">
              <div>
                <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl font-extrabold text-ink tracking-tight">
                  Documentos públicos y marco normativo
                </h2>
                <div
                  aria-hidden="true"
                  className="w-12 h-1 rounded-full bg-brand-gradient mt-2.5"
                />
              </div>

              {/* Category Filter Tabs */}
              <div
                role="tablist"
                aria-label="Filtrar documentos de transparencia"
                className="flex flex-wrap gap-2"
              >
                {categories.map((category) => {
                  const isActive = selectedCategory === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setSelectedCategory(category)}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-brand border-brand text-on-brand'
                          : 'bg-surface border-border-subtle text-ink hover:border-brand'
                      }`}
                    >
                      {category}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
              {filteredDocuments.map((doc) => {
                const Icon = doc.icon;
                return (
                  <article
                    key={doc.id}
                    className="bg-surface rounded-xl border border-border-subtle p-5 sm:p-6 flex flex-col justify-between gap-4 transition-colors hover:border-brand"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="w-10 h-10 rounded-lg bg-surface-secondary border border-border-subtle text-brand flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </div>
                        <span className="text-[11px] font-bold text-brand bg-brand/10 px-2.5 py-1 rounded-md">
                          {doc.category}
                        </span>
                      </div>
                      <h3 className="text-[15.5px] sm:text-base font-bold text-ink leading-snug">
                        {doc.title}
                      </h3>
                      <p className="text-[12px] font-semibold text-brand mt-1">
                        {doc.reference}
                      </p>
                      <p className="text-[14px] text-ink-muted mt-2 leading-relaxed">
                        {doc.description}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-border-subtle">
                      <a
                        href={doc.href}
                        className="inline-flex items-center gap-1.5 text-[13.5px] sm:text-sm font-bold text-brand hover:text-brand-hover transition-colors"
                      >
                        <span>{doc.actionLabel}</span>
                        <ArrowRight className="w-4 h-4" />
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 4: Data Protection & Citizen Rights */}
        <section
          id="proteccion-datos"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-surface border-b border-border-subtle py-10 sm:py-16"
        >
          <div className="max-w-5xl mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-8">
            <div className="rounded-2xl bg-surface-secondary border border-border-subtle p-5 sm:p-7">
              <div className="flex items-center gap-2.5 mb-3">
                <Lock className="w-5 h-5 text-brand shrink-0" />
                <h2 className="text-[17px] sm:text-xl font-extrabold text-ink">
                  Protección de Datos Personales
                </h2>
              </div>
              <p className="text-[14px] text-ink-muted leading-relaxed">
                De acuerdo con la <strong className="text-ink">Ley 1581 de 2012</strong> y el
                Decreto 1377 de 2013, toda persona cuyos datos personales reposen en nuestras bases
                de datos tiene derecho a conocerlos, actualizarlos, rectificarlos y solicitar su
                supresión o revocar la autorización cuando proceda legalmente.
              </p>
              <div className="mt-5">
                <a
                  href={withBase('/politica-privacidad.html')}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-on-brand text-[13.5px] sm:text-sm font-semibold transition-colors"
                >
                  <span>Consultar Política de Privacidad</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
              </div>
            </div>

            <div className="rounded-2xl bg-surface-secondary border border-border-subtle p-5 sm:p-7">
              <div className="flex items-center gap-2.5 mb-3">
                <Scale className="w-5 h-5 text-brand shrink-0" />
                <h2 className="text-[17px] sm:text-xl font-extrabold text-ink">
                  Derecho de Petición y PQRS
                </h2>
              </div>
              <p className="text-[14px] text-ink-muted leading-relaxed">
                Conforme a la <strong className="text-ink">Ley 1755 de 2015</strong>, cualquier
                ciudadano, estudiante o entidad puede radicar peticiones de información, quejas,
                reclamos, sugerencias o solicitudes de documentos institucionales a través de
                nuestro canal PQRS con seguimiento y respuesta formal.
              </p>
              <div className="mt-5">
                <a
                  href={withBase('/tramites.html#pqrs')}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg bg-surface hover:bg-brand text-ink hover:text-on-brand border border-border-subtle hover:border-brand text-[13.5px] sm:text-sm font-semibold transition-colors"
                >
                  <span>Radicar una solicitud PQRS</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Section 5: Official Channels & Oversight CTA */}
        <section
          id="canales-control"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-surface-secondary py-10 sm:py-16"
        >
          <div className="max-w-5xl mx-auto px-5 sm:px-8 space-y-5 sm:space-y-8">
            <div className="bg-surface rounded-2xl border border-border-subtle p-5 sm:p-8">
              <h2 className="text-[1.25rem] sm:text-2xl font-extrabold text-ink tracking-tight">
                Canales oficiales de atención y control ciudadano
              </h2>
              <p className="text-[14px] text-ink-muted mt-2 leading-relaxed max-w-2xl">
                Para verificar comunicaciones, solicitar documentación institucional o reportar
                cualquier inquietud ética o administrativa, utiliza únicamente nuestros canales
                verificados:
              </p>

              <div className="mt-5 sm:mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 text-[14px]">
                <div className="rounded-xl bg-surface-secondary border border-border-subtle p-4">
                  <Mail className="w-4 h-4 text-brand mb-2" />
                  <p className="font-bold text-ink">Área Legal y Datos</p>
                  <a
                    href={`mailto:${org.emailLegal}`}
                    className="text-brand hover:underline break-all mt-1 inline-block"
                  >
                    {org.emailLegal}
                  </a>
                </div>
                <div className="rounded-xl bg-surface-secondary border border-border-subtle p-4">
                  <Mail className="w-4 h-4 text-brand mb-2" />
                  <p className="font-bold text-ink">Administración</p>
                  <a
                    href={`mailto:${org.emailAdmin}`}
                    className="text-brand hover:underline break-all mt-1 inline-block"
                  >
                    {org.emailAdmin}
                  </a>
                </div>
                <div className="rounded-xl bg-surface-secondary border border-border-subtle p-4">
                  <Phone className="w-4 h-4 text-brand mb-2" />
                  <p className="font-bold text-ink">Línea de Atención</p>
                  <p className="text-ink-muted tabular-nums mt-1">{org.phoneMain}</p>
                </div>
                <div className="rounded-xl bg-surface-secondary border border-border-subtle p-4">
                  <Clock className="w-4 h-4 text-brand mb-2" />
                  <p className="font-bold text-ink">Horario Oficial</p>
                  <p className="text-ink-muted mt-1">{org.schedule}</p>
                </div>
              </div>

              <div className="mt-4 rounded-xl bg-surface-secondary border border-border-subtle px-4 py-3 flex items-start gap-2.5 text-[14px] text-ink-muted">
                <MapPin className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                <span>
                  <strong className="text-ink">Ubicación:</strong> {org.addressFull}
                </span>
              </div>
            </div>

            {/* Institutional CTA Banner */}
            <div className="relative overflow-hidden rounded-2xl bg-brand-gradient text-on-brand p-6 sm:p-10 text-center">
              <div className="relative z-10 max-w-2xl mx-auto">
                <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl font-extrabold tracking-tight text-balance">
                  ¿Necesitas un documento o aclaración institucional?
                </h2>
                <p className="text-[14.5px] sm:text-base text-on-brand/90 mt-2.5 leading-relaxed">
                  Nuestro equipo atiende solicitudes de información pública, copias documentales y
                  consultas ciudadanas a través del sistema oficial de PQRS.
                </p>
                <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
                  <a
                    href={withBase('/tramites.html#pqrs')}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-lg bg-surface hover:bg-sky-50 text-brand-dark text-[14px] font-bold transition-colors"
                  >
                    <span>Ir al canal PQRS</span>
                    <ArrowRight className="w-4 h-4 text-brand" />
                  </a>
                  <a
                    href={withBase('/preguntas-frecuentes.html')}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-lg bg-on-brand/10 hover:bg-on-brand/20 text-on-brand border border-on-brand/25 text-[14px] font-bold transition-colors"
                  >
                    <span>Ver Preguntas Frecuentes</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </SiteLayout>
  );
}
