import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  SlidersHorizontal,
  X,
  BookOpen,
  CheckCircle2
} from 'lucide-react';
import SiteLayout from '../components/SiteLayout';
import { withBase } from '../security/paths';
import { isValidEmail, isValidPhone, sanitizeFormAction } from '../security/security';
import { getCoursesData, getMediaData, getOrgData } from '../security/vault';
import { notifySiteActivity } from '../lib/activityNotifier';

interface CourseItem {
  id: string;
  name: string;
  category: string;
  image: string;
  summary: string;
  learnings: string[];
}

export default function EstudiantesPage() {
  const org = getOrgData();
  const media = getMediaData();
  const coursesVault = getCoursesData();
  const COURSE_CATEGORIES = coursesVault.categories;
  const INITIAL_COURSES: CourseItem[] = [
    {
      id: 'construye-tu-negocio',
      name: 'Construye tu Negocio',
      category: 'Emprendimiento',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_a36yv5a36yv5a36y_df32dc59.jpeg'),
      summary:
        'Programa práctico que te acompaña paso a paso para estructurar tu emprendimiento, definir tu propuesta de valor y llevar tu negocio al mercado con bases sólidas.',
      learnings: [
        'Identificar oportunidades de negocio y validar a tu cliente ideal.',
        'Definir costos básicos, precios y una propuesta de valor diferenciadora.',
        'Organizar un plan de acción práctico para iniciar y sostener tus primeras ventas.'
      ]
    },
    {
      id: 'escuela-de-negocios-desde-cero',
      name: 'Escuela de Negocios desde Cero',
      category: 'Administrativos',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_so5qapso5qapso5q_3ace9032.jpeg'),
      summary:
        'Formación fundamental en administración y gestión comercial diseñada para quienes desean comprender cómo funciona un negocio desde sus bases operativas y financieras.',
      learnings: [
        'Principios esenciales de organización, planeación y control administrativo.',
        'Manejo ordenado de ingresos, gastos, presupuestos y flujo de caja.',
        'Herramientas prácticas de ventas, atención al cliente y toma de decisiones.'
      ]
    },
    {
      id: 'laboratorio-de-empresa-local',
      name: 'Laboratorio de Empresa Local',
      category: 'Emprendimiento',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_ca9aeeca9aeeca9a_0f6dffb5.jpeg'),
      summary:
        'Espacio formativo enfocado en fortalecer comercios y pequeños negocios locales mediante diagnóstico práctico, mejora operativa y estrategias de crecimiento cercano.',
      learnings: [
        'Diagnosticar fortalezas y oportunidades de mejora en un negocio local.',
        'Optimizar procesos diarios, atención y experiencia de compra.',
        'Aplicar estrategias de posicionamiento local y fidelización de clientes.'
      ]
    },
    {
      id: 'ruta-emprendedora-360',
      name: 'Ruta Emprendedora 360',
      category: 'Emprendimiento',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_3jed523jed523jed_091990e8.jpeg'),
      summary:
        'Recorrido integral por las áreas clave del emprendimiento actual, combinando modelo de negocio, mercadeo práctico y gestión orientada a la sostenibilidad.',
      learnings: [
        'Diseñar un modelo de negocio claro y adaptable a las necesidades del mercado.',
        'Promocionar tus productos o servicios en canales presenciales y digitales.',
        'Gestionar el crecimiento de tu proyecto con metas claras y visión sostenible.'
      ]
    },
    {
      id: 'de-la-idea-a-la-practica',
      name: 'De la Idea a la Práctica',
      category: 'Estudiantiles',
      image: withBase('/assets/aistudio/Gemini_Generated_Image_hybvoshybvoshybv_ccc10575.jpeg'),
      summary:
        'Curso práctico orientado a estudiantes y personas con iniciativa que buscan transformar una idea inicial en un proyecto tangible, organizado y listo para ejecutarse.',
      learnings: [
        'Convertir una idea inicial en un proyecto estructurado con objetivos concretos.',
        'Crear pruebas sencillas para validar tu solución con usuarios reales.',
        'Presentar tu iniciativa con claridad y dar los primeros pasos de ejecución.'
      ]
    }
  ];

  // Courses search & filter state (restored across reloads)
  const [failedCourseImages, setFailedCourseImages] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.sessionStorage.getItem('ulep_estudiantes_state_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw) as { categories?: unknown };
      return Array.isArray(parsed.categories)
        ? parsed.categories.filter((c): c is string => typeof c === 'string')
        : [];
    } catch {
      return [];
    }
  });
  const [filterOpen, setFilterOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);

  // Course detail preview modal state (restored across reloads)
  const [viewingCourse, setViewingCourse] = useState<CourseItem | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.sessionStorage.getItem('ulep_estudiantes_state_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { viewingCourseId?: unknown };
      if (typeof parsed.viewingCourseId === 'string') {
        return INITIAL_COURSES.find((c) => c.id === parsed.viewingCourseId) ?? null;
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (selectedCategories.length === 0 && !viewingCourse) {
        window.sessionStorage.removeItem('ulep_estudiantes_state_v1');
      } else {
        window.sessionStorage.setItem(
          'ulep_estudiantes_state_v1',
          JSON.stringify({
            categories: selectedCategories,
            viewingCourseId: viewingCourse?.id ?? null,
          })
        );
      }
    } catch {
      // Ignore storage errors
    }
  }, [selectedCategories, viewingCourse]);

  // Enrollment modal state
  const [enrollingCourse, setEnrollingCourse] = useState<CourseItem | null>(null);
  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [enrollError, setEnrollError] = useState('');
  const [enrollSubmitting, setEnrollSubmitting] = useState(false);
  const [enrollSuccess, setEnrollSuccess] = useState(false);

  // Close filter dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(event.target as Node)) {
        setFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close open course detail or enrollment modal on Escape
  useEffect(() => {
    if (!viewingCourse && !enrollingCourse) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (enrollingCourse) {
          closeEnrollModal();
        } else {
          setViewingCourse(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewingCourse, enrollingCourse]);

  const toggleCategory = (category: string) => {
    setSelectedCategories((prev) =>
      prev.includes(category) ? prev.filter((item) => item !== category) : [...prev, category]
    );
  };

  const filteredCourses = INITIAL_COURSES.filter((course) => {
    const matchesSearch = course.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .includes(
        searchQuery
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
      );
    const matchesCategory =
      selectedCategories.length === 0 || selectedCategories.includes(course.category);
    return matchesSearch && matchesCategory;
  });

  const openEnrollModal = (course: CourseItem) => {
    setEnrollingCourse(course);
    setStudentName('');
    setStudentEmail('');
    setStudentPhone('');
    setEnrollError('');
    setEnrollSuccess(false);
  };

  const closeEnrollModal = () => {
    setEnrollingCourse(null);
    setEnrollError('');
    setEnrollSuccess(false);
  };

  const handleEnrollSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    if (!enrollingCourse || enrollSubmitting) {
      e.preventDefault();
      return;
    }

    if (!studentName.trim() || !studentEmail.trim() || !studentPhone.trim()) {
      e.preventDefault();
      setEnrollError('Por favor completa tu nombre, correo y teléfono para inscribirte.');
      return;
    }

    if (!isValidEmail(studentEmail)) {
      e.preventDefault();
      setEnrollError('Por favor ingresa un correo electrónico válido.');
      return;
    }

    if (!isValidPhone(studentPhone)) {
      e.preventDefault();
      setEnrollError('Por favor ingresa un número de teléfono válido.');
      return;
    }

    if (sanitizeFormAction(org.formAction) === '#') {
      e.preventDefault();
      setEnrollError('El canal de inscripción no se encuentra disponible temporalmente.');
      return;
    }

    setEnrollError('');
    notifySiteActivity({
      eventType: 'curso',
      title: `Nueva inscripción al curso: ${enrollingCourse.name}`,
      summary: `${studentName.trim()} envió su preinscripción al curso "${enrollingCourse.name}".`,
      details: [
        { label: 'Curso', value: enrollingCourse.name },
        { label: 'Categoría', value: enrollingCourse.category },
        { label: 'Estudiante', value: studentName.trim() },
        { label: 'Correo', value: studentEmail.trim() },
        { label: 'Teléfono', value: studentPhone.trim() },
      ],
      pagePath: '/estudiantes.html',
      replyTo: studentEmail.trim(),
    });
    window.setTimeout(() => {
      setEnrollSuccess(true);
    }, 300);
  };

  return (
    <SiteLayout>
      <main className="w-full flex-1 bg-surface-secondary">
        {/* Courses Intro Header */}
        <section className="relative overflow-hidden w-full bg-surface border-b border-border-subtle py-9 sm:py-16">
          <img
            src={withBase(media.patternBg)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none hidden sm:block absolute right-0 top-1/2 -translate-y-1/2 h-[120%] w-auto max-w-none object-contain -scale-x-100 opacity-[0.1] mix-blend-multiply"
          />
          <div className="relative z-10 max-w-4xl mx-auto px-5 sm:px-8 text-center">
            <h1 className="text-[1.625rem] leading-[1.18] sm:text-4xl lg:text-[2.65rem] font-extrabold text-ink tracking-tight text-balance">
              Formación práctica para{' '}
              <span className="text-brand underline decoration-brand/30 decoration-[3px] sm:decoration-4 underline-offset-4">
                impulsar tus ideas
              </span>{' '}
              y tu futuro
            </h1>
            <div
              aria-hidden="true"
              className="w-12 sm:w-16 h-1 rounded-full bg-brand-gradient mx-auto mt-3 sm:mt-4"
            />
            <p className="text-[15px] sm:text-base lg:text-[1.0625rem] text-ink-muted mt-3.5 sm:mt-5 leading-relaxed max-w-2xl mx-auto">
              Nuestros cursos están diseñados para brindarte herramientas prácticas de
              emprendimiento, gestión y creación de negocio desde cero. Aprende paso a paso,
              convierte tus ideas en proyectos sostenibles y fortalece tus capacidades para crecer
              en el mundo laboral y empresarial.
            </p>
          </div>
        </section>

        {/* Courses Panel (2-per-row Cards + Simple Search + Checkbox Filter Dropdown) */}
        <section
          id="cursos"
          className="scroll-mt-18 sm:scroll-mt-24 relative overflow-hidden w-full bg-surface-secondary py-9 sm:py-16"
        >
          <img
            src={withBase(media.patternBg)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none hidden md:block absolute left-0 top-0 h-[540px] w-auto max-w-none object-contain opacity-[0.1] mix-blend-multiply"
          />
          <div className="relative z-10 max-w-4xl mx-auto px-5 sm:px-8">
            {/* Header + Search & Filter Controls */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-5 mb-6 sm:mb-10">
              <div className="text-center md:text-left">
                <h2 className="text-[1.375rem] leading-[1.22] sm:text-3xl lg:text-[2.125rem] font-extrabold text-ink tracking-tight">
                  Cursos{' '}
                  <span className="text-brand underline decoration-brand/30 decoration-[3px] sm:decoration-4 underline-offset-4">
                    Disponibles
                  </span>
                </h2>
                <div
                  aria-hidden="true"
                  className="w-12 sm:w-14 h-1 rounded-full bg-brand-gradient mt-2.5 mx-auto md:mx-0"
                />
              </div>

              <div className="flex items-center gap-2.5 w-full md:w-auto">
                {/* Simple Search Input */}
                <div className="relative flex-1 md:w-72">
                  <Search
                    aria-hidden="true"
                    className="w-4 h-4 text-brand absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar curso..."
                    aria-label="Buscar curso"
                    className="w-full h-[44px] pl-10 pr-9 rounded-lg bg-surface border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Limpiar búsqueda"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Filter Icon Button with Checkbox Dropdown */}
                <div ref={filterMenuRef} className="relative flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setFilterOpen((prev) => !prev)}
                    aria-expanded={filterOpen}
                    aria-haspopup="true"
                    aria-label="Filtrar cursos por categoría"
                    className={`btn-chip min-w-[44px] h-[44px] px-4 text-sm ${
                      filterOpen || selectedCategories.length > 0
                        ? 'btn-chip-active'
                        : 'btn-chip-idle'
                    }`}
                  >
                    <SlidersHorizontal
                      className={`w-4 h-4 ${
                        filterOpen || selectedCategories.length > 0
                          ? 'text-on-brand'
                          : 'text-brand'
                      }`}
                    />
                    {selectedCategories.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-accent text-ink text-xs font-bold tabular-nums leading-none">
                        {selectedCategories.length}
                      </span>
                    )}
                  </button>

                  {filterOpen && (
                    <div className="absolute right-0 mt-2 w-60 bg-surface rounded-xl border border-border-subtle shadow-md z-30 p-4">
                      <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-border-subtle">
                        <span className="text-xs font-bold text-ink">Filtrar por área</span>
                        {selectedCategories.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedCategories([])}
                            className="text-xs font-semibold text-brand hover:text-brand-hover hover:underline cursor-pointer"
                          >
                            Limpiar
                          </button>
                        )}
                      </div>

                      <div className="space-y-2.5">
                        {COURSE_CATEGORIES.map((category) => {
                          const isChecked = selectedCategories.includes(category);
                          return (
                            <label
                              key={category}
                              className="flex items-center gap-2.5 text-sm text-ink-muted hover:text-ink cursor-pointer select-none"
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleCategory(category)}
                                className="w-4 h-4 rounded border-border-subtle accent-brand cursor-pointer"
                              />
                              <span>{category}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 2x3 Course Cards Grid */}
            {filteredCourses.length === 0 ? (
              <div className="bg-surface rounded-xl border border-border-subtle py-14 px-6 text-center">
                <p className="text-base font-semibold text-ink">
                  No se encontraron cursos con los criterios seleccionados.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategories([]);
                  }}
                  className="btn-primary mt-4 min-h-[44px] px-6 py-2.5 text-sm"
                >
                  Ver todos los cursos
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3.5 sm:gap-7">
                {filteredCourses.map((course) => (
                  <article
                    key={course.id}
                    className="bg-surface rounded-xl border border-border-subtle overflow-hidden flex flex-col justify-between transition-colors hover:border-brand"
                  >
                    {/* 3:4 Portrait Course Cover (Clickable to view course summary & learnings) */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setViewingCourse(course)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setViewingCourse(course);
                        }
                      }}
                      aria-label={`Ver información del curso ${course.name}`}
                      className="w-full aspect-square sm:aspect-[3/4] bg-surface-secondary overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
                    >
                      {failedCourseImages[course.id] ? (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 sm:p-6 text-center">
                          <BookOpen className="w-7 h-7 sm:w-8 sm:h-8 text-brand mb-2" />
                          <span className="text-xs font-semibold text-ink">
                            {course.name}
                          </span>
                        </div>
                      ) : (
                        <img
                          src={course.image}
                          alt={course.name}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedCourseImages((prev) => ({ ...prev, [course.id]: true }))
                          }
                          className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
                        />
                      )}
                    </div>

                    {/* Course Name + Inscribirme Button */}
                    <div className="p-3 sm:p-5 flex flex-col flex-1 justify-between gap-2.5 sm:gap-4">
                      <h3 className="text-[13.5px] sm:text-[17px] font-bold text-ink leading-snug">
                        {course.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => openEnrollModal(course)}
                        className="btn-primary w-full min-h-[40px] sm:min-h-[44px] py-2 sm:py-2.5 px-4 text-[13px] sm:text-sm"
                      >
                        Inscribirme
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Course Information Modal (Triggered by Clicking Course Cover Image) */}
        {viewingCourse && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="course-detail-title"
            className="fixed inset-0 z-50 bg-brand-dark/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setViewingCourse(null)}
          >
            <div
              className="bg-surface rounded-2xl border border-border-subtle max-w-lg w-full p-5 sm:p-7 shadow-xl max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-border-subtle">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-brand">
                    {viewingCourse.category}
                  </p>
                  <h3
                    id="course-detail-title"
                    className="mt-1 text-xl sm:text-2xl font-extrabold text-ink tracking-tight leading-snug"
                  >
                    {viewingCourse.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingCourse(null)}
                  aria-label="Cerrar información del curso"
                  className="min-w-[40px] min-h-[40px] shrink-0 flex items-center justify-center rounded-lg text-ink-muted hover:bg-surface-secondary hover:text-ink cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="py-5 space-y-5">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-ink mb-2">
                    ¿Qué es este curso?
                  </h4>
                  <p className="text-sm sm:text-[15px] text-ink-muted leading-relaxed">
                    {viewingCourse.summary}
                  </p>
                </div>

                <div className="pt-4 border-t border-border-subtle">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-ink mb-3">
                    ¿Qué aprenderás?
                  </h4>
                  <ul className="space-y-2.5">
                    {viewingCourse.learnings.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2.5 text-sm text-ink-muted leading-relaxed"
                      >
                        <CheckCircle2
                          aria-hidden="true"
                          className="w-4 h-4 text-brand mt-0.5 shrink-0"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="pt-4 border-t border-border-subtle flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setViewingCourse(null)}
                  className="btn-secondary min-h-[44px] px-5 py-2.5 text-sm"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const selected = viewingCourse;
                    setViewingCourse(null);
                    openEnrollModal(selected);
                  }}
                  className="btn-primary min-h-[44px] px-6 py-2.5 text-sm"
                >
                  Inscribirme
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Course Pre-Registration Modal */}
        {enrollingCourse && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Formulario de inscripción"
            className="fixed inset-0 z-50 bg-brand-dark/60 flex items-center justify-center p-4"
            onClick={closeEnrollModal}
          >
            <div
              className="bg-surface rounded-2xl border border-border-subtle max-w-md w-full p-5 sm:p-7 shadow-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={closeEnrollModal}
                  aria-label="Cerrar ventana"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-ink-muted hover:bg-surface-secondary hover:text-ink cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {enrollSuccess ? (
                <div className="pt-4 sm:pt-6 space-y-4 text-center">
                  <CheckCircle2 className="w-9 h-9 text-brand mx-auto" />
                  <div>
                    <h4 className="text-lg font-bold text-ink">
                      Solicitud de inscripción recibida
                    </h4>
                    <p className="text-sm text-ink-muted mt-1.5 leading-relaxed">
                      Gracias, <strong className="text-ink">{studentName}</strong>. Te
                      enviaremos los pasos de matrícula al correo{' '}
                      <span className="font-medium text-brand">{studentEmail}</span>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closeEnrollModal}
                    className="btn-primary w-full min-h-[44px] py-2.5 px-6 text-sm"
                  >
                    Aceptar
                  </button>
                </div>
              ) : (
                <form
                  action={sanitizeFormAction(org.formAction)}
                  method="POST"
                  target="_blank"
                  rel="noopener noreferrer"
                  onSubmit={handleEnrollSubmit}
                  className="pt-2 space-y-4"
                  noValidate
                >
                  <input type="hidden" name="curso" value={enrollingCourse.name} />
                  <input
                    type="hidden"
                    name="_subject"
                    value={`Nueva inscripción al curso: ${enrollingCourse.name} - Fundación ULEP`}
                  />
                  <input type="hidden" name="_template" value="table" />
                  <input
                    type="text"
                    name="_honey"
                    className="hidden"
                    tabIndex={-1}
                    autoComplete="off"
                  />

                  {enrollError && (
                    <p
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
                    >
                      {enrollError}
                    </p>
                  )}
                  <div>
                    <label
                      htmlFor="studentName"
                      className="block text-xs font-semibold text-ink mb-1"
                    >
                      Nombre completo <span className="text-brand">*</span>
                    </label>
                    <input
                      id="studentName"
                      name="nombre"
                      type="text"
                      required
                      value={studentName}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="Tu nombre completo"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:bg-surface focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="studentEmail"
                      className="block text-xs font-semibold text-ink mb-1"
                    >
                      Correo electrónico <span className="text-brand">*</span>
                    </label>
                    <input
                      id="studentEmail"
                      name="correo"
                      type="email"
                      required
                      value={studentEmail}
                      onChange={(e) => setStudentEmail(e.target.value)}
                      placeholder="correo@ejemplo.com"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted focus:bg-surface focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="studentPhone"
                      className="block text-xs font-semibold text-ink mb-1"
                    >
                      Teléfono / WhatsApp <span className="text-brand">*</span>
                    </label>
                    <input
                      id="studentPhone"
                      name="telefono"
                      type="tel"
                      required
                      value={studentPhone}
                      onChange={(e) => setStudentPhone(e.target.value)}
                      placeholder={org.phonePlaceholder}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-surface-secondary border border-border-subtle text-base sm:text-sm text-ink placeholder:text-ink-muted tabular-nums focus:bg-surface focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn-primary w-full min-h-[46px] py-2.5 px-6 text-sm"
                  >
                    Confirmar inscripción
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </main>
    </SiteLayout>
  );
}
