import React from 'react';
import SiteLayout from '../components/SiteLayout';

export default function PrivacyPolicyPage() {
  return (
    <SiteLayout>
      <main className="w-full flex-1 bg-surface">
        <article className="max-w-4xl mx-auto px-5 sm:px-10 py-9 sm:py-18 text-ink">
          {/* Document Header */}
          <header className="pb-6 sm:pb-8 border-b border-border-subtle mb-7 sm:mb-10">
            <p className="text-[12px] sm:text-sm font-semibold text-brand tracking-wide mb-2 sm:mb-3">
              LA FUNDACIÓN ULEP
            </p>
            <h1 className="text-[1.45rem] leading-[1.2] sm:text-4xl font-extrabold text-brand-dark tracking-tight text-balance">
              POLÍTICA INTEGRAL DE PRIVACIDAD Y TRATAMIENTO DE DATOS PERSONALES
            </h1>
            <p className="text-[13px] sm:text-sm text-ink-muted mt-3 sm:mt-4">
              Fecha de última actualización: 21 de diciembre de 2026
            </p>
          </header>

          {/* Document Body */}
          <div className="space-y-7 sm:space-y-10 text-[14.5px] sm:text-base leading-[1.68] text-ink-muted">
            {/* Section 1 */}
            <section className="space-y-4">
              <h2 className="text-lg sm:text-xl font-bold text-brand-dark">
                1. IDENTIFICACIÓN DEL RESPONSABLE DEL TRATAMIENTO
              </h2>
              <p>
                En cumplimiento del régimen constitucional y legal colombiano de protección de datos
                personales, actúa en calidad de Responsable del Tratamiento de la información
                recolectada a través de sus canales presenciales, digitales, académicos y
                administrativos la siguiente entidad sin ánimo de lucro, legalmente constituida bajo
                las leyes de la República de Colombia:
              </p>
              <ul className="space-y-2 list-disc pl-6 marker:text-brand">
                <li>
                  <strong className="font-semibold text-ink">Razón Social:</strong> LA FUNDACIÓN ULEP
                </li>
                <li>
                  <strong className="font-semibold text-ink">Naturaleza Jurídica:</strong> Entidad
                  Sin Ánimo de Lucro (ESAL), de derecho privado, utilidad común y beneficio social.
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Número de Identificación Tributaria (NIT):
                  </strong>{' '}
                  <span className="tabular-nums">902.050.377-7</span>
                </li>
                <li>
                  <strong className="font-semibold text-ink">Domicilio Principal:</strong> Popayán,
                  departamento del Cauca, República de Colombia.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Representante Legal:</strong> Jerson
                  Stiven López Rengifo
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Línea de Atención Institucional y Telefónica:
                  </strong>{' '}
                  <a
                    href="tel:+573169008561"
                    className="text-brand hover:text-brand-hover underline underline-offset-2 tabular-nums"
                  >
                    +57 316 900 8561
                  </a>
                </li>
                <li>
                  <strong className="font-semibold text-ink">Portal Web Oficial:</strong>{' '}
                  <a
                    href="https://fundacionulep.fun"
                    rel="noopener noreferrer"
                    className="text-brand hover:text-brand-hover underline underline-offset-2"
                  >
                    https://fundacionulep.fun
                  </a>
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Canal Oficial de Protección de Datos (PQR y Hábeas Data):
                  </strong>{' '}
                  <a
                    href="mailto:legal@fundacionulep.fun"
                    className="text-brand hover:text-brand-hover underline underline-offset-2"
                  >
                    legal@fundacionulep.fun
                  </a>
                </li>
              </ul>
              <p>
                LA FUNDACIÓN ULEP asume de manera directa y exclusiva la responsabilidad sobre las
                decisiones relativas a las bases de datos y al tratamiento de la información
                personal bajo su custodia, garantizando que toda operación de recolección,
                almacenamiento, uso, circulación, transmisión o supresión se ejecute bajo estándares
                estrictos de legalidad, transparencia, seguridad y respeto a los derechos
                fundamentales de los titulares.
              </p>
            </section>

            {/* Section 2 */}
            <section className="space-y-4 pt-6 border-t border-border-subtle">
              <h2 className="text-lg sm:text-xl font-bold text-brand-dark">
                2. MARCO LEGAL, OBJETO, ÁMBITO DE APLICACIÓN Y PRINCIPIOS RECTORES
              </h2>
              <p>
                La presente Política de Privacidad y Tratamiento de Datos Personales se adopta en
                estricto desarrollo y cumplimiento de los artículos 15 y 20 de la Constitución
                Política de Colombia, la Ley Estatutaria 1581 de 2012, el Decreto Reglamentario 1377
                de 2013 (compilado en el Capítulo 25, Título 2, Parte 2, Libro 2 del Decreto Único
                Reglamentario 1074 de 2015), las disposiciones concordantes del Decreto 886 de 2014,
                las circulares e instrucciones impartidas por la Superintendencia de Industria y
                Comercio (SIC) y demás normatividad vigente o que la modifique, adicione o
                sustituya.
              </p>
              <p>
                <strong className="font-semibold text-ink">Objeto y ámbito de aplicación:</strong>{' '}
                Este instrumento tiene por objeto establecer los lineamientos, criterios,
                finalidades, medidas de seguridad y procedimientos institucionales para garantizar
                el derecho constitucional de hábeas data que asiste a todas las personas naturales
                para conocer, actualizar, rectificar y suprimir la información personal que haya
                sido recolectada y almacenada por LA FUNDACIÓN ULEP. Su cumplimiento es obligatorio
                para directivos, colaboradores, voluntarios, contratistas, aliados estratégicos y
                encargados del tratamiento que operen datos provenientes del sitio web oficial,
                formularios electrónicos, aulas virtuales, aplicaciones tecnológicas, convenios,
                eventos presenciales o cualquier canal de comunicación institucional.
              </p>
              <p>
                <strong className="font-semibold text-ink">Principios rectores:</strong> Todo
                tratamiento de datos personales adelantado por LA FUNDACIÓN ULEP se rige por los
                principios consagrados en el artículo 4 de la Ley 1581 de 2012:
              </p>
              <ul className="space-y-2.5 list-disc pl-6 marker:text-brand">
                <li>
                  <strong className="font-semibold text-ink">Legalidad:</strong> El tratamiento es
                  una actividad reglada sujeta a la normativa vigente en Colombia.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Finalidad:</strong> La información se
                  recolecta únicamente para propósitos legítimos, explícitos y previamente
                  informados al titular.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Libertad:</strong> El tratamiento solo
                  procede con el consentimiento previo, expreso e informado del titular, salvo las
                  excepciones previstas en la ley.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Veracidad o calidad:</strong> La
                  información sujeta a tratamiento debe ser veraz, completa, exacta, actualizada,
                  comprobable y comprensible.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Transparencia:</strong> Se garantiza en
                  todo momento el derecho del titular a obtener información sobre la existencia y el
                  uso de los datos que le conciernan.
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Acceso y circulación restringida:
                  </strong>{' '}
                  Los datos no podrán estar disponibles en internet ni en otros medios de
                  divulgación masiva, salvo que el acceso sea técnicamente controlable para brindar
                  un conocimiento restringido únicamente a los titulares o terceros autorizados.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Seguridad:</strong> Los datos se
                  manejan con medidas técnicas, humanas y administrativas orientadas a impedir su
                  adulteración, pérdida, consulta, uso o acceso no autorizado o fraudulento.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Confidencialidad:</strong> Todas las
                  personas que intervengan en el tratamiento están obligadas a garantizar la reserva
                  de la información, incluso después de finalizada su relación con LA FUNDACIÓN ULEP.
                </li>
              </ul>
            </section>

            {/* Section 3 */}
            <section className="space-y-4 pt-6 border-t border-border-subtle">
              <h2 className="text-lg sm:text-xl font-bold text-brand-dark">
                3. FINALIDADES DEL TRATAMIENTO Y AUTORIZACIÓN DEL TITULAR
              </h2>
              <p>
                La recolección y el tratamiento de datos personales por parte de LA FUNDACIÓN ULEP
                requieren autorización previa, expresa e informada del titular, la cual podrá
                constar en documento físico, electrónico, mensaje de datos, casillas de verificación
                (check-box) en formularios web o mediante conductas inequívocas que permitan
                concluir de forma razonable que otorgó la autorización. No se requerirá autorización
                en los eventos exceptuados por el artículo 10 de la Ley 1581 de 2012 (como
                requerimientos judiciales o administrativos, datos de naturaleza pública o urgencias
                médicas o sanitarias).
              </p>
              <p>
                Los datos personales de beneficiarios, estudiantes, docentes, padres de familia,
                voluntarios, donantes, aliados estratégicos, contratistas, proveedores y visitantes
                del sitio web serán tratados de manera exclusiva y proporcional para las siguientes
                finalidades:
              </p>
              <ul className="space-y-2.5 list-disc pl-6 marker:text-brand">
                <li>
                  <strong className="font-semibold text-ink">
                    Gestión de atención al usuario y PQR:
                  </strong>{' '}
                  Tramitar, responder y hacer seguimiento a solicitudes de información, asesorías,
                  peticiones, quejas, reclamos, sugerencias y felicitaciones recibidas por el sitio
                  web, correo electrónico, líneas telefónicas o canales digitales oficiales.
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Gestión académica, formativa y de certificación:
                  </strong>{' '}
                  Administrar procesos de preinscripción, inscripción, matrícula, asignación de
                  credenciales en aulas virtuales, control de asistencia, evaluación del desempeño,
                  acompañamiento pedagógico, expedición y verificación de certificados, constancias
                  académicas y seguimiento de egresados en programas de formación para el trabajo,
                  cursos virtuales, talleres y actividades educativas o de emprendimiento.
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Gestión de talento humano, voluntariado y alianzas:
                  </strong>{' '}
                  Formalizar y administrar procesos de selección, vinculación, capacitación,
                  coordinación operativa, evaluación y terminación de relaciones con voluntarios,
                  contratistas, prestadores de servicios, instituciones educativas, aliados
                  estratégicos y partes de convenios interinstitucionales.
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Gestión financiera, contable y de donaciones:
                  </strong>{' '}
                  Recibir, validar, registrar y administrar donaciones en dinero o en especie,
                  aportes, patrocinios y pagos de programas o servicios; procesar transacciones a
                  través de pasarelas de pago autorizadas; y expedir recibos de caja, facturas
                  electrónicas, certificados de donación y soportes tributarios conforme a la ley.
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Cumplimiento normativo y reportes ante autoridades:
                  </strong>{' '}
                  Atender requerimientos legales, contables, fiscales, estadísticos y de inspección,
                  vigilancia y control ante entidades públicas o privadas competentes, tales como la
                  Dirección de Impuestos y Aduanas Nacionales (DIAN), la Cámara de Comercio, la
                  Gobernación del Cauca, secretarías de educación, entes de control y autoridades
                  judiciales o administrativas.
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Comunicación institucional y difusión misional:
                  </strong>{' '}
                  Remitir boletines informativos, convocatorias, becas, programas académicos,
                  proyectos sociales, eventos, encuestas de satisfacción y actualizaciones
                  institucionales de LA FUNDACIÓN ULEP, siempre que el titular haya conferido
                  autorización expresa para este fin y garantizando mecanismos sencillos para
                  cancelar su suscripción en cualquier momento.
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Análisis operativo, mejora tecnológica y seguridad:
                  </strong>{' '}
                  Realizar analítica interna, medición de impacto social, auditorías de calidad,
                  prevención de fraude, gestión de riesgos de seguridad informática y optimización
                  de la experiencia de navegación en las plataformas digitales de la Fundación.
                </li>
              </ul>
            </section>

            {/* Section 4 */}
            <section className="space-y-4 pt-6 border-t border-border-subtle">
              <h2 className="text-lg sm:text-xl font-bold text-brand-dark">
                4. TRATAMIENTO DE DATOS SENSIBLES Y DE NIÑOS, NIÑAS Y ADOLESCENTES
              </h2>
              <div className="space-y-3">
                <p>
                  <strong className="font-semibold text-ink">Datos sensibles:</strong> Conforme al
                  artículo 5 de la Ley 1581 de 2012, se consideran datos sensibles aquellos que
                  afectan la intimidad del titular o cuyo uso indebido puede generar discriminación
                  (tales como origen racial o étnico, orientación política, convicciones religiosas
                  o filosóficas, pertenencia a sindicatos u organizaciones sociales, estado de
                  salud, vida sexual y datos biométricos). LA FUNDACIÓN ULEP no exige ni condiciona
                  actividad alguna al suministro de datos sensibles, salvo en los casos
                  estrictamente necesarios para la ejecución de un programa social, educativo, de
                  inclusión o de verificación de identidad específicamente justificado. En tales
                  situaciones, se informará explícitamente y de manera previa al titular:
                </p>
                <ul className="space-y-2 list-disc pl-6 marker:text-brand">
                  <li>
                    Que por tratarse de datos sensibles no está obligado a autorizar su tratamiento
                    y que su respuesta es completamente facultativa.
                  </li>
                  <li>
                    Cuáles son los datos específicos objeto de recolección y la finalidad concreta
                    para la cual serán utilizados.
                  </li>
                  <li>
                    Que ninguna actividad institucional quedará condicionada a la entrega de datos
                    sensibles, salvo exigencia legal o necesidad operativa indispensable debidamente
                    justificada.
                  </li>
                </ul>
              </div>
              <div className="space-y-3 pt-2">
                <p>
                  <strong className="font-semibold text-ink">
                    Datos de niños, niñas y adolescentes:
                  </strong>{' '}
                  En aplicación del artículo 7 de la Ley 1581 de 2012 y el artículo 2.2.2.25.2.9 del
                  Decreto 1074 de 2015, el tratamiento de datos personales de menores de edad se
                  encuentra prohibido, salvo aquellos datos que sean de naturaleza pública o cuando
                  el tratamiento cumpla simultáneamente con las siguientes condiciones:
                </p>
                <ul className="space-y-2 list-disc pl-6 marker:text-brand">
                  <li>
                    Responda y respete estrictamente el interés superior de los niños, niñas y
                    adolescentes.
                  </li>
                  <li>
                    Asegure el respeto integral de sus derechos fundamentales, especialmente el
                    acceso a la educación, la formación tecnológica y la protección de su
                    privacidad.
                  </li>
                  <li>
                    Cuente con la autorización previa, expresa e informada de sus padres o
                    representantes legales, previo ejercicio del derecho del menor a ser escuchado,
                    cuya opinión será valorada teniendo en cuenta su madurez, autonomía y capacidad
                    para entender el asunto.
                  </li>
                </ul>
                <p>
                  Todo registro fotográfico, audiovisual o académico de menores en el marco de
                  programas sociales o educativos de LA FUNDACIÓN ULEP exigirá autorización escrita o
                  digital verificable de su representante legal.
                </p>
              </div>
            </section>

            {/* Section 5 */}
            <section className="space-y-4 pt-6 border-t border-border-subtle">
              <h2 className="text-lg sm:text-xl font-bold text-brand-dark">
                5. DERECHOS DE LOS TITULARES Y DEBERES DE LA FUNDACIÓN
              </h2>
              <p>
                <strong className="font-semibold text-ink">Derechos de los titulares:</strong> De
                conformidad con el artículo 8 de la Ley 1581 de 2012, el titular de los datos
                personales (o sus causahabientes, representantes legales o apoderados debidamente
                acreditados) goza de los siguientes derechos:
              </p>
              <ul className="space-y-2.5 list-disc pl-6 marker:text-brand">
                <li>
                  <strong className="font-semibold text-ink">
                    Conocimiento, actualización y rectificación:
                  </strong>{' '}
                  Conocer, actualizar y rectificar sus datos personales frente a LA FUNDACIÓN ULEP o
                  sus encargados, especialmente frente a datos parciales, inexactos, incompletos,
                  fraccionados, que induzcan a error o cuyo tratamiento esté expresamente prohibido
                  o no haya sido autorizado.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Prueba de la autorización:</strong>{' '}
                  Solicitar prueba de la autorización otorgada para el tratamiento de sus datos,
                  salvo cuando la ley exceptúe expresamente dicho requisito.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Información sobre el uso:</strong> Ser
                  informado por LA FUNDACIÓN ULEP, previa solicitud, respecto del uso y destino que se
                  le ha dado a sus datos personales.
                </li>
                <li>
                  <strong className="font-semibold text-ink">
                    Quejas ante la autoridad de control:
                  </strong>{' '}
                  Presentar ante la Superintendencia de Industria y Comercio (SIC) quejas por
                  infracciones a lo dispuesto en la Ley 1581 de 2012 y demás normas que la
                  modifiquen, adicionen o complementen, una vez agotado el requisito de
                  procedibilidad consistente en el trámite de consulta o reclamo ante la Fundación.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Revocatoria y supresión:</strong>{' '}
                  Revocar la autorización y/o solicitar la supresión del dato cuando en el
                  tratamiento no se respeten los principios, derechos y garantías constitucionales y
                  legales, o cuando el titular así lo decida, siempre que no exista un deber legal o
                  contractual que imponga la obligación de permanecer en la base de datos.
                </li>
                <li>
                  <strong className="font-semibold text-ink">Acceso gratuito:</strong> Acceder de
                  forma gratuita a sus datos personales que hayan sido objeto de tratamiento, al
                  menos una vez cada mes calendario y cada vez que existan modificaciones
                  sustanciales a esta política.
                </li>
              </ul>
              <p>
                <strong className="font-semibold text-ink">Deberes de LA FUNDACIÓN ULEP:</strong> Como
                Responsable del Tratamiento, la Fundación se obliga a garantizar en todo tiempo el
                pleno ejercicio del hábeas data, conservar prueba de las autorizaciones, mantener la
                información bajo condiciones estrictas de seguridad, actualizar y rectificar
                oportunamente los registros, tramitar las consultas y reclamos dentro de los
                términos legales e informar a la autoridad de protección de datos cuando se
                presenten violaciones a los códigos de seguridad que impliquen riesgos en la
                administración de la información.
              </p>
            </section>

            {/* Section 6 */}
            <section className="space-y-4 pt-6 border-t border-border-subtle">
              <h2 className="text-lg sm:text-xl font-bold text-brand-dark">
                6. ÁREA RESPONSABLE Y PROCEDIMIENTO PARA CONSULTAS Y RECLAMOS (PQR)
              </h2>
              <p>
                La Dirección Administrativa y Jurídica de LA FUNDACIÓN ULEP es el área encargada de
                velar por el cumplimiento interno de esta política y de atender las peticiones,
                consultas y reclamos relacionados con el ejercicio de los derechos de los titulares.
                Toda solicitud podrá radicarse a través del correo electrónico{' '}
                <a
                  href="mailto:legal@fundacionulep.fun"
                  className="text-brand hover:text-brand-hover underline underline-offset-2"
                >
                  legal@fundacionulep.fun
                </a>
                , la línea institucional{' '}
                <a
                  href="tel:+573169008561"
                  className="text-brand hover:text-brand-hover underline underline-offset-2 tabular-nums"
                >
                  +57 316 900 8561
                </a>{' '}
                o mediante comunicación escrita dirigida a nuestra sede principal en Popayán, Cauca.
              </p>
              <p>
                Para garantizar la seguridad de la información, el solicitante deberá acreditar su
                identidad (o la calidad de causahabiente, representante legal o apoderado mediante
                los documentos idóneos).
              </p>
              <div className="space-y-3">
                <p>
                  <strong className="font-semibold text-ink">
                    Procedimiento para Consultas (Artículo 14 de la Ley 1581 de 2012):
                  </strong>{' '}
                  Los titulares o sus causahabientes podrán consultar la información personal que
                  repose en las bases de datos de LA FUNDACIÓN ULEP. La consulta será atendida en un
                  término máximo de diez (10) días hábiles contados a partir de la fecha de recibo.
                  Cuando no fuere posible atenderla dentro de dicho plazo, se informará al interesado
                  antes del vencimiento los motivos de la demora y se señalará la fecha en que se
                  resolverá su consulta, la cual en ningún caso superará los cinco (5) días hábiles
                  siguientes al vencimiento del primer término.
                </p>
                <p>
                  <strong className="font-semibold text-ink">
                    Procedimiento para Reclamos de corrección, actualización, supresión o
                    revocatoria (Artículo 15 de la Ley 1581 de 2012):
                  </strong>{' '}
                  El reclamo deberá formularse mediante solicitud dirigida a LA FUNDACIÓN ULEP que
                  contenga: identificación completa del titular, descripción clara y precisa de los
                  hechos que dan lugar al reclamo, dirección física o correo electrónico de
                  notificación y los documentos probatorios que se quieran hacer valer.
                </p>
                <ul className="space-y-2.5 list-disc pl-6 marker:text-brand">
                  <li>
                    Si el reclamo resulta incompleto, se requerirá al interesado dentro de los cinco
                    (5) días hábiles siguientes a su recepción para que subsane las fallas.
                    Transcurridos dos (2) meses desde la fecha del requerimiento sin que el
                    solicitante presente la información requerida, se entenderá que ha desistido del
                    reclamo.
                  </li>
                  <li>
                    En caso de que LA FUNDACIÓN ULEP no sea competente para resolver el reclamo, dará
                    traslado a quien corresponda en un término máximo de dos (2) días hábiles e
                    informará de la situación al interesado.
                  </li>
                  <li>
                    Una vez recibido el reclamo completo, se incluirá en la base de datos respectiva
                    una leyenda que indique &ldquo;reclamo en trámite&rdquo; y el motivo del mismo,
                    en un término no mayor a dos (2) días hábiles, la cual se mantendrá hasta que el
                    reclamo sea decidido.
                  </li>
                  <li>
                    El término máximo para atender y resolver el reclamo será de quince (15) días
                    hábiles contados a partir del día siguiente a la fecha de su recibo. Cuando no
                    fuere posible resolverlo dentro de dicho término, se informará al interesado los
                    motivos de la demora y la nueva fecha de atención, la cual no podrá superar los
                    ocho (8) días hábiles siguientes al vencimiento del primer término.
                  </li>
                </ul>
                <p>
                  <strong className="font-semibold text-ink">
                    Requisito de procedibilidad (Artículo 16 de la Ley 1581 de 2012):
                  </strong>{' '}
                  El titular o causahabiente solo podrá elevar queja ante la Superintendencia de
                  Industria y Comercio una vez haya agotado el trámite de consulta o reclamo ante
                  LA FUNDACIÓN ULEP.
                </p>
              </div>
            </section>

            {/* Section 7 */}
            <section className="space-y-4 pt-6 border-t border-border-subtle">
              <h2 className="text-lg sm:text-xl font-bold text-brand-dark">
                7. SEGURIDAD DE LA INFORMACIÓN, ENCARGADOS, TRANSMISIÓN INTERNACIONAL Y COOKIES
              </h2>
              <p>
                <strong className="font-semibold text-ink">Medidas de seguridad:</strong> LA
                FUNDACIÓN ULEP implementa medidas técnicas, humanas, físicas y administrativas acordes con el
                nivel de riesgo de los datos administrados —incluyendo cifrado de comunicaciones
                mediante protocolos SSL/TLS (HTTPS), control de accesos basado en roles,
                autenticación segura, copias de respaldo periódicas, acuerdos de confidencialidad
                con su equipo y monitoreo de vulnerabilidades— con el fin de salvaguardar la
                integridad, disponibilidad y confidencialidad de la información contra adulteración,
                pérdida, fuga, consulta, uso o acceso no autorizado o fraudulento.
              </p>
              <p>
                <strong className="font-semibold text-ink">
                  Encargados del Tratamiento y transmisión o transferencia de datos:
                </strong>{' '}
                Para la operación eficiente de sus servicios educativos, administrativos y
                tecnológicos, LA FUNDACIÓN ULEP podrá transmitir o almacenar datos personales a través
                de terceros proveedores que actúen en calidad de Encargados del Tratamiento (tales
                como proveedores de alojamiento web y servidores en la nube, plataformas de gestión
                de aprendizaje o aulas virtuales, servicios de correo electrónico institucional,
                herramientas de firma electrónica, software contable y pasarelas de pago
                certificadas). Dichos proveedores podrán estar ubicados dentro o fuera del
                territorio colombiano.
              </p>
              <p>
                En todos los casos, la transmisión o transferencia nacional o internacional de datos
                se realizará en estricto cumplimiento de los artículos 26 de la Ley 1581 de 2012 y
                los artículos 2.2.2.25.5.1 y 2.2.2.25.5.2 del Decreto 1074 de 2015, exigiendo a los
                encargados obligaciones contractuales de confidencialidad, seguridad de la
                información, prohibición de uso para fines propios y cumplimiento de estándares
                adecuados de protección de datos.
              </p>
              <p>
                <strong className="font-semibold text-ink">
                  Uso de cookies y tecnologías de navegación:
                </strong>{' '}
                El sitio web{' '}
                <a
                  href="https://fundacionulep.fun"
                  rel="noopener noreferrer"
                  className="text-brand hover:text-brand-hover underline underline-offset-2"
                >
                  https://fundacionulep.fun
                </a>{' '}
                podrá emplear cookies propias o de terceros y tecnologías similares orientadas a
                garantizar el funcionamiento técnico del portal, recordar preferencias del usuario,
                fortalecer la seguridad contra accesos automatizados maliciosos y recopilar métricas
                agregadas de navegación. El usuario puede configurar, restringir o deshabilitar el
                uso de cookies directamente desde las opciones de su navegador web, entendiendo que
                ello podría limitar ciertas funcionalidades del sitio.
              </p>
            </section>

            {/* Section 8 */}
            <section className="space-y-4 pt-6 border-t border-border-subtle">
              <h2 className="text-lg sm:text-xl font-bold text-brand-dark">
                8. VIGENCIA, PERÍODO DE CONSERVACIÓN Y MODIFICACIONES
              </h2>
              <p>
                <strong className="font-semibold text-ink">
                  Vigencia y conservación de las bases de datos:
                </strong>{' '}
                La presente Política de Privacidad y Tratamiento de Datos Personales entra en
                vigencia a partir de la fecha de su publicación oficial en el portal web{' '}
                <a
                  href="https://fundacionulep.fun"
                  rel="noopener noreferrer"
                  className="text-brand hover:text-brand-hover underline underline-offset-2"
                >
                  https://fundacionulep.fun
                </a>{' '}
                y permanecerá vigente mientras LA FUNDACIÓN ULEP desarrolle su objeto social. Los datos
                personales recolectados se conservarán en las bases de datos institucionales
                únicamente durante el tiempo que resulte razonable y necesario para cumplir con las
                finalidades que justificaron su tratamiento, o por el término adicional que exijan
                las disposiciones legales vigentes en materia contable, fiscal, laboral, contractual,
                archivística o de control estatal; una vez agotada la finalidad y vencidos dichos
                términos legales, los datos serán suprimidos o anonimizados de manera segura.
              </p>
              <p>
                <strong className="font-semibold text-ink">Modificaciones sustanciales:</strong>{' '}
                LA FUNDACIÓN ULEP se reserva la facultad de actualizar, modificar o complementar en
                cualquier momento la presente política para adaptarla a cambios normativos,
                jurisprudenciales, tecnológicos o institucionales. Cualquier modificación sustancial
                —especialmente aquella referida a la identificación del Responsable del Tratamiento
                o a las finalidades del tratamiento— será comunicada oportunamente a los titulares a
                través del portal web oficial y/o mediante aviso al correo electrónico registrado,
                antes o a más tardar al momento de implementar las nuevas disposiciones, solicitando
                una nueva autorización cuando el cambio afecte la finalidad del tratamiento.
              </p>
            </section>
          </div>
        </article>
      </main>
    </SiteLayout>
  );
}
