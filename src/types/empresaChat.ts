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

export interface EmpresaChatSessionDTO {
  sessionId: string;
  visitorName: string;
  topic: string;
  status: ChatSessionStatus;
  lastMessageText: string;
  lastMessageSender: ChatMessageSender;
  unreadByCompany: number;
  unreadByVisitor: number;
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
