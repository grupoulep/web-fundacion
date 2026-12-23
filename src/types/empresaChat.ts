export type ChatFlowOptionAction = 'next' | 'handoff' | 'whatsapp';

export interface ChatFlowOption {
  id: string;
  label: string;
  action: ChatFlowOptionAction;
  nextNodeId?: string;
}

export interface ChatFlowNodePosition {
  x: number;
  y: number;
}

export interface ChatFlowNode {
  id: string;
  title: string;
  message: string;
  options: ChatFlowOption[];
  position?: ChatFlowNodePosition;
}

export interface ChatFlowDefinition {
  startNodeId: string;
  nodes: ChatFlowNode[];
}

export interface EmpresaPermissions {
  permLinea: boolean;
  permChat: boolean;
  permFlujos: boolean;
  permConfig: boolean;
}

export interface EmpresaOperatorProfile extends EmpresaPermissions {
  id: number;
  username: string;
  displayName: string;
  isOwner: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicChatConfig {
  isChatOnline: boolean;
  whatsappPhone: string;
  whatsappMessage: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
  flowEnabled: boolean;
  flow: ChatFlowDefinition;
  updatedAt: string;
}

export interface EmpresaLineStats {
  totalSessions: number;
  openSessions: number;
  totalUnread: number;
}

export type ChatSessionStatus = 'OPEN' | 'CLOSED';
export type ChatMessageSender = 'visitor' | 'company' | 'bot';

export interface SavedChatFlow {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  flow: ChatFlowDefinition;
  updatedAt: string;
}

export interface ChatQuickShortcut {
  id: string;
  trigger: string;
  title: string;
  text: string;
}

export interface VisitorContactInfo {
  fullName: string;
  documentId: string;
  phone: string;
  email: string;
  city: string;
  personType: string;
  observations: string;
}

export interface InternalChatNote {
  id: string;
  authorName: string;
  authorUsername: string;
  text: string;
  createdAt: string;
}

export const EMPTY_VISITOR_CONTACT: VisitorContactInfo = {
  fullName: '',
  documentId: '',
  phone: '',
  email: '',
  city: '',
  personType: 'Persona',
  observations: '',
};

export const DEFAULT_CHAT_SHORTCUTS: ChatQuickShortcut[] = [
  {
    id: 'sc_saludo',
    trigger: 'saludo',
    title: 'Saludo inicial',
    text: '¡Hola! Gracias por comunicarte con La Fundación ULEP. ¿En qué podemos ayudarte hoy?',
  },
  {
    id: 'sc_horarios',
    trigger: 'horarios',
    title: 'Horarios de atención',
    text: 'Nuestro horario de atención es de lunes a viernes de 8:00 a. m. a 5:00 p. m.',
  },
  {
    id: 'sc_pagos',
    trigger: 'pagos',
    title: 'Consulta de pagos',
    text: 'Puedes consultar tus pagos, paz y salvo y trámites en línea ingresando con tu número de cédula en la sección Trámites de nuestra página.',
  },
  {
    id: 'sc_cursos',
    trigger: 'cursos',
    title: 'Información de cursos',
    text: 'Contamos con programas virtuales prácticos en negocios, emprendimiento y formación productiva. ¿Qué curso te interesa conocer?',
  },
  {
    id: 'sc_datos',
    trigger: 'datos',
    title: 'Solicitar datos',
    text: 'Para ayudarte mejor, ¿me podrías compartir tu nombre completo, número de cédula y un teléfono de contacto?',
  },
  {
    id: 'sc_despedida',
    trigger: 'despedida',
    title: 'Despedida amable',
    text: 'Con mucho gusto. Si necesitas algo más, aquí estaremos disponibles para ayudarte. ¡Que tengas un excelente día!',
  },
];

export interface EmpresaChatSessionDTO {
  sessionId: string;
  visitorName: string;
  topic: string;
  status: ChatSessionStatus;
  lastMessageText: string;
  lastMessageSender: ChatMessageSender;
  unreadByCompany: number;
  unreadByVisitor: number;
  contact?: VisitorContactInfo;
  internalNotes?: InternalChatNote[];
  createdAt: string;
  updatedAt: string;
}

export interface EmpresaChatMessageDTO {
  id: number;
  sessionId: string;
  sender: ChatMessageSender;
  senderName: string;
  text: string;
  createdAt: string;
}

export const DEFAULT_CHAT_FLOW: ChatFlowDefinition = {
  startNodeId: 'welcome',
  nodes: [
    {
      id: 'welcome',
      title: 'Saludo inicial',
      message:
        '¡Hola! Bienvenido a La Fundación ULEP. Selecciona una opción para orientarte de inmediato:',
      position: { x: 48, y: 120 },
      options: [
        {
          id: 'opt_cursos',
          label: 'Cursos y formación',
          action: 'next',
          nextNodeId: 'cursos',
        },
        {
          id: 'opt_tramites',
          label: 'Pagos y trámites',
          action: 'next',
          nextNodeId: 'tramites',
        },
        {
          id: 'opt_empresas',
          label: 'Convenios para empresas',
          action: 'next',
          nextNodeId: 'empresas',
        },
        {
          id: 'opt_asesor',
          label: 'Hablar con un asesor',
          action: 'handoff',
        },
      ],
    },
    {
      id: 'cursos',
      title: 'Información de Cursos',
      message:
        'Contamos con programas prácticos virtuales en negocios, emprendimiento y formación productiva. ¿Qué deseas hacer ahora?',
      position: { x: 420, y: 24 },
      options: [
        {
          id: 'opt_cursos_asesor',
          label: 'Solicitar inscripción con asesor',
          action: 'handoff',
        },
        {
          id: 'opt_cursos_wa',
          label: 'Escribir por WhatsApp',
          action: 'whatsapp',
        },
        {
          id: 'opt_cursos_back',
          label: 'Volver al menú principal',
          action: 'next',
          nextNodeId: 'welcome',
        },
      ],
    },
    {
      id: 'tramites',
      title: 'Pagos y Trámites',
      message:
        'Puedes consultar tus pagos, descargar Paz y Salvo o radicar PQRS con tu cédula en la sección Trámites. ¿Necesitas ayuda personalizada?',
      position: { x: 420, y: 260 },
      options: [
        {
          id: 'opt_tramites_asesor',
          label: 'Conectar con asesor ahora',
          action: 'handoff',
        },
        {
          id: 'opt_tramites_back',
          label: 'Volver al menú principal',
          action: 'next',
          nextNodeId: 'welcome',
        },
      ],
    },
    {
      id: 'empresas',
      title: 'Convenios Empresariales',
      message:
        'Acompañamos a empresas con formación a la medida, proyectos de impacto y alianzas estratégicas. ¿Cómo prefieres continuar?',
      position: { x: 420, y: 470 },
      options: [
        {
          id: 'opt_emp_asesor',
          label: 'Hablar con equipo empresarial',
          action: 'handoff',
        },
        {
          id: 'opt_emp_wa',
          label: 'Continuar por WhatsApp',
          action: 'whatsapp',
        },
        {
          id: 'opt_emp_back',
          label: 'Volver al menú principal',
          action: 'next',
          nextNodeId: 'welcome',
        },
      ],
    },
  ],
};
