import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  X,
  Image as ImageIcon,
  Award,
  Briefcase,
  Building2,
  FileCheck2,
  GraduationCap,
  Handshake,
  MonitorPlay,
  ExternalLink
} from 'lucide-react';
import SiteLayout from '../components/SiteLayout';
import ColombiaInteractiveMap from '../components/ColombiaInteractiveMap';
import { withBase } from '../security/paths';
import { getHomeData, getMediaData } from '../security/vault';

interface NewsEvent {
  image: string;
  date: string;
  title: string;
}

function parseStatNumber(raw: string) {
  const match = raw.match(/^([^0-9]*)([0-9.,]+)(.*)$/);
  if (!match) {
    return { prefix: '', target: 0, suffix: raw, useDotSeparator: false, hasNumber: false };
  }
  const [, prefix, numPart, suffix] = match;
  const useDotSeparator = numPart.includes('.');
  const target = parseInt(numPart.replace(/[.,]/g, ''), 10) || 0;
  return { prefix, target, suffix, useDotSeparator, hasNumber: true };
}

function formatStatNumber(
  value: number,
  parsed: ReturnType<typeof parseStatNumber>
): string {
  if (!parsed.hasNumber) return parsed.suffix;
  const formatted = parsed.useDotSeparator
    ? value.toLocaleString('es-CO')
    : String(value);
  return `${parsed.prefix}${formatted}${parsed.suffix}`;
}

export default function HomePage() {
  const homeData = getHomeData();
  const media = getMediaData();
  const carouselImages = [
    {
      url: withBase('/assets/aistudio/1_44bf1e1f.png'),
      title: 'La Fundación ULEP',
      subtitle: 'Educación, formación y desarrollo comunitario'
    },
    {
      url: withBase('/assets/aistudio/1796923723081_70336589.jpg'),
      title: '¡Ahora recibe tus regalías por MOVii o dale!',
      subtitle: 'Recibe el pago de tus regalías de manera rápida, fácil y directa en tu cuenta digital.'
    },
    {
      url: withBase('/assets/aistudio/3_3ccb36be.png'),
      title: 'Alegra, nuestros aliados en Contabilidad Inteligente',
      subtitle: 'Alianza La Fundación ULEP y Alegra'
    }
  ];
  const newsImageOverrides = [
    '/assets/aistudio/1796353006411_d17574b7.jpg',
    '/assets/aistudio/1796352990426_648514ab.jpg'
  ];
  const eventsData: NewsEvent[] = homeData.events.map((item, index) => ({
    ...item,
    image: withBase(newsImageOverrides[index] ?? item.image)
  }));
  const welcomeTimeline = homeData.timeline;

  const featuredCourses = [
    {
      title: 'Construye tu Negocio',
      summary: 'Estructura tu idea de emprendimiento, define tu propuesta de valor y da tus primeros pasos con bases sólidas.',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_a36yv5a36yv5a36y_df32dc59.jpeg')
    },
    {
      title: 'Escuela de Negocios desde Cero',
      summary: 'Aprende organización administrativa, finanzas básicas y gestión práctica para liderar proyectos sostenibles.',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_so5qapso5qapso5q_3ace9032.jpeg')
    },
    {
      title: 'Laboratorio de Empresa Local',
      summary: 'Fortalece comercios y emprendimientos locales con herramientas reales de ventas, operación y crecimiento.',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_ca9aeeca9aeeca9a_0f6dffb5.jpeg')
    },
    {
      title: 'Ruta Emprendedora 360',
      summary: 'Recorre todo el ciclo del emprendedor: planeación, validación de clientes y proyección estratégica.',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_3jed523jed523jed_091990e8.jpeg')
    },
    {
      title: 'De la Idea a la Práctica',
      summary: 'Transforma proyectos académicos o personales en iniciativas ejecutables paso a paso.',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_hybvoshybvoshybv_ccc10575.jpeg')
    }
  ];

  const institutionalPillars = [
    {
      icon: Briefcase,
      title: 'Formación 100% práctica',
      description:
        'Contenidos aplicables desde el primer día para impulsar emprendimientos, empleabilidad y habilidades de gestión.'
    },
    {
      icon: MonitorPlay,
      title: 'Campus Virtual accesible',
      description:
        'Estudia a tu ritmo desde Popayán o cualquier municipio de Colombia con aulas digitales y guías claras.'
    },
    {
      icon: Award,
      title: 'Respaldo y trámites ágiles',
      description:
        'Consulta de pagos, solicitud de Paz y Salvo en línea y atención institucional transparente por canales oficiales.'
    },
    {
      icon: Handshake,
      title: 'Alianzas con impacto social',
      description:
        'Convenios empresariales, proyectos comunitarios y aliados estratégicos que amplían las oportunidades reales.'
    }
  ];

  const quickPortals = [
    {
      icon: GraduationCap,
      title: 'Cursos Disponibles',
      description:
        'Explora nuestra oferta de emprendimiento y gestión e inscríbete en línea en pocos minutos.',
      cta: 'Ver cursos',
      href: withBase('/estudiantes.html'),
      external: false
    },
    {
      icon: MonitorPlay,
      title: 'Campus Virtual',
      description:
        'Ingresa directamente a tus aulas virtuales, actividades académicas y materiales de estudio.',
      cta: 'Ir al Campus',
      href: 'https://campus.fundacionulep.fun/',
      external: true
    },
    {
      icon: Building2,
      title: 'Convenios Empresariales',
      description:
        'Diseñamos programas de capacitación y alianzas educativas a la medida para organizaciones.',
      cta: 'Conocer alianzas',
      href: withBase('/empresa.html'),
      external: false
    },
    {
      icon: FileCheck2,
      title: 'Trámites en Línea',
      description:
        'Consulta tus pagos, descarga o solicita tu Paz y Salvo por cédula y radica PQRS fácilmente.',
      cta: 'Gestionar trámites',
      href: withBase('/tramites.html'),
      external: false
    }
  ];

  const homeFaqs = [
    {
      question: '¿Cómo puedo inscribirme en un curso de La Fundación ULEP?',
      answer:
        'Ingresa a la sección Cursos, elige el programa de tu interés (como Construye tu Negocio, Escuela de Negocios desde Cero o Ruta Emprendedora 360) y haz clic en Inscribirme para completar tu preinscripción en línea.'
    },
    {
      question: '¿Cómo ingreso al Campus Virtual de La Fundación ULEP?',
      answer:
        'Puedes acceder directamente haciendo clic en el botón Campus ubicado en la parte superior del menú principal o visitando https://campus.fundacionulep.fun/ con tus credenciales asignadas.'
    },
    {
      question: '¿Cómo consulto mis pagos o solicito un Paz y Salvo?',
      answer:
        'Dirígete a la sección Trámites en nuestro sitio web. Allí puedes consultar tu estado de pagos y gestionar la solicitud de Paz y Salvo ingresando tu número de documento de identidad.'
    },
    {
      question: '¿Los cursos de La Fundación ULEP están disponibles en toda Colombia?',
      answer:
        'Sí. Aunque nuestra sede principal está en Popayán, Cauca, nuestros programas virtuales permiten que estudiantes y emprendedores de cualquier departamento de Colombia participen sin barreras geográficas.'
    },
    {
      question: '¿Cómo puede mi empresa establecer un convenio con La Fundación ULEP?',
      answer:
        'En la sección Empresa puedes conocer los beneficios institucionales, revisar proyectos vigentes y enviar una solicitud formal de convenio marco o capacitación corporativa.'
    }
  ];

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isCarouselPaused, setIsCarouselPaused] = useState(false);
  const [failedEventImages, setFailedEventImages] = useState<Record<number, boolean>>({});
  const [selectedEvent, setSelectedEvent] = useState<NewsEvent | null>(null);
  const [activeStep, setActiveStep] = useState(0);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const timelineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const statsSectionRef = useRef<HTMLElement | null>(null);
  const [hasAnimatedStats, setHasAnimatedStats] = useState(false);
  const [animatedStatValues, setAnimatedStatValues] = useState<number[]>(() =>
    homeData.stats.map(() => 0)
  );

  // Trigger stats count-up from 0 when #cifras enters the viewport
  useEffect(() => {
    const section = statsSectionRef.current;
    if (!section || hasAnimatedStats) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      setAnimatedStatValues(homeData.stats.map((s) => parseStatNumber(s.value).target));
      setHasAnimatedStats(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setHasAnimatedStats(true);
          observer.disconnect();
        }
      },
      { threshold: 0.25 }
    );

    observer.observe(section);
    return () => observer.disconnect();
  }, [hasAnimatedStats, homeData.stats]);

  // Smoothly animate each stat from 0 to its target value, repeating every 5 seconds
  useEffect(() => {
    if (!hasAnimatedStats) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const targets = homeData.stats.map((s) => parseStatNumber(s.value).target);
    if (prefersReducedMotion) {
      setAnimatedStatValues(targets);
      return;
    }

    let rafId = 0;
    let restartTimerId = 0;
    const duration = 2600;
    const stagger = 160;
    const repeatDelay = 5000;

    const startCycle = () => {
      const startTime = performance.now();
      setAnimatedStatValues(targets.map(() => 0));

      const step = (now: number) => {
        let allDone = true;
        const nextValues = targets.map((target, index) => {
          const elapsed = now - startTime - index * stagger;
          if (elapsed <= 0) {
            allDone = false;
            return 0;
          }
          const progress = Math.min(elapsed / duration, 1);
          if (progress < 1) allDone = false;
          const eased = 1 - Math.pow(1 - progress, 3);
          return Math.round(eased * target);
        });

        setAnimatedStatValues(nextValues);
        if (!allDone) {
          rafId = window.requestAnimationFrame(step);
        } else {
          restartTimerId = window.setTimeout(startCycle, repeatDelay);
        }
      };

      rafId = window.requestAnimationFrame(step);
    };

    startCycle();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(restartTimerId);
    };
  }, [hasAnimatedStats, homeData.stats]);

  // Auto-advance top banner every 5 seconds unless paused by clicking the banner
  useEffect(() => {
    if (carouselImages.length <= 1 || isCarouselPaused) return;
    const timer = setInterval(() => {
      setCurrentIndex((prevIndex) => (prevIndex + 1) % carouselImages.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [carouselImages.length, isCarouselPaused, currentIndex]);

  // Smoothly progress vertical timeline as the user scrolls through milestones
  useEffect(() => {
    const elements = timelineRefs.current;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const idx = Number(entry.target.getAttribute('data-step-index'));
            if (!Number.isNaN(idx)) {
              setActiveStep(idx);
            }
          }
        });
      },
      { rootMargin: '-30% 0px -45% 0px', threshold: 0.1 }
    );

    elements.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  // Allow closing news preview modal with Escape key
  useEffect(() => {
    if (!selectedEvent) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedEvent(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedEvent]);

  const prevSlide = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setCurrentIndex((prevIndex) => (prevIndex === 0 ? carouselImages.length - 1 : prevIndex - 1));
  };

  const nextSlide = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setCurrentIndex((prevIndex) => (prevIndex + 1) % carouselImages.length);
  };

  const toggleCarouselPause = () => {
    setIsCarouselPaused((prev) => !prev);
  };

  return (
    <SiteLayout>
      <main className="w-full flex-1 bg-white">
        {/* Panel 1: Main Banner Carousel */}
        <section className="w-full bg-white">
          <div className="w-full">
            <div
              onClick={toggleCarouselPause}
              role="button"
              tabIndex={0}
              aria-pressed={isCarouselPaused}
              aria-label={isCarouselPaused ? 'Reanudar presentación' : 'Pausar presentación'}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  toggleCarouselPause();
                }
              }}
              className="relative w-full aspect-[4000/1500] overflow-hidden bg-white group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              {carouselImages.map((slide, index) => (
                <div
                  key={slide.url}
                  className={`absolute inset-0 transition-opacity duration-700 ease-in-out ${
                    index === currentIndex ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                  }`}
                >
                  <img
                    src={slide.url}
                    alt={slide.title}
                    width={4000}
                    height={1500}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover aspect-[4000/1500] select-none"
                  />
                </div>
              ))}

              {carouselImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={prevSlide}
                    aria-label="Anterior"
                    className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-20 w-8 h-8 sm:w-11 sm:h-11 rounded-full bg-blue-950/65 hover:bg-blue-950/90 text-white hover:text-sky-200 flex items-center justify-center transition-all duration-200 opacity-80 group-hover:opacity-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                  >
                    <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={nextSlide}
                    aria-label="Siguiente"
                    className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-20 w-8 h-8 sm:w-11 sm:h-11 rounded-full bg-blue-950/65 hover:bg-blue-950/90 text-white hover:text-sky-200 flex items-center justify-center transition-all duration-200 opacity-80 group-hover:opacity-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                  >
                    <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Panel 2: ULEP en Cifras */}
        <section
          id="cifras"
          ref={statsSectionRef}
          className="scroll-mt-18 sm:scroll-mt-24 relative overflow-hidden w-full bg-slate-50 border-y border-slate-200 py-10 sm:py-16"
        >
          <img
            src={withBase(media.patternBg)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none hidden sm:block absolute left-0 top-1/2 -translate-y-1/2 h-[125%] w-auto max-w-none object-contain opacity-[0.12] mix-blend-multiply"
          />
          <img
            src={withBase(media.patternBg)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none hidden sm:block absolute right-0 top-1/2 -translate-y-1/2 h-[125%] w-auto max-w-none object-contain -scale-x-100 opacity-[0.12] mix-blend-multiply"
          />

          <div className="relative z-10 max-w-6xl mx-auto px-5 sm:px-8">
            <div className="text-center max-w-2xl mx-auto mb-6 sm:mb-10">
              <p className="text-[12px] sm:text-[13px] font-semibold text-sky-600 mb-1.5 sm:mb-2">
                <span aria-hidden="true" className="inline-block w-3.5 sm:w-4 h-0.5 bg-sky-400 align-middle mr-1.5 sm:mr-2" />
                Impacto institucional
                <span aria-hidden="true" className="inline-block w-3.5 sm:w-4 h-0.5 bg-sky-400 align-middle ml-1.5 sm:ml-2" />
              </p>
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl lg:text-[2.125rem] font-extrabold text-blue-950 tracking-tight text-balance">
                La Fundación ULEP en cifras
              </h2>
              <div
                aria-hidden="true"
                className="w-12 sm:w-14 h-1 rounded-full bg-gradient-to-r from-sky-300 to-blue-500 mx-auto mt-2.5 sm:mt-3"
              />
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-8 lg:gap-0 lg:divide-x lg:divide-sky-200">
              {homeData.stats.map((stat, statIndex) => {
                const parsed = parseStatNumber(stat.value);
                const displayText = formatStatNumber(
                  animatedStatValues[statIndex] ?? 0,
                  parsed
                );
                return (
                  <div
                    key={stat.label}
                    className="text-center rounded-xl sm:rounded-none bg-white sm:bg-transparent border border-slate-200/80 sm:border-0 px-3.5 py-4 sm:px-6 sm:py-3"
                  >
                    <div
                      className="cifra-float"
                      style={{ animationDelay: `${statIndex * 0.45}s` }}
                    >
                      <p className="font-display text-[1.75rem] leading-none sm:text-4xl lg:text-5xl font-extrabold text-blue-700 tabular-nums tracking-tight">
                        {displayText.split(/([+%])/).map((part, i) =>
                          part === '+' || part === '%' ? (
                            <span key={i} className="text-sky-400">
                              {part}
                            </span>
                          ) : (
                            <React.Fragment key={i}>{part}</React.Fragment>
                          )
                        )}
                      </p>
                      <p className="text-[13px] sm:text-[15px] font-semibold text-blue-950 mt-2 leading-snug">
                        {stat.label}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Panel 3: Welcome Journey Timeline */}
        <section
          id="bienvenida"
          className="scroll-mt-18 sm:scroll-mt-24 relative overflow-hidden w-full bg-white py-10 sm:py-20"
        >
          <img
            src={withBase(media.patternBg)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none hidden md:block absolute left-0 top-10 h-[480px] w-auto max-w-none object-contain opacity-[0.1] mix-blend-multiply"
          />
          <img
            src={withBase(media.patternBg)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none hidden md:block absolute right-0 bottom-6 h-[480px] w-auto max-w-none object-contain -scale-x-100 opacity-[0.1] mix-blend-multiply"
          />

          <div className="relative z-10 max-w-5xl mx-auto px-5 sm:px-8">
            <div className="text-center max-w-2xl mx-auto mb-7 sm:mb-12">
              <p className="text-[12px] sm:text-[13px] font-semibold text-sky-600 mb-1.5 sm:mb-2">
                <span aria-hidden="true" className="inline-block w-3.5 sm:w-4 h-0.5 bg-sky-400 align-middle mr-1.5 sm:mr-2" />
                Formación con propósito
                <span aria-hidden="true" className="inline-block w-3.5 sm:w-4 h-0.5 bg-sky-400 align-middle ml-1.5 sm:ml-2" />
              </p>
              <h1 className="text-[1.625rem] leading-[1.18] sm:text-4xl lg:text-[2.75rem] font-extrabold text-blue-950 tracking-tight text-balance">
                Bienvenidos a <span className="text-blue-600">La Fundación</span>{' '}
                <span className="text-sky-500">ULEP</span>
              </h1>
              <div
                aria-hidden="true"
                className="w-12 sm:w-16 h-1 rounded-full bg-gradient-to-r from-sky-300 to-blue-500 mx-auto mt-3 sm:mt-4"
              />
              <p className="text-[15px] sm:text-base lg:text-[1.0625rem] text-slate-600 mt-3 sm:mt-4 leading-relaxed">
                Recorre el camino hacia tus metas y descubre cómo nuestros programas impulsan tu
                crecimiento académico y profesional.
              </p>
            </div>

            {/* Vertical Timeline Container */}
            <div className="relative py-1 sm:py-2">
              <div
                aria-hidden="true"
                className="absolute left-4 sm:left-5 md:left-1/2 md:-translate-x-1/2 top-5 bottom-5 sm:top-6 sm:bottom-6 w-0.5 bg-slate-200"
              />
              <div
                aria-hidden="true"
                className="absolute left-4 sm:left-5 md:left-1/2 md:-translate-x-1/2 top-5 bottom-5 sm:top-6 sm:bottom-6 w-0.5 bg-gradient-to-b from-sky-300 via-sky-500 to-blue-700 origin-top transition-transform duration-300 ease-out"
                style={{
                  transform: `scaleY(${
                    welcomeTimeline.length > 1 ? activeStep / (welcomeTimeline.length - 1) : 1
                  })`
                }}
              />

              <div className="space-y-3.5 sm:space-y-7 md:space-y-10">
                {welcomeTimeline.map((item, idx) => {
                  const isActive = idx === activeStep;
                  const isCompleted = idx <= activeStep;
                  const isLeft = idx % 2 === 0;

                  return (
                    <div
                      key={item.step}
                      className="relative grid grid-cols-1 md:grid-cols-2 items-center gap-3 sm:gap-4 md:gap-12"
                    >
                      <button
                        type="button"
                        onClick={() => setActiveStep(idx)}
                        aria-label={`Paso ${item.step}: ${item.title}`}
                        className={`absolute left-4 sm:left-5 md:left-1/2 -translate-x-1/2 z-10 w-8 h-8 sm:w-10 sm:h-10 rounded-full border-2 flex items-center justify-center text-[11px] sm:text-xs font-extrabold tabular-nums transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 ${
                          isActive
                            ? 'bg-sky-400 border-sky-500 text-white scale-105 sm:scale-110 shadow-sm'
                            : isCompleted
                            ? 'bg-blue-950 border-sky-400 text-sky-200'
                            : 'bg-white border-slate-300 text-slate-500 hover:border-sky-400 hover:text-blue-950'
                        }`}
                      >
                        {item.step}
                      </button>

                      <div
                        className={`pl-11 sm:pl-14 md:pl-0 ${
                          isLeft
                            ? 'md:col-start-1 md:pr-8 md:text-right'
                            : 'md:col-start-2 md:pl-8 md:text-left'
                        }`}
                      >
                        <button
                          ref={(el) => {
                            timelineRefs.current[idx] = el;
                          }}
                          data-step-index={idx}
                          type="button"
                          onClick={() => setActiveStep(idx)}
                          className={`w-full text-left ${
                            isLeft ? 'md:text-right' : 'md:text-left'
                          } rounded-xl p-4 sm:p-6 border transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                            isActive
                              ? 'bg-white border-sky-400 shadow-sm'
                              : 'bg-slate-50/70 border-slate-200 hover:border-sky-300 hover:bg-sky-50/40'
                          }`}
                        >
                          <h3 className="text-[15.5px] sm:text-lg font-bold text-blue-950 leading-snug">
                            {item.title}
                          </h3>
                          <p className="text-[14px] sm:text-[15px] text-slate-600 mt-1.5 sm:mt-2 leading-relaxed">
                            {item.message}
                          </p>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Panel 4: News and Announcements */}
        <section
          id="noticias"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-slate-50 border-y border-slate-200 py-10 sm:py-20"
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="text-center max-w-2xl mx-auto mb-6 sm:mb-10">
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl lg:text-[2.125rem] font-extrabold text-blue-950 tracking-tight text-balance">
                Noticias <span className="text-sky-500">y</span> novedades
              </h2>
              <div
                aria-hidden="true"
                className="w-12 sm:w-14 h-1 rounded-full bg-gradient-to-r from-sky-300 to-blue-500 mx-auto mt-2.5 sm:mt-3"
              />
            </div>

            <div className="max-w-md sm:max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-8">
              {eventsData.map((event, idx) => (
                <article
                  key={event.title}
                  className="bg-white rounded-xl sm:rounded-2xl border border-slate-200 overflow-hidden flex flex-col transition-colors duration-200 hover:border-sky-300"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedEvent(event)}
                    aria-label={`Ampliar imagen: ${event.title}`}
                    className="group relative w-full aspect-[4/5] sm:aspect-[3/4] overflow-hidden bg-blue-950 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                  >
                    {failedEventImages[idx] ? (
                      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-blue-100">
                        <ImageIcon className="w-8 h-8 mb-2 text-sky-300 opacity-90" />
                        <span className="text-sm font-semibold">{event.title}</span>
                      </div>
                    ) : (
                      <img
                        src={event.image}
                        alt={event.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedEventImages((prev) => ({ ...prev, [idx]: true }))
                        }
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    )}
                  </button>

                  <div className="p-4 sm:p-6 flex flex-col flex-1 justify-between gap-3 sm:gap-4">
                    <div>
                      <p className="text-[12px] sm:text-[13px] font-medium text-slate-500 tabular-nums">
                        <span className="text-sky-600 font-semibold">{event.date}</span>{' '}
                        <span aria-hidden="true" className="text-sky-400 font-bold">
                          ·
                        </span>{' '}
                        La Fundación ULEP
                      </p>
                      <h3 className="text-[16px] sm:text-lg font-bold text-blue-950 mt-1 sm:mt-1.5 leading-snug">
                        {event.title}
                      </h3>
                    </div>

                    <div>
                      <button
                        type="button"
                        onClick={() => setSelectedEvent(event)}
                        className="inline-flex items-center gap-1.5 min-h-[40px] text-[14px] font-semibold text-blue-700 hover:text-sky-600 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 rounded"
                      >
                        <span>Ver publicación</span>
                        <ArrowRight className="w-4 h-4 text-sky-500" />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Panel 5: Nationwide Educational Reach */}
        <section
          id="cobertura"
          className="scroll-mt-18 sm:scroll-mt-24 relative overflow-hidden w-full bg-white py-10 sm:py-20"
        >
          <img
            src={withBase(media.patternBg)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none hidden sm:block absolute right-0 top-1/2 -translate-y-1/2 h-[105%] w-auto max-w-none object-contain -scale-x-100 opacity-[0.12] mix-blend-multiply"
          />

          <div className="relative z-10 max-w-6xl mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-7 sm:gap-10 lg:gap-14 items-center">
            {/* Left Side: Interactive Map of Colombia */}
            <div className="lg:col-span-5 flex items-center justify-center">
              <ColombiaInteractiveMap mapSrc={withBase(media.colombiaMap)} />
            </div>

            {/* Right Side: Inspirational Nationwide Message */}
            <div className="lg:col-span-7 text-center lg:text-left">
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl lg:text-[2.45rem] font-extrabold text-blue-950 tracking-tight text-balance">
                La educación no conoce fronteras<span className="text-sky-500">:</span> llega a
                cada rincón de{' '}
                <span className="text-sky-600 underline decoration-sky-300 decoration-[3px] sm:decoration-4 underline-offset-4">
                  Colombia
                </span>
              </h2>
              <p className="text-[14.5px] sm:text-base lg:text-[1.0625rem] text-slate-600 mt-3.5 sm:mt-5 leading-relaxed max-w-2xl mx-auto lg:mx-0">
                En La Fundación ULEP creemos que el talento está presente en todo el territorio y
                que las oportunidades deben llegar hasta donde están las personas. A través de
                nuestros programas virtuales, formación para el trabajo y proyectos sociales,
                acercamos conocimiento, acompañamiento y futuro a cada municipio del país.
              </p>

              <div className="mt-6 sm:mt-8 pt-5 sm:pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-6 text-left">
                <div className="rounded-xl sm:rounded-none bg-slate-50 sm:bg-transparent border border-slate-200/70 sm:border-0 p-4 sm:p-0">
                  <div aria-hidden="true" className="w-8 sm:w-9 h-1 rounded-full bg-sky-300 mb-2" />
                  <p className="font-display text-[15px] font-bold text-blue-950">Modalidad virtual</p>
                  <p className="text-[13.5px] sm:text-[14px] text-slate-600 mt-1 leading-relaxed">
                    Aulas digitales accesibles desde cualquier municipio.
                  </p>
                </div>
                <div className="rounded-xl sm:rounded-none bg-slate-50 sm:bg-transparent border border-slate-200/70 sm:border-0 p-4 sm:p-0">
                  <div aria-hidden="true" className="w-8 sm:w-9 h-1 rounded-full bg-sky-400 mb-2" />
                  <p className="font-display text-[15px] font-bold text-blue-950">Origen regional</p>
                  <p className="text-[13.5px] sm:text-[14px] text-slate-600 mt-1 leading-relaxed">
                    Impulsando el desarrollo desde Popayán, Cauca.
                  </p>
                </div>
                <div className="rounded-xl sm:rounded-none bg-slate-50 sm:bg-transparent border border-slate-200/70 sm:border-0 p-4 sm:p-0">
                  <div aria-hidden="true" className="w-8 sm:w-9 h-1 rounded-full bg-blue-400 mb-2" />
                  <p className="font-display text-[15px] font-bold text-blue-950">Sin barreras</p>
                  <p className="text-[13.5px] sm:text-[14px] text-slate-600 mt-1 leading-relaxed">
                    Formación continua pensada para transformar vidas.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Panel 6: Featured Courses Showcase */}
        <section
          id="programas"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-slate-50 border-y border-slate-200 py-10 sm:py-20"
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="text-center max-w-2xl mx-auto mb-6 sm:mb-10">
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl lg:text-[2.125rem] font-extrabold text-blue-950 tracking-tight text-balance">
                Programas <span className="text-sky-500">y</span> cursos destacados
              </h2>
              <div
                aria-hidden="true"
                className="w-12 sm:w-14 h-1 rounded-full bg-gradient-to-r from-sky-300 to-blue-500 mx-auto mt-2.5 sm:mt-3"
              />
              <p className="text-[14.5px] sm:text-[15.5px] text-slate-600 mt-3 leading-relaxed">
                Formación práctica en emprendimiento, gestión empresarial y desarrollo de proyectos
                para impulsar tu crecimiento profesional en Colombia.
              </p>
            </div>

            <div className="flex overflow-x-auto snap-x snap-mandatory gap-3.5 -mx-5 px-5 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0 sm:pb-0 sm:overflow-visible sm:grid sm:grid-cols-2 lg:grid-cols-5 sm:gap-5">
              {featuredCourses.map((course) => (
                <article
                  key={course.title}
                  className="w-[235px] shrink-0 snap-start sm:w-auto bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between transition-all duration-200 hover:border-sky-300 hover:-translate-y-0.5"
                >
                  <div className="w-full aspect-[4/5] sm:aspect-[3/4] bg-slate-100 overflow-hidden">
                    <img
                      src={course.image}
                      alt={`Curso ${course.title} - La Fundación ULEP`}
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                    />
                  </div>
                  <div className="p-3.5 sm:p-4 flex flex-col flex-1 justify-between gap-3">
                    <div>
                      <h3 className="text-[14.5px] sm:text-[15px] font-bold text-blue-950 leading-snug">
                        {course.title}
                      </h3>
                      <p className="text-[13px] text-slate-600 mt-1.5 leading-relaxed line-clamp-3">
                        {course.summary}
                      </p>
                    </div>
                    <a
                      href={withBase('/estudiantes.html#cursos')}
                      className="inline-flex items-center gap-1 min-h-[36px] text-[13px] font-bold text-blue-700 hover:text-sky-600 transition-colors pt-0.5"
                    >
                      <span>Inscribirme</span>
                      <ArrowRight className="w-3.5 h-3.5 text-sky-500" />
                    </a>
                  </div>
                </article>
              ))}
            </div>

            <div className="mt-7 sm:mt-10 flex flex-col sm:flex-row items-center justify-center gap-3">
              <a
                href={withBase('/estudiantes.html')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-600 text-white text-[14px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              >
                <span>Explorar todos los cursos</span>
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href="https://campus.fundacionulep.fun/"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-lg bg-white hover:bg-sky-50 text-blue-950 border border-slate-200 hover:border-sky-300 text-[14px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2"
              >
                <span>Ingresar al Campus Virtual</span>
                <ExternalLink className="w-4 h-4 text-sky-500" />
              </a>
            </div>
          </div>
        </section>

        {/* Panel 7: Why Choose Fundación ULEP */}
        <section
          id="beneficios-ulep"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-white py-10 sm:py-20"
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="text-center max-w-2xl mx-auto mb-6 sm:mb-10">
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl lg:text-[2.125rem] font-extrabold text-blue-950 tracking-tight text-balance">
                ¿Por qué elegir a <span className="text-blue-700">La Fundación</span>{' '}
                <span className="text-sky-500">ULEP</span>?
              </h2>
              <div
                aria-hidden="true"
                className="w-12 sm:w-14 h-1 rounded-full bg-gradient-to-r from-sky-300 to-blue-500 mx-auto mt-2.5 sm:mt-3"
              />
              <p className="text-[14.5px] sm:text-[15.5px] text-slate-600 mt-3 leading-relaxed">
                Unimos formación pertinente, acompañamiento cercano y gestión transparente para
                generar oportunidades educativas reales en todo el país.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-6">
              {institutionalPillars.map(({ icon: Icon, title, description }) => (
                <article
                  key={title}
                  className="rounded-xl bg-slate-50 border border-slate-200 p-4 sm:p-6 flex flex-col gap-2.5 sm:gap-3 transition-colors duration-200 hover:border-sky-300 hover:bg-white"
                >
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-lg bg-blue-700/10 text-blue-700 flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-[15.5px] sm:text-base font-bold text-blue-950 leading-snug">{title}</h3>
                  <p className="text-[14px] text-slate-600 leading-relaxed">{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Panel 8: Quick Access Portals Hub (Reinforces Google Sitelinks & Discovery) */}
        <section
          id="servicios-rapidos"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-slate-50 border-y border-slate-200 py-10 sm:py-20"
        >
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="text-center max-w-2xl mx-auto mb-6 sm:mb-10">
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl lg:text-[2.125rem] font-extrabold text-blue-950 tracking-tight text-balance">
                Portales <span className="text-sky-500">y</span> servicios en línea
              </h2>
              <div
                aria-hidden="true"
                className="w-12 sm:w-14 h-1 rounded-full bg-gradient-to-r from-sky-300 to-blue-500 mx-auto mt-2.5 sm:mt-3"
              />
              <p className="text-[14.5px] sm:text-[15.5px] text-slate-600 mt-3 leading-relaxed">
                Accede de forma directa a nuestros canales oficiales de formación, gestión
                estudiantil y alianzas corporativas.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-6">
              {quickPortals.map(({ icon: Icon, title, description, cta, href, external }) => (
                <a
                  key={title}
                  href={href}
                  target={external ? '_blank' : undefined}
                  rel={external ? 'noopener noreferrer' : undefined}
                  className="group bg-white rounded-xl border border-slate-200 p-4 sm:p-6 flex flex-col justify-between gap-3.5 sm:gap-4 transition-all duration-200 hover:border-blue-500 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <div>
                    <div className="w-10 h-10 rounded-lg bg-sky-50 border border-sky-200/70 text-blue-700 flex items-center justify-center mb-3.5 group-hover:bg-blue-700 group-hover:text-white transition-colors">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="text-[15.5px] sm:text-base font-bold text-blue-950 group-hover:text-blue-700 transition-colors">
                      {title}
                    </h3>
                    <p className="text-[14px] text-slate-600 mt-1.5 leading-relaxed">
                      {description}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[13.5px] sm:text-sm font-bold text-blue-700 group-hover:text-sky-600">
                    <span>{cta}</span>
                    {external ? (
                      <ExternalLink className="w-3.5 h-3.5 text-sky-500" />
                    ) : (
                      <ArrowRight className="w-4 h-4 text-sky-500 transition-transform duration-200 group-hover:translate-x-1" />
                    )}
                  </span>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* Panel 9: Institutional FAQ (Matches FAQPage Schema.org Rich Results) */}
        <section
          id="faq-inicio"
          className="scroll-mt-18 sm:scroll-mt-24 w-full bg-white py-10 sm:py-20"
        >
          <div className="max-w-4xl mx-auto px-5 sm:px-8">
            <div className="text-center max-w-2xl mx-auto mb-6 sm:mb-10">
              <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl lg:text-[2.125rem] font-extrabold text-blue-950 tracking-tight text-balance">
                Preguntas <span className="text-sky-500">frecuentes</span>
              </h2>
              <div
                aria-hidden="true"
                className="w-12 sm:w-14 h-1 rounded-full bg-gradient-to-r from-sky-300 to-blue-500 mx-auto mt-2.5 sm:mt-3"
              />
              <p className="text-[14.5px] sm:text-[15.5px] text-slate-600 mt-3 leading-relaxed">
                Resolvemos de forma clara las consultas más habituales sobre cursos, Campus
                Virtual, trámites y convenios.
              </p>
            </div>

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl bg-white overflow-hidden">
              {homeFaqs.map((faq, index) => {
                const isOpen = openFaqIndex === index;
                return (
                  <div key={faq.question}>
                    <button
                      type="button"
                      onClick={() => setOpenFaqIndex(isOpen ? null : index)}
                      aria-expanded={isOpen}
                      className="w-full min-h-[52px] flex items-center justify-between gap-3.5 px-4 sm:px-6 py-4 sm:py-5 text-left hover:bg-slate-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                    >
                      <span className="text-[14.5px] sm:text-base font-bold text-blue-950 leading-snug">
                        {faq.question}
                      </span>
                      <ChevronDown
                        className={`w-5 h-5 text-sky-500 shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-blue-700' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-4 sm:px-6 pb-4 sm:pb-5 text-[14px] text-slate-600 leading-relaxed bg-slate-50/60">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-6 sm:mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 text-[13.5px] sm:text-sm font-semibold">
              <a
                href={withBase('/preguntas-frecuentes.html')}
                className="inline-flex items-center gap-1.5 text-blue-700 hover:text-sky-600 hover:underline underline-offset-4 transition-colors"
              >
                <span>Ver todas las preguntas frecuentes</span>
                <ArrowRight className="w-4 h-4 text-sky-500" />
              </a>
              <a
                href={withBase('/transparencia.html')}
                className="inline-flex items-center gap-1.5 text-blue-700 hover:text-sky-600 hover:underline underline-offset-4 transition-colors"
              >
                <span>Transparencia institucional</span>
                <ArrowRight className="w-4 h-4 text-sky-500" />
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* News Lightbox Modal */}
      {selectedEvent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedEvent.title}
          onClick={() => setSelectedEvent(null)}
          className="fixed inset-0 z-50 bg-blue-950/75 flex items-center justify-center p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative bg-white rounded-2xl border border-slate-200 max-w-lg w-full overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5 sm:py-4 border-b border-slate-200">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 tabular-nums">
                  {selectedEvent.date}{' '}
                  <span aria-hidden="true" className="text-sky-500 font-bold">
                    ·
                  </span>{' '}
                  La Fundación ULEP
                </p>
                <h3 className="text-sm sm:text-base font-bold text-blue-950 truncate">
                  {selectedEvent.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                aria-label="Cerrar publicación"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-50 p-3 sm:p-4 flex items-center justify-center">
              <img
                src={selectedEvent.image}
                alt={selectedEvent.title}
                referrerPolicy="no-referrer"
                className="max-h-[72vh] sm:max-h-[75vh] w-auto rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </SiteLayout>
  );
}
