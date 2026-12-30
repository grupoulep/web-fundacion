import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Menu,
  X,
  MapPin,
  Phone,
  Mail,
  Clock,
  Facebook,
  Instagram,
  Linkedin,
  Youtube,
  ReceiptText,
  FileCheck2,
  HeartHandshake,
  FileText,
  HelpCircle
} from 'lucide-react';
import { withBase } from '../security/paths';
import { getMediaData, getOrgData } from '../security/vault';
import LiveChatWidget from './LiveChatWidget';
import EmpresaChatPortalModal from './EmpresaChatPortalModal';
import ConverticAccessibilityWidget from './ConverticAccessibilityWidget';

interface SiteLayoutProps {
  children: React.ReactNode;
  subHeader?: React.ReactNode;
}

interface SectionHighlight {
  label: string;
  subtitle?: string;
  href: string;
  icon?: React.ComponentType<{ className?: string }>;
}

interface SubItem {
  label: string;
  title: string;
  description: string;
  href: string;
  highlights: SectionHighlight[];
  showRedirects?: boolean;
  targetId?: string;
}

interface NavGroup {
  id: 'personas' | 'estudiantes' | 'empresas';
  title: string;
  subtitle: string;
  subitems: SubItem[];
}

const navGroups: NavGroup[] = [
  {
    id: 'personas',
    title: 'Personas',
    subtitle: 'Trámites en línea, información institucional y apoyo social',
    subitems: [
      {
        label: 'Inicio',
        title: 'Fundación ULEP',
        description:
          'Conoce Fundación ULEP, nuestra misión educativa, nuestra trayectoria institucional y el impacto social que impulsamos desde Popayán para estudiantes, emprendedores y comunidades de toda Colombia.',
        href: '/',
        highlights: []
      },
      {
        label: 'Trámites',
        title: 'Trámites en Línea',
        description:
          'Gestiona en línea tus consultas de pagos, certificados y solicitudes institucionales con tu número de cédula.',
        href: '/tramites.html',
        showRedirects: true,
        highlights: [
          {
            label: 'Pagos',
            subtitle: 'Consulta y pago de facturas',
            href: '/tramites.html#consulta-pagos',
            icon: ReceiptText
          },
          {
            label: 'Paz y Salvo',
            subtitle: 'Descarga de certificados',
            href: '/tramites.html#paz-y-salvo',
            icon: FileCheck2
          },
          {
            label: 'Donaciones',
            subtitle: 'Aportes en línea y QR',
            href: '/tramites.html#donaciones',
            icon: HeartHandshake
          },
          {
            label: 'PQRS',
            subtitle: 'Radicación de solicitudes',
            href: '/tramites.html#pqrs',
            icon: FileText
          },
          {
            label: 'Preguntas Frecuentes',
            subtitle: 'Dudas y respuestas rápidas',
            href: '/tramites.html#preguntas-frecuentes',
            icon: HelpCircle
          }
        ]
      },
      {
        label: 'Donaciones',
        title: 'Donaciones y Apoyo Social',
        description:
          'Descubre cómo tu aporte voluntario apoya becas, programas de formación y oportunidades educativas para emprendedores y estudiantes en distintas regiones de Colombia.',
        href: '/tramites.html#donaciones',
        highlights: []
      }
    ]
  },
  {
    id: 'estudiantes',
    title: 'Estudiantes',
    subtitle: 'Formación continua y cursos virtuales prácticos',
    subitems: [
      {
        label: 'Cursos',
        title: 'Cursos y Formación Práctica',
        description:
          'Explora nuestra oferta de programas virtuales prácticos en negocios, emprendimiento y desarrollo productivo, diseñados para fortalecer habilidades reales y acompañar tu crecimiento paso a paso.',
        href: '/estudiantes.html',
        highlights: []
      }
    ]
  },
  {
    id: 'empresas',
    title: 'Empresas',
    subtitle: 'Convenios institucionales, proyectos y transparencia',
    subitems: [
      {
        label: 'Convenios',
        title: 'Convenios Empresariales',
        description:
          'Conoce los convenios empresariales de la FUNDACIÓN ULEP, con programas de formación corporativa, respaldo institucional y beneficios pensados para fortalecer a tus equipos de trabajo.',
        href: '/empresa.html',
        highlights: []
      },
      {
        label: 'Proyectos',
        title: 'Proyectos de Impacto',
        description:
          'Explora nuestras iniciativas de impacto social, fortalecimiento a comercios y pymes, empleabilidad y desarrollo regional sostenible ejecutadas junto a aliados estratégicos.',
        href: '/empresa.html#proyectos',
        highlights: []
      },
      {
        label: 'Alianzas',
        title: 'Solicitar Alianza Estratégica',
        description:
          'Postula tu empresa u organización para formalizar alianzas estratégicas, convenios marco o procesos de capacitación a la medida con acompañamiento directo de nuestro equipo.',
        href: '/empresa.html#formulario-empresa',
        highlights: []
      },
      {
        label: 'Transparencia',
        title: 'Transparencia y Control',
        description:
          'Consulta nuestra información institucional abierta, incluyendo identidad jurídica, principios de gestión, documentos públicos, política de protección de datos y canales de control.',
        href: '/transparencia.html',
        highlights: []
      }
    ]
  }
];

const EMPRESA_MODAL_STORAGE_KEY = 'ulep_empresa_chat_open_v1';

export default function SiteLayout({ children, subHeader }: SiteLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeDesktopGroup, setActiveDesktopGroup] = useState<NavGroup['id'] | null>(null);
  const [hoveredSubLabel, setHoveredSubLabel] = useState<string | null>(null);
  const [empresaChatOpen, setEmpresaChatOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(EMPRESA_MODAL_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isScrolled, setIsScrolled] = useState(false);
  const hoverOpenedAtRef = useRef<number>(0);
  const closeTimeoutRef = useRef<number | null>(null);
  const org = getOrgData();
  const media = getMediaData();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (empresaChatOpen) {
        window.sessionStorage.setItem(EMPRESA_MODAL_STORAGE_KEY, '1');
      } else {
        window.sessionStorage.removeItem(EMPRESA_MODAL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [empresaChatOpen]);

  const clearCloseTimeout = () => {
    if (closeTimeoutRef.current !== null) {
      window.clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  };

  const scheduleCloseDesktopMenu = () => {
    clearCloseTimeout();
    closeTimeoutRef.current = window.setTimeout(() => {
      setActiveDesktopGroup(null);
      setHoveredSubLabel(null);
      closeTimeoutRef.current = null;
    }, 120);
  };

  useEffect(() => {
    return () => {
      clearCloseTimeout();
    };
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 12);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (!activeDesktopGroup) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearCloseTimeout();
        setActiveDesktopGroup(null);
        setHoveredSubLabel(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeDesktopGroup]);

  const handleSubitemClick = (e: React.MouseEvent<HTMLAnchorElement>, sub: SubItem) => {
    clearCloseTimeout();
    if (sub.targetId) {
      const targetEl = document.getElementById(sub.targetId);
      if (targetEl) {
        e.preventDefault();
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setMobileMenuOpen(false);
        setActiveDesktopGroup(null);
        setHoveredSubLabel(null);
        return;
      }
    }
    setMobileMenuOpen(false);
    setActiveDesktopGroup(null);
    setHoveredSubLabel(null);
  };

  const handleHoverOpenGroup = (groupId: NavGroup['id']) => {
    clearCloseTimeout();
    setActiveDesktopGroup((prev) => {
      if (prev !== groupId) {
        hoverOpenedAtRef.current = Date.now();
        setHoveredSubLabel(null);
      }
      return groupId;
    });
  };

  const handleClickToggleGroup = (groupId: NavGroup['id']) => {
    clearCloseTimeout();
    setActiveDesktopGroup((prev) => {
      if (prev === groupId) {
        if (Date.now() - hoverOpenedAtRef.current < 220) {
          return prev;
        }
        setHoveredSubLabel(null);
        return null;
      }
      setHoveredSubLabel(null);
      return groupId;
    });
  };

  const activeGroupData = navGroups.find((group) => group.id === activeDesktopGroup) ?? null;
  const activeSubData =
    activeGroupData?.subitems.find((sub) => sub.label === hoveredSubLabel) ?? null;

  return (
    <>
      <a href="#contenido-principal" className="skip-to-content-link">
        Saltar al contenido principal
      </a>
      <div className="a11y-page-content min-h-screen bg-surface text-ink flex flex-col">
      {/* Sticky Navigation Header: White at Top, Transparent Gradient on Scroll, Unified Frosted White When Expanded */}
      <header
        onMouseEnter={clearCloseTimeout}
        onMouseLeave={scheduleCloseDesktopMenu}
        className={`w-full sticky top-0 z-50 transition-all duration-300 ease-out ${
          activeGroupData || mobileMenuOpen
            ? 'bg-white/95 backdrop-blur-[48px] text-brand-dark'
            : isScrolled
              ? 'bg-gradient-to-b from-white/90 via-white/65 to-transparent backdrop-blur-md'
              : 'bg-white'
        }`}
      >
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6">
          <div className="w-full h-[60px] sm:h-[82px] lg:h-[92px] flex items-center justify-between gap-3 sm:gap-5 py-2 sm:py-3.5 lg:py-4">
            {/* Brand Logo on Left */}
            <a
              href={withBase('/')}
              aria-label="Ir al inicio de la FUNDACIÓN ULEP"
              className="shrink-0 flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-full"
            >
              <img
                src={withBase(media.logoPrimary)}
                alt="Fundación ULEP Logo"
                className="w-[54px] sm:w-[92px] lg:w-[106px] h-[40px] sm:h-[72px] lg:h-[84px] object-contain"
              />
            </a>

            {/* Desktop Navigation: Unified Segmented Pill (Personas | Estudiantes | Empresas) */}
            <nav
              aria-label="Navegación principal"
              className="hidden md:flex items-center justify-center flex-1 min-w-0"
            >
              <div className="relative inline-grid grid-cols-3 divide-x divide-border-subtle items-stretch rounded-full overflow-hidden transition-all duration-300 ease-out bg-white border border-border-subtle shadow-[0_2px_10px_-3px_rgba(23,37,84,0.10)]">
                {navGroups.map((group) => {
                  const isOpen = activeDesktopGroup === group.id;
                  return (
                    <div
                      key={group.id}
                      onMouseEnter={() => handleHoverOpenGroup(group.id)}
                      className="flex items-stretch"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => handleClickToggleGroup(group.id)}
                        className={`group/navbtn w-full inline-flex items-center justify-center gap-2 min-h-[46px] lg:min-h-[50px] px-5 lg:px-7 py-2 rounded-none text-sm lg:text-[15px] font-semibold tracking-tight transition-colors duration-200 ease-out cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand ${
                          isOpen
                            ? 'bg-brand text-white'
                            : 'bg-transparent hover:bg-sky-50 text-brand-dark hover:text-brand'
                        }`}
                      >
                        <span>{group.title}</span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`w-4 h-4 shrink-0 transition-transform duration-300 ease-out ${
                            isOpen
                              ? '[transform:rotateX(180deg)] text-white'
                              : '[transform:rotateX(0deg)] group-hover/navbtn:[transform:rotateX(180deg)] text-brand-dark/70'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </nav>

            {/* Right Slot: Rounded Pill Campus CTA Button + Rounded Mobile Menu Toggle */}
            <div className="flex items-center gap-2 shrink-0">
              <a
                href="https://campus.fundacionulep.fun/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Ingresar al Campus Virtual"
                className="group relative overflow-hidden inline-flex items-center justify-center gap-2 min-h-[40px] md:min-h-[46px] px-4 md:px-5 py-2 rounded-full text-[13px] md:text-sm font-bold tracking-tight transition-all duration-200 ease-out hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 bg-brand-dark hover:bg-brand text-on-brand border border-brand-dark hover:border-brand shadow-[0_2px_10px_-2px_rgba(23,37,84,0.32)] hover:shadow-[0_8px_20px_-6px_rgba(29,78,216,0.48)]"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-out bg-gradient-to-r from-transparent via-white/15 to-transparent"
                />
                <span className="relative z-10">Campus</span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="relative z-10 hidden md:block w-4 h-4 text-accent group-hover:text-white transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0"
                />
              </a>

              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="md:hidden min-w-[42px] min-h-[42px] flex items-center justify-center rounded-lg text-brand-dark hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand transition-colors cursor-pointer"
                aria-label="Menú principal"
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? <X className="w-5 h-5 text-brand" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Unified Full-Width White Frosted Panel with Blue Typography (Left Names -> Center-Left Section Preview on Hover) */}
        <div
          aria-hidden={!activeGroupData}
          className={`hidden md:block absolute left-0 right-0 top-full w-full z-50 transition-all duration-300 ease-out ${
            activeGroupData
              ? 'opacity-100 translate-y-0 visible pointer-events-auto'
              : 'opacity-0 -translate-y-2 invisible pointer-events-none'
          }`}
        >
          {activeGroupData && (
            <div className="w-full bg-gradient-to-b from-white/95 via-white/92 to-white/88 backdrop-blur-[48px] shadow-[0_24px_60px_-20px_rgba(23,37,84,0.16)] text-brand-dark">
              <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-7 lg:py-9">
                <div className="flex items-stretch gap-8 lg:gap-12 min-h-[300px] lg:min-h-[340px] max-h-[58vh]">
                  {/* Left Column: Pure Text Section Names (Scale Slightly Larger on Hover) */}
                  <div className="w-52 lg:w-60 shrink-0 border-r border-brand/15 pr-6 flex flex-col justify-center gap-3.5">
                    {activeGroupData.subitems.map((sub) => {
                      const isSubHovered = hoveredSubLabel === sub.label;
                      return (
                        <a
                          key={sub.label}
                          href={withBase(sub.href)}
                          onMouseEnter={() => setHoveredSubLabel(sub.label)}
                          onFocus={() => setHoveredSubLabel(sub.label)}
                          onClick={(e) => handleSubitemClick(e, sub)}
                          className={`inline-block w-fit py-1 text-lg lg:text-xl tracking-tight origin-left transition-all duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded ${
                            isSubHovered
                              ? 'scale-110 font-bold text-brand'
                              : 'scale-100 font-semibold text-brand-dark hover:scale-110 hover:text-brand'
                          }`}
                        >
                          {sub.label}
                        </a>
                      );
                    })}
                  </div>

                  {/* Right Area: Description or Trámites Service Buttons on Hover */}
                  <div
                    className={`flex-1 flex items-center text-left overflow-y-auto ${
                      activeSubData?.showRedirects ? 'max-w-3xl' : 'max-w-xl'
                    }`}
                  >
                    {activeSubData && (
                      <div className="w-full space-y-4 transition-all duration-200">
                        {activeSubData.showRedirects && activeSubData.highlights.length > 0 ? (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {activeSubData.highlights.map((hl) => {
                              const HighlightIcon = hl.icon;
                              return (
                                <a
                                  key={hl.label}
                                  href={withBase(hl.href)}
                                  onClick={() => {
                                    clearCloseTimeout();
                                    setMobileMenuOpen(false);
                                    setActiveDesktopGroup(null);
                                    setHoveredSubLabel(null);
                                  }}
                                  className="group w-full text-left rounded-xl border border-slate-200/80 bg-white/80 hover:border-brand/50 hover:bg-sky-50/50 px-4 py-3 transition-all duration-200 ease-out cursor-pointer flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    {HighlightIcon && (
                                      <HighlightIcon className="w-5 h-5 text-brand group-hover:text-brand-dark shrink-0 transition-colors duration-200" />
                                    )}
                                    <div className="min-w-0">
                                      <span className="block text-sm font-extrabold text-brand-dark group-hover:text-brand transition-colors truncate">
                                        {hl.label}
                                      </span>
                                      {hl.subtitle && (
                                        <span className="block text-xs text-ink-muted mt-0.5 truncate">
                                          {hl.subtitle}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <ChevronRight className="w-4 h-4 text-ink-muted group-hover:text-brand group-hover:translate-x-0.5 transition-all shrink-0" />
                                </a>
                              );
                            })}
                          </div>
                        ) : (
                          activeSubData.description && (
                            <p className="text-[15px] lg:text-base leading-relaxed font-medium text-brand-dark/85">
                              {activeSubData.description}
                            </p>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Mobile Dropdown Navigation Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden absolute left-0 right-0 top-full w-full z-50 bg-gradient-to-b from-white/97 via-white/95 to-white/92 backdrop-blur-[48px] border-t border-brand/10 shadow-[0_24px_60px_-20px_rgba(23,37,84,0.22)] max-h-[calc(100vh-60px)] overflow-y-auto">
            <div className="max-w-6xl mx-auto px-5 pt-5 pb-7 space-y-5">
              {navGroups.map((group, idx) => (
                <div
                  key={group.id}
                  className={idx > 0 ? 'pt-5 border-t border-brand/10' : undefined}
                >
                  <div className="flex items-center gap-2.5 mb-2.5">
                    <span
                      aria-hidden="true"
                      className="w-4 h-[2px] rounded-full bg-brand-gradient shrink-0"
                    />
                    <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-brand">
                      {group.title}
                    </p>
                  </div>

                  <ul className="border-l-2 border-brand/12 pl-4 ml-1.5 space-y-0.5">
                    {group.subitems.map((sub) => (
                      <li key={sub.label}>
                        <a
                          href={withBase(sub.href)}
                          onClick={(e) => handleSubitemClick(e, sub)}
                          className="group/mob min-h-[44px] flex items-center justify-between gap-3 py-1.5 text-[15.5px] font-semibold tracking-tight text-brand-dark hover:text-brand active:text-brand transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
                        >
                          <span className="inline-flex items-center gap-3">
                            <span
                              aria-hidden="true"
                              className="w-2.5 h-[1.5px] rounded-full bg-brand/40 group-hover/mob:w-4 group-hover/mob:bg-brand transition-all duration-200 shrink-0"
                            />
                            <span className="group-hover/mob:translate-x-0.5 transition-transform duration-200">
                              {sub.label}
                            </span>
                          </span>
                          <ChevronDown
                            aria-hidden="true"
                            className="w-3.5 h-3.5 -rotate-90 text-brand/30 group-hover/mob:text-brand group-hover/mob:translate-x-0.5 transition-all duration-200 shrink-0"
                          />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
        {/* Optional Page-Specific Secondary Header Bar */}
        {subHeader}
      </header>

      {/* Page Content */}
      <div id="contenido-principal" className="flex-1 flex flex-col">
        {children}
      </div>

      {/* Institutional Footer */}
      <footer className="w-full bg-brand-dark text-on-brand mt-auto border-t-[3px] border-accent">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-9 sm:py-14">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-7 sm:gap-10 lg:gap-12">
            {/* Brand Column */}
            <div className="col-span-2 lg:col-span-1 space-y-3.5 sm:space-y-5">
              <a
                href={withBase('/')}
                className="inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                aria-label="Inicio Fundación ULEP"
              >
                <img
                  src={withBase(media.logoFooter)}
                  alt="Fundación ULEP Logo"
                  className="h-9 sm:h-16 object-contain"
                />
              </a>
              <p className="text-[14px] text-on-brand/85 leading-relaxed max-w-sm">
                Comprometidos con la educación, el acompañamiento integral y el desarrollo social sostenible de nuestra comunidad.
              </p>
              <div className="flex items-center gap-4 pt-0.5">
                {[
                  { label: 'Facebook', icon: Facebook },
                  { label: 'Instagram', icon: Instagram },
                  { label: 'LinkedIn', icon: Linkedin },
                  { label: 'YouTube', icon: Youtube }
                ].map(({ label, icon: Icon }) => (
                  <a
                    key={label}
                    href="#"
                    onClick={(e) => e.preventDefault()}
                    aria-label={label}
                    className="inline-flex items-center justify-center p-1.5 text-on-brand/85 hover:text-accent transition-all duration-200 hover:-translate-y-0.5 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                  >
                    <Icon className="w-5 h-5" />
                  </a>
                ))}
              </div>
            </div>

            {/* Quick Navigation */}
            <div className="col-span-1">
              <h3 className="text-[14px] font-bold text-on-brand tracking-wide mb-3 sm:mb-4 pb-1.5 border-b border-white/25 inline-block">
                Navegación
              </h3>
              <ul className="space-y-2 sm:space-y-2.5 text-[14px]">
                {[
                  { label: 'Inicio', href: '/' },
                  { label: 'Estudiantes', href: '/estudiantes.html' },
                  { label: 'Empresa', href: '/empresa.html' },
                  { label: 'Trámites', href: '/tramites.html' },
                  { label: 'Transparencia', href: '/transparencia.html' }
                ].map((link) => (
                  <li key={link.label}>
                    <a
                      href={withBase(link.href)}
                      className="inline-block py-1 text-on-brand/85 hover:text-accent hover:underline underline-offset-4 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Services */}
            <div className="col-span-1">
              <h3 className="text-[14px] font-bold text-on-brand tracking-wide mb-3 sm:mb-4 pb-1.5 border-b border-white/25 inline-block">
                Servicios en Línea
              </h3>
              <ul className="space-y-2 sm:space-y-2.5 text-[14px]">
                {[
                  { label: 'Consulta tus Pagos', href: '/tramites.html#consulta-pagos' },
                  { label: 'Paz y Salvo', href: '/tramites.html#paz-y-salvo' },
                  { label: 'Donaciones', href: '/tramites.html#donaciones' },
                  { label: 'Diligencia tu PQRS', href: '/tramites.html#pqrs' },
                  { label: 'Preguntas Frecuentes', href: '/tramites.html#preguntas-frecuentes' }
                ].map((service) => (
                  <li key={service.label}>
                    <a
                      href={service.href ? withBase(service.href) : '#'}
                      onClick={service.href ? undefined : (e) => e.preventDefault()}
                      className="inline-block py-1 text-on-brand/85 hover:text-accent hover:underline underline-offset-4 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                    >
                      {service.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Contact Info */}
            <div className="col-span-2 lg:col-span-1">
              <h3 className="text-[14px] font-bold text-on-brand tracking-wide mb-3 sm:mb-4 pb-1.5 border-b border-white/25 inline-block">
                Contacto y Horarios
              </h3>
              <ul className="space-y-2.5 sm:space-y-3 text-[14px] text-on-brand/85">
                <li className="flex items-start gap-2.5 sm:gap-3">
                  <MapPin className="w-4 h-4 text-accent mt-0.5 flex-shrink-0" />
                  <span>{org.addressShort}</span>
                </li>
                <li className="flex items-start gap-2.5 sm:gap-3">
                  <Phone className="w-4 h-4 text-accent mt-0.5 flex-shrink-0" />
                  <span className="tabular-nums">{org.phonesDash}</span>
                </li>
                <li className="flex items-start gap-2.5 sm:gap-3">
                  <Mail className="w-4 h-4 text-accent mt-0.5 flex-shrink-0" />
                  <a
                    href={`mailto:${org.emailLegal}`}
                    className="hover:text-accent transition-colors break-all"
                  >
                    {org.emailLegal}
                  </a>
                </li>
                <li className="flex items-start gap-2.5 sm:gap-3">
                  <Clock className="w-4 h-4 text-accent mt-0.5 flex-shrink-0" />
                  <span>{org.schedule}</span>
                </li>
              </ul>
            </div>
          </div>

          {/* Bottom Copyright Bar */}
          <div className="mt-8 sm:mt-12 pt-5 sm:pt-6 border-t border-white/15 flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4 text-center sm:text-left text-[12.5px] text-on-brand/80">
            <p>
              <span className="text-accent font-semibold">©</span> {new Date().getFullYear()} Fundación ULEP. Todos los derechos reservados.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 leading-relaxed">
              <a
                href={withBase('/politica-privacidad.html')}
                className="hover:text-on-brand hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
              >
                Política de Privacidad y Tratamiento de Datos Personales
              </a>
              <span aria-hidden="true" className="text-accent font-bold">·</span>
              <a
                href={withBase('/terminos-de-uso.html')}
                className="hover:text-on-brand hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
              >
                Términos de Uso
              </a>
              <span aria-hidden="true" className="text-accent font-bold">·</span>
              <button
                type="button"
                onClick={() => setEmpresaChatOpen(true)}
                className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-on-brand/10 hover:bg-accent border border-white/15 hover:border-accent text-on-brand hover:text-ink font-semibold transition-all duration-200 hover:-translate-y-0.5 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Modo Empresa
              </button>
            </div>
          </div>
        </div>
      </footer>
      </div>

      <ConverticAccessibilityWidget />
      <LiveChatWidget />
      <EmpresaChatPortalModal
        isOpen={empresaChatOpen}
        onClose={() => setEmpresaChatOpen(false)}
      />
    </>
  );
}
