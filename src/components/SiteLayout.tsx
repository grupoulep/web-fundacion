import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronRight,
  Handshake,
  Lock,
  Menu,
  Scale,
  ShieldCheck,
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
  external?: boolean;
}

interface SectionVisualCard {
  label: string;
  subtitle: string;
  href: string;
  image: string;
}

interface SubItem {
  label: string;
  title: string;
  description: string;
  href: string;
  highlights: SectionHighlight[];
  showRedirects?: boolean;
  previewImage?: string;
  previewImageAlt?: string;
  previewImageContain?: boolean;
  previewCards?: SectionVisualCard[];
  primaryAction?: {
    label: string;
    href: string;
    external?: boolean;
  };
  secondaryAction?: {
    label: string;
    href: string;
    external?: boolean;
  };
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
          'Conoce nuestra misión educativa, nuestra trayectoria institucional y el impacto social que impulsamos desde Popayán para estudiantes, emprendedores y comunidades de toda Colombia.',
        href: '/',
        previewImage: '/assets/aistudio/1_44bf1e1f.png',
        previewImageAlt: 'Fundación ULEP — Educación, formación y desarrollo comunitario',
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
          'Tu aporte voluntario impulsa becas, programas de formación y oportunidades educativas. Dona en línea con Bold o escanea nuestro código QR Bre-B.',
        href: '/tramites.html#donaciones',
        previewImage: '/assets/aistudio/IMG_1797019804416_3f542513.png',
        previewImageAlt: 'Código QR Bre-B para donaciones a la Fundación ULEP',
        previewImageContain: true,
        highlights: [],
        primaryAction: {
          label: 'Donar en línea',
          href: '/tramites.html#donaciones'
        },
        secondaryAction: {
          label: 'Preguntas frecuentes',
          href: '/tramites.html#preguntas-frecuentes'
        }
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
          'Explora nuestros programas virtuales prácticos en negocios, emprendimiento y desarrollo productivo diseñados para impulsar tus habilidades.',
        href: '/estudiantes.html',
        highlights: [],
        previewCards: [
          {
            label: 'Construye tu Negocio',
            subtitle: 'Emprendimiento',
            href: '/estudiantes.html',
            image: '/assets/aistudio/Gemini_Generated_Image_a36yv5a36yv5a36y_df32dc59.jpeg'
          },
          {
            label: 'Escuela de Negocios desde Cero',
            subtitle: 'Administrativos',
            href: '/estudiantes.html',
            image: '/assets/aistudio/Gemini_Generated_Image_so5qapso5qapso5q_3ace9032.jpeg'
          },
          {
            label: 'Ruta Emprendedora 360',
            subtitle: 'Emprendimiento',
            href: '/estudiantes.html',
            image: '/assets/aistudio/Gemini_Generated_Image_3jed523jed523jed_091990e8.jpeg'
          }
        ],
        primaryAction: {
          label: 'Ver todos los cursos',
          href: '/estudiantes.html'
        },
        secondaryAction: {
          label: 'Ir al Campus Virtual',
          href: 'https://campus.fundacionulep.fun/',
          external: true
        }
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
          'Programas de formación corporativa, respaldo institucional y alianzas diseñadas para fortalecer a tus equipos de trabajo y potenciar el crecimiento organizacional.',
        href: '/empresa.html',
        previewImage: '/assets/aistudio/3_3ccb36be.png',
        previewImageAlt: 'Alianzas y convenios empresariales Fundación ULEP',
        highlights: []
      },
      {
        label: 'Proyectos',
        title: 'Proyectos de Impacto',
        description:
          'Iniciativas de impacto social, fortalecimiento a comercios y pymes, empleabilidad y desarrollo regional sostenible ejecutadas junto a aliados estratégicos.',
        href: '/empresa.html#proyectos',
        previewImage: '/assets/aistudio/1796353006411_d17574b7.jpg',
        previewImageAlt: 'Proyectos de impacto comunitario y empresarial Fundación ULEP',
        highlights: []
      },
      {
        label: 'Alianzas',
        title: 'Solicitar Alianza Estratégica',
        description:
          'Postula tu empresa u organización para formalizar alianzas estratégicas, convenios marco o capacitaciones a la medida con acompañamiento directo de nuestro equipo.',
        href: '/empresa.html#formulario-empresa',
        showRedirects: true,
        highlights: [
          {
            label: 'Formulario de Alianza',
            subtitle: 'Postula tu empresa u organización',
            href: '/empresa.html#formulario-empresa',
            icon: Handshake
          },
          {
            label: 'Beneficios y Alcance',
            subtitle: 'Conoce cómo trabajamos juntos',
            href: '/empresa.html#beneficios',
            icon: Building2
          },
          {
            label: 'Oferta de Formación',
            subtitle: 'Programas virtuales disponibles',
            href: '/estudiantes.html',
            icon: BookOpen
          },
          {
            label: 'Canal PQRS',
            subtitle: 'Solicitudes formales en línea',
            href: '/tramites.html#pqrs',
            icon: FileText
          }
        ]
      },
      {
        label: 'Transparencia',
        title: 'Transparencia y Control',
        description:
          'Consulta nuestra información institucional abierta: identidad jurídica, documentos públicos, política de protección de datos y canales de control.',
        href: '/transparencia.html',
        showRedirects: true,
        highlights: [
          {
            label: 'Identidad Jurídica',
            subtitle: 'NIT, registro y representación legal',
            href: '/transparencia.html#identidad-juridica',
            icon: Scale
          },
          {
            label: 'Documentos Públicos',
            subtitle: 'Estatutos e informes de gestión',
            href: '/transparencia.html#documentos-publicos',
            icon: FileCheck2
          },
          {
            label: 'Protección de Datos',
            subtitle: 'Tratamiento y habeas data',
            href: '/transparencia.html#proteccion-datos',
            icon: Lock
          },
          {
            label: 'Canales de Control',
            subtitle: 'Contacto y atención ciudadana',
            href: '/transparencia.html#canales-control',
            icon: ShieldCheck
          }
        ]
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
    activeGroupData?.subitems.find((sub) => sub.label === hoveredSubLabel) ??
    activeGroupData?.subitems[0] ??
    null;

  const closeAllMenus = () => {
    clearCloseTimeout();
    setMobileMenuOpen(false);
    setActiveDesktopGroup(null);
    setHoveredSubLabel(null);
  };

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

        {/* Unified Full-Width White Frosted Panel with Section Explanations, Images & Action Buttons */}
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
                <div className="flex items-stretch gap-8 lg:gap-12 min-h-[300px] lg:min-h-[340px] max-h-[62vh]">
                  {/* Left Column: Section Names */}
                  <div className="w-48 lg:w-56 shrink-0 border-r border-brand/15 pr-6 flex flex-col justify-center gap-3.5">
                    {activeGroupData.subitems.map((sub) => {
                      const isSubActive = activeSubData?.label === sub.label;
                      return (
                        <a
                          key={sub.label}
                          href={withBase(sub.href)}
                          onMouseEnter={() => setHoveredSubLabel(sub.label)}
                          onFocus={() => setHoveredSubLabel(sub.label)}
                          onClick={(e) => handleSubitemClick(e, sub)}
                          className={`inline-block w-fit py-1 text-lg lg:text-xl tracking-tight origin-left transition-all duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded ${
                            isSubActive
                              ? 'scale-110 font-bold text-brand'
                              : 'scale-100 font-semibold text-brand-dark hover:scale-110 hover:text-brand'
                          }`}
                        >
                          {sub.label}
                        </a>
                      );
                    })}
                  </div>

                  {/* Right Area: Contextual Explanation + Tailored Buttons or Images */}
                  <div className="flex-1 flex items-center text-left overflow-y-auto pr-1">
                    {activeSubData && (
                      <div className="w-full space-y-5 transition-all duration-200">
                        {/* Layout A: Visual Gallery Cards (e.g. Estudiantes -> Cursos) */}
                        {activeSubData.previewCards && activeSubData.previewCards.length > 0 ? (
                          <>
                            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
                              <div className="space-y-1 max-w-2xl">
                                <h3 className="text-lg font-extrabold text-brand-dark tracking-tight">
                                  {activeSubData.title}
                                </h3>
                                <p className="text-[14px] leading-relaxed text-brand-dark/80">
                                  {activeSubData.description}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {activeSubData.primaryAction && (
                                  <a
                                    href={withBase(activeSubData.primaryAction.href)}
                                    onClick={closeAllMenus}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand-dark hover:bg-brand text-white text-xs font-bold px-4 py-2.5 transition-colors cursor-pointer"
                                  >
                                    <span>{activeSubData.primaryAction.label}</span>
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                {activeSubData.secondaryAction && (
                                  <a
                                    href={activeSubData.secondaryAction.href}
                                    target={activeSubData.secondaryAction.external ? '_blank' : undefined}
                                    rel={
                                      activeSubData.secondaryAction.external
                                        ? 'noopener noreferrer'
                                        : undefined
                                    }
                                    onClick={closeAllMenus}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:border-brand/50 hover:bg-sky-50/60 text-brand-dark hover:text-brand text-xs font-bold px-4 py-2.5 transition-colors cursor-pointer"
                                  >
                                    <span>{activeSubData.secondaryAction.label}</span>
                                    {activeSubData.secondaryAction.external && (
                                      <ArrowUpRight className="w-3.5 h-3.5" />
                                    )}
                                  </a>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-3.5">
                              {activeSubData.previewCards.map((card) => (
                                <a
                                  key={card.label}
                                  href={withBase(card.href)}
                                  onClick={closeAllMenus}
                                  className="group rounded-xl overflow-hidden border border-slate-200/90 bg-white hover:border-brand/60 hover:shadow-md transition-all duration-200 flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                                >
                                  <div className="aspect-[16/10] w-full overflow-hidden bg-slate-100">
                                    <img
                                      src={withBase(card.image)}
                                      alt={card.label}
                                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                    />
                                  </div>
                                  <div className="p-3 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <span className="block text-[13px] font-extrabold text-brand-dark group-hover:text-brand transition-colors truncate">
                                        {card.label}
                                      </span>
                                      <span className="block text-[11.5px] text-ink-muted truncate mt-0.5">
                                        {card.subtitle}
                                      </span>
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-ink-muted group-hover:text-brand group-hover:translate-x-0.5 transition-all shrink-0" />
                                  </div>
                                </a>
                              ))}
                            </div>
                          </>
                        ) : activeSubData.previewImage ? (
                          /* Layout B: Explanation + Buttons on Left, Featured Image on Right */
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                            <div className="lg:col-span-7 space-y-4">
                              <div className="space-y-1.5">
                                <h3 className="text-lg font-extrabold text-brand-dark tracking-tight">
                                  {activeSubData.title}
                                </h3>
                                <p className="text-[14.5px] leading-relaxed font-medium text-brand-dark/80">
                                  {activeSubData.description}
                                </p>
                              </div>

                              {activeSubData.highlights.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  {activeSubData.highlights.map((hl) => {
                                    const HighlightIcon = hl.icon;
                                    return (
                                      <a
                                        key={hl.label}
                                        href={withBase(hl.href)}
                                        onClick={closeAllMenus}
                                        className="group w-full text-left rounded-xl border border-slate-200/85 bg-white/85 hover:border-brand/50 hover:bg-sky-50/50 px-3.5 py-2.5 transition-all duration-200 cursor-pointer flex items-center justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          {HighlightIcon && (
                                            <HighlightIcon className="w-4 h-4 text-brand shrink-0" />
                                          )}
                                          <div className="min-w-0">
                                            <span className="block text-[13px] font-bold text-brand-dark group-hover:text-brand truncate">
                                              {hl.label}
                                            </span>
                                            {hl.subtitle && (
                                              <span className="block text-[11.5px] text-ink-muted truncate">
                                                {hl.subtitle}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                        <ChevronRight className="w-3.5 h-3.5 text-ink-muted group-hover:text-brand shrink-0" />
                                      </a>
                                    );
                                  })}
                                </div>
                              )}

                              {(activeSubData.primaryAction || activeSubData.secondaryAction) && (
                                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                  {activeSubData.primaryAction && (
                                    <a
                                      href={withBase(activeSubData.primaryAction.href)}
                                      onClick={closeAllMenus}
                                      className="inline-flex items-center gap-2 rounded-xl bg-brand-dark hover:bg-brand text-white text-xs font-bold px-4 py-2.5 transition-colors cursor-pointer"
                                    >
                                      <span>{activeSubData.primaryAction.label}</span>
                                      <ArrowRight className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  {activeSubData.secondaryAction && (
                                    <a
                                      href={withBase(activeSubData.secondaryAction.href)}
                                      onClick={closeAllMenus}
                                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white hover:border-brand/50 hover:bg-sky-50/60 text-brand-dark hover:text-brand text-xs font-bold px-4 py-2.5 transition-colors cursor-pointer"
                                    >
                                      <span>{activeSubData.secondaryAction.label}</span>
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </div>
                              )}
                            </div>

                            <a
                              href={withBase(activeSubData.href)}
                              onClick={closeAllMenus}
                              className={`lg:col-span-5 group block rounded-2xl overflow-hidden border border-slate-200/90 shadow-sm hover:border-brand/50 hover:shadow-md transition-all duration-200 cursor-pointer ${
                                activeSubData.previewImageContain
                                  ? 'bg-white p-4 max-w-[230px] mx-auto'
                                  : 'bg-slate-100 aspect-[16/10]'
                              }`}
                            >
                              <img
                                src={withBase(activeSubData.previewImage)}
                                alt={activeSubData.previewImageAlt || activeSubData.title}
                                className={
                                  activeSubData.previewImageContain
                                    ? 'w-full h-auto max-h-[195px] object-contain mx-auto group-hover:scale-[1.03] transition-transform duration-300'
                                    : 'w-full h-full object-cover group-hover:scale-105 transition-transform duration-300'
                                }
                              />
                            </a>
                          </div>
                        ) : activeSubData.showRedirects && activeSubData.highlights.length > 0 ? (
                          /* Layout C: Action Buttons Grid (e.g. Trámites, Alianzas, Transparencia) */
                          <div className="space-y-4 max-w-3xl">
                            <div className="space-y-1">
                              <h3 className="text-lg font-extrabold text-brand-dark tracking-tight">
                                {activeSubData.title}
                              </h3>
                              <p className="text-[14px] leading-relaxed text-brand-dark/80">
                                {activeSubData.description}
                              </p>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              {activeSubData.highlights.map((hl) => {
                                const HighlightIcon = hl.icon;
                                return (
                                  <a
                                    key={hl.label}
                                    href={withBase(hl.href)}
                                    onClick={closeAllMenus}
                                    className="group w-full text-left rounded-xl border border-slate-200/80 bg-white/85 hover:border-brand/50 hover:bg-sky-50/50 px-4 py-3 transition-all duration-200 ease-out cursor-pointer flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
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
                          </div>
                        ) : (
                          activeSubData.description && (
                            <p className="text-[15px] lg:text-base leading-relaxed font-medium text-brand-dark/85 max-w-xl">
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
