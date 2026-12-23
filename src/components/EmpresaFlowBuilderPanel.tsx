import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitBranch,
  GripVertical,
  Headphones,
  HelpCircle,
  LayoutGrid,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  fetchEmpresaFlowsCatalog,
  saveEmpresaFlowsCatalog,
} from '../security/empresaChatApi';
import {
  DEFAULT_CHAT_FLOW,
  type ChatFlowDefinition,
  type ChatFlowNode,
  type ChatFlowOption,
  type ChatFlowOptionAction,
  type SavedChatFlow,
} from '../types/empresaChat';

interface EmpresaFlowBuilderPanelProps {
  token: string;
}

interface SimMessage {
  id: string;
  sender: 'bot' | 'visitor' | 'system';
  text: string;
}

type PieceTemplateKind = 'menu' | 'question' | 'handoff' | 'whatsapp';
type RightDrawerTab = 'editor' | 'preview';

const PIECE_WIDTH = 276;
const PIECE_HEADER_HEIGHT = 44;
const PIECE_BODY_ESTIMATE = 68;
const OPTION_ROW_HEIGHT = 36;
const CANVAS_WIDTH = 2200;
const CANVAS_HEIGHT = 1500;

function ensureNodePositions(flow: ChatFlowDefinition): ChatFlowDefinition {
  const needsLayout = flow.nodes.some((n) => !n.position);
  if (!needsLayout) return flow;

  return {
    ...flow,
    nodes: flow.nodes.map((node, index) => {
      if (node.position) return node;
      const isStart = node.id === flow.startNodeId;
      if (isStart) {
        return { ...node, position: { x: 48, y: 120 } };
      }
      const col = Math.floor((index - 1) / 3) + 1;
      const row = (index - 1) % 3;
      return {
        ...node,
        position: {
          x: 48 + col * 360,
          y: 36 + row * 235,
        },
      };
    }),
  };
}

function autoArrangeNodes(flow: ChatFlowDefinition): ChatFlowDefinition {
  const startNode = flow.nodes.find((n) => n.id === flow.startNodeId) ?? flow.nodes[0];
  const others = flow.nodes.filter((n) => n.id !== startNode?.id);

  const arranged: ChatFlowNode[] = [];
  if (startNode) {
    arranged.push({
      ...startNode,
      position: { x: 56, y: 120 },
    });
  }

  others.forEach((node, idx) => {
    const col = Math.floor(idx / 3) + 1;
    const row = idx % 3;
    arranged.push({
      ...node,
      position: {
        x: 56 + col * 370,
        y: 36 + row * 245,
      },
    });
  });

  return { ...flow, nodes: arranged };
}

function buildPieceFromTemplate(
  kind: PieceTemplateKind,
  count: number,
  x: number,
  y: number,
  startNodeId: string
): ChatFlowNode {
  const id = `pieza_${Date.now().toString(36)}_${count}`;
  const pos = {
    x: Math.max(20, Math.min(CANVAS_WIDTH - PIECE_WIDTH - 20, Math.round(x))),
    y: Math.max(20, Math.min(CANVAS_HEIGHT - 220, Math.round(y))),
  };

  if (kind === 'handoff') {
    return {
      id,
      title: 'Conectar con Asesor',
      message: 'Te comunicaremos ahora mismo con uno de nuestros asesores de La Fundación ULEP.',
      position: pos,
      options: [
        {
          id: `opt_${Date.now().toString(36)}_1`,
          label: 'Hablar con un asesor ahora',
          action: 'handoff',
        },
      ],
    };
  }

  if (kind === 'whatsapp') {
    return {
      id,
      title: 'Salida a WhatsApp',
      message: 'Si prefieres continuar por WhatsApp, haz clic en el botón de abajo.',
      position: pos,
      options: [
        {
          id: `opt_${Date.now().toString(36)}_1`,
          label: 'Abrir WhatsApp',
          action: 'whatsapp',
        },
        {
          id: `opt_${Date.now().toString(36)}_2`,
          label: 'Volver al inicio',
          action: 'next',
          nextNodeId: startNodeId,
        },
      ],
    };
  }

  if (kind === 'question') {
    return {
      id,
      title: `Pregunta ${count + 1}`,
      message: '¿Cuál de estas opciones describe mejor lo que necesitas?',
      position: pos,
      options: [
        {
          id: `opt_${Date.now().toString(36)}_1`,
          label: 'Opción A',
          action: 'handoff',
        },
        {
          id: `opt_${Date.now().toString(36)}_2`,
          label: 'Opción B',
          action: 'next',
          nextNodeId: startNodeId,
        },
      ],
    };
  }

  return {
    id,
    title: `Mensaje ${count + 1}`,
    message: 'Escribe aquí el mensaje automático que verá el visitante.',
    position: pos,
    options: [
      {
        id: `opt_${Date.now().toString(36)}_1`,
        label: 'Hablar con asesor',
        action: 'handoff',
      },
    ],
  };
}

function getOptionAnchorY(node: ChatFlowNode, optionIndex: number): number {
  const baseY = node.position?.y ?? 40;
  return baseY + PIECE_HEADER_HEIGHT + PIECE_BODY_ESTIMATE + optionIndex * OPTION_ROW_HEIGHT + 16;
}

function buildBlankFlow(flowName: string): ChatFlowDefinition {
  const startId = 'inicio';
  return {
    startNodeId: startId,
    nodes: [
      {
        id: startId,
        title: 'Bienvenida',
        message: `¡Hola! Gracias por comunicarte con La Fundación ULEP (${flowName}). ¿En qué podemos ayudarte hoy?`,
        position: { x: 64, y: 120 },
        options: [
          {
            id: `opt_${Date.now().toString(36)}_1`,
            label: 'Hablar con un asesor',
            action: 'handoff',
          },
        ],
      },
    ],
  };
}

function formatFlowDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Reciente';
  return d.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function EmpresaFlowBuilderPanel({ token }: EmpresaFlowBuilderPanelProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Organized Multi-Flow Library (strictly max 1 active at a time)
  const [flows, setFlows] = useState<SavedChatFlow[]>([]);
  const [editingFlowId, setEditingFlowId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingDescription, setEditingDescription] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newFlowName, setNewFlowName] = useState('');
  const [newFlowDesc, setNewFlowDesc] = useState('');
  const [newFlowTemplate, setNewFlowTemplate] = useState<'general' | 'blank'>('general');
  const [newFlowActivate, setNewFlowActivate] = useState(false);
  const [confirmDeleteFlowId, setConfirmDeleteFlowId] = useState<string | null>(null);

  // Active editor canvas state
  const [flowEnabled, setFlowEnabled] = useState(false);
  const [flow, setFlow] = useState<ChatFlowDefinition>(() =>
    ensureNodePositions(DEFAULT_CHAT_FLOW)
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string>(DEFAULT_CHAT_FLOW.startNodeId);
  const [rightTab, setRightTab] = useState<RightDrawerTab>('editor');
  const [zoom, setZoom] = useState<number>(1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Dragging piece state
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const dragOffsetRef = useRef<{ startClientX: number; startClientY: number; origX: number; origY: number } | null>(
    null
  );

  // Drag-to-connect wire state
  const [connectingWire, setConnectingWire] = useState<{
    fromNodeId: string;
    optionId: string;
    fromX: number;
    fromY: number;
    currX: number;
    currY: number;
  } | null>(null);
  const [hoveredTargetNodeId, setHoveredTargetNodeId] = useState<string | null>(null);

  const canvasScrollRef = useRef<HTMLDivElement | null>(null);
  const canvasSurfaceRef = useRef<HTMLDivElement | null>(null);

  // Interactive simulator state
  const [simNodeId, setSimNodeId] = useState<string>(DEFAULT_CHAT_FLOW.startNodeId);
  const [simMessages, setSimMessages] = useState<SimMessage[]>([]);
  const [simEndedState, setSimEndedState] = useState<'none' | 'handoff' | 'whatsapp'>('none');

  const resetSimulator = (sourceFlow: ChatFlowDefinition = flow) => {
    const startNode =
      sourceFlow.nodes.find((n) => n.id === sourceFlow.startNodeId) ?? sourceFlow.nodes[0];
    setSimNodeId(startNode?.id ?? '');
    setSimEndedState('none');
    setSimMessages(
      startNode
        ? [{ id: `sim_start_${Date.now()}`, sender: 'bot', text: startNode.message }]
        : []
    );
  };

  const openFlowInEditor = (item: SavedChatFlow) => {
    const laidOut = ensureNodePositions(item.flow);
    setEditingFlowId(item.id);
    setEditingName(item.name);
    setEditingDescription(item.description);
    setFlowEnabled(item.isActive);
    setFlow(laidOut);
    setSelectedNodeId(laidOut.startNodeId);
    setRightTab('editor');
    setFeedback(null);
    resetSimulator(laidOut);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchEmpresaFlowsCatalog(token)
      .then((catalog) => {
        if (!active) return;
        setFlows(catalog.flows);
      })
      .catch((err) => {
        if (!active) return;
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'No se pudieron cargar los flujos.',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  // Global pointer move/up listeners for smooth 60fps piece dragging & wire connecting
  useEffect(() => {
    if (!draggingNodeId && !connectingWire) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (draggingNodeId && dragOffsetRef.current) {
        const { startClientX, startClientY, origX, origY } = dragOffsetRef.current;
        const dx = (e.clientX - startClientX) / zoom;
        const dy = (e.clientY - startClientY) / zoom;
        const nextX = Math.max(16, Math.min(CANVAS_WIDTH - PIECE_WIDTH - 16, Math.round(origX + dx)));
        const nextY = Math.max(16, Math.min(CANVAS_HEIGHT - 160, Math.round(origY + dy)));

        setFlow((prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === draggingNodeId ? { ...n, position: { x: nextX, y: nextY } } : n
          ),
        }));
        return;
      }

      if (connectingWire && canvasSurfaceRef.current) {
        const rect = canvasSurfaceRef.current.getBoundingClientRect();
        const currX = (e.clientX - rect.left) / zoom;
        const currY = (e.clientY - rect.top) / zoom;
        setConnectingWire((prev) => (prev ? { ...prev, currX, currY } : null));
      }
    };

    const handlePointerUp = () => {
      if (draggingNodeId) {
        setDraggingNodeId(null);
        dragOffsetRef.current = null;
      }
      if (connectingWire) {
        if (hoveredTargetNodeId && hoveredTargetNodeId !== connectingWire.fromNodeId) {
          setFlow((prev) => ({
            ...prev,
            nodes: prev.nodes.map((node) =>
              node.id === connectingWire.fromNodeId
                ? {
                    ...node,
                    options: node.options.map((opt) =>
                      opt.id === connectingWire.optionId
                        ? { ...opt, action: 'next', nextNodeId: hoveredTargetNodeId }
                        : opt
                    ),
                  }
                : node
            ),
          }));
        }
        setConnectingWire(null);
        setHoveredTargetNodeId(null);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [draggingNodeId, connectingWire, hoveredTargetNodeId, zoom]);

  const selectedNode = useMemo(
    () => flow.nodes.find((n) => n.id === selectedNodeId) ?? flow.nodes[0] ?? null,
    [flow.nodes, selectedNodeId]
  );

  const activeSimNode = useMemo(
    () => flow.nodes.find((n) => n.id === simNodeId) ?? flow.nodes[0] ?? null,
    [flow.nodes, simNodeId]
  );

  const updateNode = (nodeId: string, updater: (node: ChatFlowNode) => ChatFlowNode) => {
    setFlow((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? updater(n) : n)),
    }));
  };

  const addPieceAt = (kind: PieceTemplateKind, x: number, y: number) => {
    if (flow.nodes.length >= 25) return;
    const piece = buildPieceFromTemplate(kind, flow.nodes.length, x, y, flow.startNodeId);
    setFlow((prev) => ({
      ...prev,
      nodes: [...prev.nodes, piece],
    }));
    setSelectedNodeId(piece.id);
    setRightTab('editor');
    setFeedback(null);
  };

  const handlePaletteClick = (kind: PieceTemplateKind) => {
    const scrollEl = canvasScrollRef.current;
    const baseX = scrollEl ? scrollEl.scrollLeft / zoom + 120 : 140;
    const baseY = scrollEl ? scrollEl.scrollTop / zoom + 110 : 120;
    const jitter = (flow.nodes.length % 5) * 34;
    addPieceAt(kind, baseX + jitter, baseY + jitter);
  };

  const handleCanvasDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleCanvasDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const kind = e.dataTransfer.getData('application/x-ulep-piece') as PieceTemplateKind;
    if (!kind || !canvasSurfaceRef.current) return;
    const rect = canvasSurfaceRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / zoom - PIECE_WIDTH / 2;
    const y = (e.clientY - rect.top) / zoom - 28;
    addPieceAt(kind, x, y);
  };

  const handleStartPieceDrag = (e: React.PointerEvent, node: ChatFlowNode) => {
    if ((e.target as HTMLElement).closest('button, input, textarea, select, [data-port="true"]')) {
      return;
    }
    e.stopPropagation();
    setSelectedNodeId(node.id);
    setDraggingNodeId(node.id);
    dragOffsetRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: node.position?.x ?? 40,
      origY: node.position?.y ?? 40,
    };
  };

  const handleStartWireDrag = (
    e: React.PointerEvent,
    node: ChatFlowNode,
    option: ChatFlowOption,
    optIndex: number
  ) => {
    e.stopPropagation();
    const fromX = (node.position?.x ?? 40) + PIECE_WIDTH;
    const fromY = getOptionAnchorY(node, optIndex);
    setConnectingWire({
      fromNodeId: node.id,
      optionId: option.id,
      fromX,
      fromY,
      currX: fromX + 30,
      currY: fromY,
    });
  };

  const handleDeleteNode = (nodeId: string) => {
    if (flow.nodes.length <= 1 || nodeId === flow.startNodeId) return;
    setFlow((prev) => ({
      ...prev,
      nodes: prev.nodes
        .filter((n) => n.id !== nodeId)
        .map((n) => ({
          ...n,
          options: n.options.map((opt) =>
            opt.action === 'next' && opt.nextNodeId === nodeId
              ? { ...opt, nextNodeId: prev.startNodeId }
              : opt
          ),
        })),
    }));
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(flow.startNodeId);
    }
  };

  const handleAddOption = (nodeId: string) => {
    updateNode(nodeId, (node) => {
      if (node.options.length >= 8) return node;
      return {
        ...node,
        options: [
          ...node.options,
          {
            id: `opt_${Date.now().toString(36)}_${node.options.length + 1}`,
            label: 'Nueva opción',
            action: 'handoff',
          },
        ],
      };
    });
  };

  const handleUpdateOption = (
    nodeId: string,
    optId: string,
    patch: Partial<ChatFlowOption>
  ) => {
    updateNode(nodeId, (node) => ({
      ...node,
      options: node.options.map((opt) => {
        if (opt.id !== optId) return opt;
        const nextAction: ChatFlowOptionAction = patch.action ?? opt.action;
        return {
          ...opt,
          ...patch,
          nextNodeId:
            nextAction === 'next'
              ? patch.nextNodeId ?? opt.nextNodeId ?? flow.startNodeId
              : undefined,
        };
      }),
    }));
  };

  const handleRemoveOption = (nodeId: string, optId: string) => {
    updateNode(nodeId, (node) => ({
      ...node,
      options: node.options.filter((opt) => opt.id !== optId),
    }));
  };

  const persistCatalog = async (nextFlows: SavedChatFlow[], successMsg: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveEmpresaFlowsCatalog(token, nextFlows);
      setFlows(saved.flows);
      setFeedback({ type: 'ok', text: successMsg });
      return saved.flows;
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudieron guardar los flujos.',
      });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActiveFlow = async (targetFlowId: string) => {
    if (saving) return;
    const target = flows.find((f) => f.id === targetFlowId);
    if (!target) return;

    const willActivate = !target.isActive;
    const nextFlows = flows.map((f) => ({
      ...f,
      // Strict single-active rule: activating one automatically deactivates all others
      isActive: willActivate ? f.id === targetFlowId : false,
      updatedAt: f.id === targetFlowId ? new Date().toISOString() : f.updatedAt,
    }));

    await persistCatalog(
      nextFlows,
      willActivate
        ? `"${target.name}" ahora es el único flujo activo en el chat público.`
        : `"${target.name}" fue pausado. Actualmente no hay ningún flujo activo.`
    );
  };

  const handleCreateFlow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const name = newFlowName.trim();
    if (!name) return;

    const nowIso = new Date().toISOString();
    const flowDef =
      newFlowTemplate === 'blank'
        ? buildBlankFlow(name)
        : ensureNodePositions(DEFAULT_CHAT_FLOW);

    const created: SavedChatFlow = {
      id: `flow_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.slice(0, 80),
      description: newFlowDesc.trim().slice(0, 200),
      isActive: newFlowActivate,
      flow: flowDef,
      updatedAt: nowIso,
    };

    const nextFlows: SavedChatFlow[] = [
      ...flows.map((f) => (newFlowActivate ? { ...f, isActive: false } : f)),
      created,
    ];

    const saved = await persistCatalog(
      nextFlows,
      newFlowActivate
        ? `Flujo "${created.name}" creado y activado para el chat público.`
        : `Flujo "${created.name}" creado correctamente.`
    );
    if (saved) {
      const savedCreated = saved.find((f) => f.id === created.id) ?? created;
      setShowCreateModal(false);
      setNewFlowName('');
      setNewFlowDesc('');
      setNewFlowTemplate('general');
      setNewFlowActivate(false);
      openFlowInEditor(savedCreated);
    }
  };

  const handleDuplicateFlow = async (source: SavedChatFlow) => {
    if (saving || flows.length >= 20) return;
    const copy: SavedChatFlow = {
      ...source,
      id: `flow_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${source.name} (copia)`.slice(0, 80),
      isActive: false, // Never create a second active flow
      updatedAt: new Date().toISOString(),
    };
    await persistCatalog([...flows, copy], `Flujo duplicado como "${copy.name}".`);
  };

  const handleDeleteFlow = async (flowId: string) => {
    if (saving) return;
    const target = flows.find((f) => f.id === flowId);
    const nextFlows = flows.filter((f) => f.id !== flowId);
    const saved = await persistCatalog(
      nextFlows,
      target ? `Flujo "${target.name}" eliminado.` : 'Flujo eliminado.'
    );
    if (saved) {
      setConfirmDeleteFlowId(null);
    }
  };

  const handleSave = async () => {
    if (!editingFlowId || saving) return;
    const cleanName = editingName.trim() || 'Flujo sin nombre';
    const cleanDesc = editingDescription.trim();
    const nowIso = new Date().toISOString();

    const nextFlows = flows.map((item) => {
      if (item.id === editingFlowId) {
        return {
          ...item,
          name: cleanName.slice(0, 80),
          description: cleanDesc.slice(0, 200),
          isActive: flowEnabled,
          flow,
          updatedAt: nowIso,
        };
      }
      // Strict single-active rule: activating the edited flow deactivates all others
      return flowEnabled ? { ...item, isActive: false } : item;
    });

    const saved = await persistCatalog(
      nextFlows,
      flowEnabled
        ? `Flujo "${cleanName}" guardado y publicado como único flujo activo.`
        : `Cambios guardados en "${cleanName}" (flujo inactivo).`
    );

    if (saved) {
      const updated = saved.find((f) => f.id === editingFlowId);
      if (updated) {
        const laidOut = ensureNodePositions(updated.flow);
        setEditingName(updated.name);
        setEditingDescription(updated.description);
        setFlowEnabled(updated.isActive);
        setFlow(laidOut);
        resetSimulator(laidOut);
      }
    }
  };

  const handleSimOptionClick = (opt: ChatFlowOption) => {
    const userBubble: SimMessage = {
      id: `sim_u_${Date.now()}_${opt.id}`,
      sender: 'visitor',
      text: opt.label,
    };

    if (opt.action === 'handoff') {
      setSimMessages((prev) => [
        ...prev,
        userBubble,
        {
          id: `sim_h_${Date.now()}`,
          sender: 'system',
          text: 'Se abre el chat en vivo para conectar con un asesor en el panel Chat.',
        },
      ]);
      setSimEndedState('handoff');
      return;
    }

    if (opt.action === 'whatsapp') {
      setSimMessages((prev) => [
        ...prev,
        userBubble,
        {
          id: `sim_w_${Date.now()}`,
          sender: 'system',
          text: 'Se redirige al visitante al número de WhatsApp configurado en Línea.',
        },
      ]);
      setSimEndedState('whatsapp');
      return;
    }

    const targetNode =
      flow.nodes.find((n) => n.id === opt.nextNodeId) ?? flow.nodes[0];
    if (targetNode) {
      setSimNodeId(targetNode.id);
      setSimMessages((prev) => [
        ...prev,
        userBubble,
        {
          id: `sim_b_${Date.now()}_${targetNode.id}`,
          sender: 'bot',
          text: targetNode.message,
        },
      ]);
    }
  };

  // Compute SVG connection curves between pieces
  const connectionEdges = useMemo(() => {
    const nodeMap = new Map(flow.nodes.map((n) => [n.id, n]));
    const edges: Array<{
      key: string;
      path: string;
      isLoopBack: boolean;
      isSelected: boolean;
    }> = [];

    flow.nodes.forEach((source) => {
      const sx = (source.position?.x ?? 40) + PIECE_WIDTH;
      source.options.forEach((opt, optIdx) => {
        if (opt.action !== 'next' || !opt.nextNodeId) return;
        const target = nodeMap.get(opt.nextNodeId);
        if (!target || target.id === source.id) return;

        const sy = getOptionAnchorY(source, optIdx);
        const tx = target.position?.x ?? 40;
        const ty = (target.position?.y ?? 40) + 22;

        const dx = Math.max(70, Math.abs(tx - sx) * 0.52);
        const isLoopBack = tx < sx - 20;

        const path = isLoopBack
          ? `M ${sx} ${sy} C ${sx + 95} ${sy + 45}, ${tx - 95} ${ty + 55}, ${tx} ${ty}`
          : `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`;

        edges.push({
          key: `${source.id}_${opt.id}_${target.id}`,
          path,
          isLoopBack,
          isSelected: selectedNodeId === source.id || selectedNodeId === target.id,
        });
      });
    });

    return edges;
  }, [flow.nodes, selectedNodeId]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-ink-muted gap-2.5">
        <Loader2 className="w-5 h-5 animate-spin text-brand" />
        <span className="text-[14px] font-medium">Cargando flujos de chat...</span>
      </div>
    );
  }

  const activeFlowInCatalog = flows.find((f) => f.isActive) ?? null;

  /* VIEW 1: ORGANIZED FLOW CARDS GRID (CUADROS DE FLUJOS) */
  if (!editingFlowId) {
    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-y-auto bg-slate-50">
        {/* Top Library Header */}
        <div className="px-5 sm:px-7 py-4 bg-white border-b border-border-subtle flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h1 className="font-display text-[19px] sm:text-[21px] font-bold text-brand-dark tracking-tight">
              Flujos de Chats
            </h1>
            <p className="text-[13px] text-ink-muted">
              {flows.length} {flows.length === 1 ? 'flujo creado' : 'flujos creados'} ·{' '}
              {activeFlowInCatalog
                ? `Activo ahora: ${activeFlowInCatalog.name}`
                : 'Ningún flujo activo'}{' '}
              · Solo 1 flujo puede estar activo a la vez
            </p>
          </div>

          <button
            type="button"
            disabled={saving || flows.length >= 20}
            onClick={() => {
              setNewFlowName('');
              setNewFlowDesc('');
              setNewFlowTemplate('general');
              setNewFlowActivate(flows.length === 0);
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white text-[13.5px] font-semibold px-4 py-2.5 transition-colors cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Crear nuevo flujo</span>
          </button>
        </div>

        {feedback && (
          <div
            className={`px-5 sm:px-7 py-2.5 text-[13px] font-medium flex items-center gap-2 border-b shrink-0 ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Flow Cards Grid */}
        <div className="p-5 sm:p-7 max-w-6xl w-full mx-auto">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {flows.map((item) => {
              const isDeletingThis = confirmDeleteFlowId === item.id;
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl bg-white border p-5 flex flex-col justify-between gap-4 transition-all ${
                    item.isActive
                      ? 'border-emerald-400 shadow-sm ring-2 ring-emerald-500/15'
                      : 'border-border-subtle hover:border-brand/40 shadow-2xs'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            item.isActive
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-sky-50 text-brand border border-brand/15'
                          }`}
                        >
                          <GitBranch className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <h2 className="font-display text-[15.5px] font-bold text-brand-dark leading-snug truncate">
                            {item.name}
                          </h2>
                          <p
                            className={`text-[11.5px] font-bold ${
                              item.isActive ? 'text-emerald-700' : 'text-ink-muted'
                            }`}
                          >
                            {item.isActive ? 'Activo en chat público' : 'Inactivo'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {item.description ? (
                      <p className="text-[13px] text-ink-muted line-clamp-2 leading-relaxed">
                        {item.description}
                      </p>
                    ) : (
                      <p className="text-[12.5px] text-ink-muted/75 italic">
                        Sin descripción registrada
                      </p>
                    )}

                    <p className="text-[12px] text-ink-muted tabular-nums">
                      {item.flow.nodes.length}{' '}
                      {item.flow.nodes.length === 1 ? 'pieza' : 'piezas'} · Actualizado{' '}
                      {formatFlowDate(item.updatedAt)}
                    </p>
                  </div>

                  {/* Card Actions */}
                  <div className="pt-3 border-t border-border-subtle/80 space-y-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openFlowInEditor(item)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-dark hover:bg-brand text-white text-[12.5px] font-semibold py-2 px-3 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Editar flujo</span>
                      </button>

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleToggleActiveFlow(item.id)}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border text-[12.5px] font-semibold py-2 px-3 transition-colors cursor-pointer ${
                          item.isActive
                            ? 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                            : 'border-border-subtle bg-white hover:bg-slate-50 text-brand-dark'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{item.isActive ? 'Activo' : 'Activar'}</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={saving || flows.length >= 20}
                        onClick={() => void handleDuplicateFlow(item)}
                        className="inline-flex items-center gap-1 text-[12px] font-semibold text-ink-muted hover:text-brand-dark cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Duplicar</span>
                      </button>

                      {isDeletingThis ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleDeleteFlow(item.id)}
                            className="rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11.5px] font-semibold px-2.5 py-1 cursor-pointer"
                          >
                            Eliminar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteFlowId(null)}
                            className="rounded-lg border border-border-subtle bg-white text-ink-muted text-[11.5px] font-semibold px-2 py-1 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteFlowId(item.id)}
                          className="inline-flex items-center gap-1 text-[12px] font-semibold text-ink-muted hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Eliminar</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Create New Flow Card */}
            {flows.length < 20 && (
              <button
                type="button"
                onClick={() => {
                  setNewFlowName('');
                  setNewFlowDesc('');
                  setNewFlowTemplate('general');
                  setNewFlowActivate(flows.length === 0);
                  setShowCreateModal(true);
                }}
                className="rounded-2xl border-2 border-dashed border-border-subtle hover:border-brand bg-white/60 hover:bg-white p-6 flex flex-col items-center justify-center text-center gap-2.5 min-h-[210px] transition-colors cursor-pointer group"
              >
                <span className="w-11 h-11 rounded-2xl bg-sky-50 group-hover:bg-brand text-brand group-hover:text-white flex items-center justify-center transition-colors">
                  <Plus className="w-5 h-5" />
                </span>
                <div>
                  <p className="font-display text-[15px] font-bold text-brand-dark">
                    Crear nuevo flujo
                  </p>
                  <p className="text-[12.5px] text-ink-muted mt-0.5 max-w-[220px]">
                    Diseña un recorrido independiente y actívalo cuando lo necesites.
                  </p>
                </div>
              </button>
            )}
          </div>
        </div>

        {/* Create New Flow Modal */}
        {showCreateModal && (
          <div className="fixed inset-0 z-40 bg-brand-dark/45 flex items-center justify-center p-4">
            <form
              onSubmit={(e) => void handleCreateFlow(e)}
              className="w-full max-w-md rounded-2xl bg-white border border-border-subtle shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
                <h2 className="font-display text-[17px] font-bold text-brand-dark">
                  Crear nuevo flujo de chat
                </h2>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  aria-label="Cerrar ventana"
                  className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-ink-muted cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-[12.5px] font-semibold text-brand-dark">
                    Nombre del flujo *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={newFlowName}
                    onChange={(e) => setNewFlowName(e.target.value)}
                    placeholder="Ej. Inscripciones 2026, Donaciones, Horario nocturno..."
                    className="w-full rounded-xl border border-border-subtle px-3.5 py-2.5 text-[14px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[12.5px] font-semibold text-brand-dark">
                    Descripción corta (opcional)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={200}
                    value={newFlowDesc}
                    onChange={(e) => setNewFlowDesc(e.target.value)}
                    placeholder="Para qué sirve o cuándo se usa este flujo..."
                    className="w-full rounded-xl border border-border-subtle px-3.5 py-2 text-[13.5px] text-ink resize-none focus:outline-none focus:ring-2 focus:ring-brand"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-[12.5px] font-semibold text-brand-dark">
                    Punto de partida
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewFlowTemplate('general')}
                      className={`rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        newFlowTemplate === 'general'
                          ? 'border-brand bg-sky-50 text-brand-dark'
                          : 'border-border-subtle bg-white text-ink-muted hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-[12.5px] font-bold">Plantilla base</p>
                      <p className="text-[11px] opacity-80">Menú con piezas listas</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewFlowTemplate('blank')}
                      className={`rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        newFlowTemplate === 'blank'
                          ? 'border-brand bg-sky-50 text-brand-dark'
                          : 'border-border-subtle bg-white text-ink-muted hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-[12.5px] font-bold">En blanco</p>
                      <p className="text-[11px] opacity-80">Solo pieza de inicio</p>
                    </button>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-border-subtle bg-slate-50 px-3.5 py-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newFlowActivate}
                    onChange={(e) => setNewFlowActivate(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-brand rounded cursor-pointer"
                  />
                  <span className="text-[12.5px] text-brand-dark leading-snug">
                    <strong className="font-semibold">Activar inmediatamente</strong> en el chat público (desactivará cualquier otro flujo activo).
                  </span>
                </label>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-border-subtle flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-xl border border-border-subtle bg-white hover:bg-slate-100 text-ink-muted text-[13px] font-semibold px-4 py-2 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || !newFlowName.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white text-[13px] font-semibold px-4 py-2 cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>Crear y abrir editor</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  /* VIEW 2: VISUAL DRAGGABLE PIECE CANVAS EDITOR */
  const paletteTemplates: Array<{
    kind: PieceTemplateKind;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
  }> = [
    {
      kind: 'menu',
      label: 'Mensaje',
      icon: MessageSquare,
      accentClass: 'text-brand bg-sky-50 border-brand/25',
    },
    {
      kind: 'question',
      label: 'Opciones',
      icon: HelpCircle,
      accentClass: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    },
    {
      kind: 'handoff',
      label: 'Asesor',
      icon: Headphones,
      accentClass: 'text-brand-dark bg-slate-100 border-slate-300',
    },
    {
      kind: 'whatsapp',
      label: 'WhatsApp',
      icon: ExternalLink,
      accentClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50">
      {/* Top Editor Toolbar with Back to Library + Editable Flow Name + Single-Active Switch */}
      <div className="px-4 sm:px-6 py-3 bg-white border-b border-border-subtle flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              setEditingFlowId(null);
              setFeedback(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-slate-50 hover:bg-slate-100 text-brand-dark text-[12.5px] font-semibold px-3 py-2 shrink-0 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Mis flujos</span>
          </button>

          <div className="min-w-0 flex-1 max-w-md">
            <input
              type="text"
              value={editingName}
              onChange={(e) => setEditingName(e.target.value)}
              maxLength={80}
              aria-label="Nombre del flujo"
              placeholder="Nombre del flujo"
              className="w-full font-display text-[16px] sm:text-[18px] font-bold text-brand-dark bg-transparent border border-transparent hover:border-border-subtle focus:border-brand focus:bg-white rounded-lg px-2 py-0.5 focus:outline-none truncate"
            />
            <p className="text-[12px] text-ink-muted px-2 truncate">
              Arrastra piezas al lienzo, deslízalas para ordenar y conecta sus puntos azules.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label
            title="Solo 1 flujo puede estar activo a la vez"
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border cursor-pointer select-none ${
              flowEnabled
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-border-subtle bg-slate-50 text-brand-dark'
            }`}
          >
            <input
              type="checkbox"
              checked={flowEnabled}
              onChange={(e) => setFlowEnabled(e.target.checked)}
              className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
            />
            <span className="text-[12.5px] font-semibold">
              {flowEnabled ? 'Flujo activo (único)' : 'Flujo inactivo'}
            </span>
          </label>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-60 text-white text-[13px] font-semibold px-4 py-2 transition-colors cursor-pointer shadow-xs"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Guardar y publicar</span>
          </button>
        </div>
      </div>

      {/* Draggable Piece Palette + Canvas Controls */}
      <div className="px-4 sm:px-6 py-2.5 bg-slate-50 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11.5px] font-bold uppercase tracking-wider text-ink-muted mr-1">
            Piezas deslizables:
          </span>
          {paletteTemplates.map((tpl) => {
            const Icon = tpl.icon;
            return (
              <button
                key={tpl.kind}
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-ulep-piece', tpl.kind);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => handlePaletteClick(tpl.kind)}
                title="Arrastra al lienzo o haz clic para añadir"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[12.5px] font-semibold transition-transform hover:-translate-y-0.5 active:scale-95 cursor-grab active:cursor-grabbing shadow-2xs ${tpl.accentClass}`}
              >
                <GripVertical className="w-3.5 h-3.5 opacity-60" />
                <Icon className="w-3.5 h-3.5" />
                <span>{tpl.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFlow((prev) => autoArrangeNodes(prev))}
            title="Ordenar piezas automáticamente"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-white hover:bg-slate-100 text-brand-dark text-[12px] font-semibold px-2.5 py-1.5 cursor-pointer"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-brand" />
            <span className="hidden sm:inline">Ordenar</span>
          </button>

          <div className="inline-flex items-center rounded-lg border border-border-subtle bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.1).toFixed(2))))}
              aria-label="Alejar lienzo"
              className="p-1.5 hover:bg-slate-100 text-brand-dark cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[11.5px] font-bold text-brand-dark tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
              aria-label="Acercar lienzo"
              className="p-1.5 hover:bg-slate-100 text-brand-dark cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-5 py-2 text-[12.5px] font-medium flex items-center gap-2 border-b shrink-0 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Main Split: Draggable Visual Canvas + Right Inspector/Simulator Drawer */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Visual Draggable Piece Canvas */}
        <div
          ref={canvasScrollRef}
          onDragOver={handleCanvasDragOver}
          onDrop={handleCanvasDrop}
          className="flex-1 relative overflow-auto bg-[#f4f7fb] select-none min-h-[380px]"
          style={{
            backgroundImage: 'radial-gradient(#cbd5e1 1.15px, transparent 1.15px)',
            backgroundSize: `${Math.round(22 * zoom)}px ${Math.round(22 * zoom)}px`,
          }}
        >
          <div
            ref={canvasSurfaceRef}
            className="relative origin-top-left"
            style={{
              width: `${CANVAS_WIDTH}px`,
              height: `${CANVAS_HEIGHT}px`,
              transform: `scale(${zoom})`,
            }}
          >
            {/* SVG Connections Layer */}
            <svg
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              className="absolute inset-0 pointer-events-none overflow-visible"
            >
              <defs>
                <marker
                  id="ulep-arrow-default"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94a3b8" />
                </marker>
                <marker
                  id="ulep-arrow-active"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#1D4ED8" />
                </marker>
              </defs>

              {connectionEdges.map((edge) => (
                <path
                  key={edge.key}
                  d={edge.path}
                  fill="none"
                  stroke={edge.isSelected ? '#1D4ED8' : '#94a3b8'}
                  strokeWidth={edge.isSelected ? 2.5 : 2}
                  strokeDasharray={edge.isLoopBack ? '6 5' : undefined}
                  markerEnd={edge.isSelected ? 'url(#ulep-arrow-active)' : 'url(#ulep-arrow-default)'}
                />
              ))}

              {/* Active drag-to-connect live wire */}
              {connectingWire && (
                <path
                  d={`M ${connectingWire.fromX} ${connectingWire.fromY} C ${
                    connectingWire.fromX + 70
                  } ${connectingWire.fromY}, ${connectingWire.currX - 70} ${
                    connectingWire.currY
                  }, ${connectingWire.currX} ${connectingWire.currY}`}
                  fill="none"
                  stroke="#EAB308"
                  strokeWidth={3}
                  strokeDasharray="6 4"
                />
              )}
            </svg>

            {/* Draggable Piece Cards */}
            {flow.nodes.map((node) => {
              const isSelected = node.id === selectedNode?.id;
              const isStart = node.id === flow.startNodeId;
              const isDragging = draggingNodeId === node.id;
              const isDropTarget =
                connectingWire !== null &&
                connectingWire.fromNodeId !== node.id &&
                hoveredTargetNodeId === node.id;

              return (
                <div
                  key={node.id}
                  onPointerDown={(e) => handleStartPieceDrag(e, node)}
                  onPointerEnter={() => {
                    if (connectingWire && connectingWire.fromNodeId !== node.id) {
                      setHoveredTargetNodeId(node.id);
                    }
                  }}
                  onPointerLeave={() => {
                    if (hoveredTargetNodeId === node.id) {
                      setHoveredTargetNodeId(null);
                    }
                  }}
                  style={{
                    width: `${PIECE_WIDTH}px`,
                    transform: `translate(${node.position?.x ?? 40}px, ${node.position?.y ?? 40}px)`,
                  }}
                  className={`absolute top-0 left-0 rounded-2xl bg-white border-2 transition-shadow ${
                    isDragging
                      ? 'z-30 shadow-2xl border-brand cursor-grabbing ring-4 ring-brand/15'
                      : isDropTarget
                        ? 'z-20 shadow-xl border-accent ring-4 ring-accent/25'
                        : isSelected
                          ? 'z-20 shadow-lg border-brand cursor-grab'
                          : 'z-10 shadow-sm border-border-subtle hover:border-brand/50 cursor-grab'
                  }`}
                >
                  {/* Input Anchor Port (Left) */}
                  <span
                    aria-hidden="true"
                    className={`absolute -left-2 top-[17px] w-3.5 h-3.5 rounded-full border-2 border-white shadow-xs ${
                      isDropTarget
                        ? 'bg-accent scale-125'
                        : isStart
                          ? 'bg-emerald-500'
                          : 'bg-brand'
                    }`}
                  />

                  {/* Piece Header */}
                  <div
                    className={`px-3.5 py-2.5 rounded-t-[14px] flex items-center justify-between gap-2 border-b ${
                      isStart
                        ? 'bg-brand-dark text-white border-brand-dark'
                        : 'bg-slate-50 text-brand-dark border-border-subtle'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical
                        className={`w-4 h-4 shrink-0 ${
                          isStart ? 'text-white/60' : 'text-ink-muted/60'
                        }`}
                      />
                      <span className="text-[13px] font-bold truncate">{node.title}</span>
                    </div>
                    {isStart && (
                      <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-accent text-brand-dark shrink-0">
                        Inicio
                      </span>
                    )}
                  </div>

                  {/* Piece Message Snippet */}
                  <div className="px-3.5 py-2.5 border-b border-border-subtle/70">
                    <p className="text-[12px] text-ink-muted line-clamp-3 leading-relaxed">
                      {node.message}
                    </p>
                  </div>

                  {/* Piece Options with Output Wire Handles */}
                  <div className="p-2.5 space-y-1.5">
                    {node.options.length === 0 ? (
                      <p className="text-[11px] text-ink-muted/70 text-center py-1">
                        Sin opciones
                      </p>
                    ) : (
                      node.options.map((opt, optIdx) => (
                        <div
                          key={opt.id}
                          className="relative flex items-center justify-between gap-2 rounded-lg bg-slate-50 border border-border-subtle/80 px-2.5 py-1.5 text-[11.5px]"
                        >
                          <span className="font-semibold text-brand-dark truncate pr-1">
                            {opt.label}
                          </span>
                          {opt.action === 'handoff' ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-brand shrink-0">
                              Asesor
                            </span>
                          ) : opt.action === 'whatsapp' ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 shrink-0">
                              WhatsApp
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 text-ink-muted shrink-0">
                              Paso
                            </span>
                          )}

                          {/* Draggable Output Wire Port */}
                          <button
                            type="button"
                            data-port="true"
                            onPointerDown={(e) => handleStartWireDrag(e, node, opt, optIdx)}
                            title="Arrastra este punto hacia otra pieza para conectarla"
                            aria-label={`Conectar opción ${opt.label} con otra pieza`}
                            className="absolute -right-[13px] top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-brand hover:bg-accent border-2 border-white shadow-sm cursor-crosshair transition-transform hover:scale-125"
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Side Panel: Switchable Editor de Pieza / Pantalla Interactiva de Prueba */}
        <aside className="w-full lg:w-[370px] xl:w-[395px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-border-subtle flex flex-col min-h-0">
          {/* Panel Switcher Tabs */}
          <div className="p-2.5 border-b border-border-subtle bg-slate-50 grid grid-cols-2 gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setRightTab('editor')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-[12.5px] font-bold transition-colors cursor-pointer ${
                rightTab === 'editor'
                  ? 'bg-brand-dark text-white shadow-xs'
                  : 'bg-white text-ink-muted hover:text-brand-dark border border-border-subtle'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Editar pieza</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRightTab('preview');
                resetSimulator(flow);
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-[12.5px] font-bold transition-colors cursor-pointer ${
                rightTab === 'preview'
                  ? 'bg-brand-dark text-white shadow-xs'
                  : 'bg-white text-ink-muted hover:text-brand-dark border border-border-subtle'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Probar flujo</span>
            </button>
          </div>

          {rightTab === 'editor' ? (
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {selectedNode ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-brand-dark min-w-0">
                      <GitBranch className="w-4 h-4 text-brand shrink-0" />
                      <h2 className="font-display text-[15px] font-bold truncate">
                        {selectedNode.title}
                      </h2>
                    </div>

                    {selectedNode.id !== flow.startNodeId && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setFlow((prev) => ({ ...prev, startNodeId: selectedNode.id }))
                          }
                          className="text-[11.5px] font-bold text-brand hover:underline cursor-pointer"
                        >
                          Hacer inicio
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteNode(selectedNode.id)}
                          aria-label="Eliminar pieza"
                          className="w-7 h-7 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[12px] font-semibold text-brand-dark">
                      Título de la pieza
                    </label>
                    <input
                      type="text"
                      value={selectedNode.title}
                      onChange={(e) =>
                        updateNode(selectedNode.id, (n) => ({ ...n, title: e.target.value }))
                      }
                      maxLength={80}
                      className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[12px] font-semibold text-brand-dark">
                      Mensaje automático
                    </label>
                    <textarea
                      rows={3}
                      value={selectedNode.message}
                      onChange={(e) =>
                        updateNode(selectedNode.id, (n) => ({ ...n, message: e.target.value }))
                      }
                      maxLength={800}
                      className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-[13.5px] text-ink resize-none focus:outline-none focus:ring-2 focus:ring-brand"
                    />
                  </div>

                  <div className="pt-2 border-t border-border-subtle space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-bold text-brand-dark">
                        Botones ({selectedNode.options.length}/8)
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAddOption(selectedNode.id)}
                        disabled={selectedNode.options.length >= 8}
                        className="inline-flex items-center gap-1 rounded-lg bg-brand-dark hover:bg-brand disabled:opacity-50 text-white text-[11.5px] font-semibold px-2.5 py-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Agregar</span>
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {selectedNode.options.map((opt, idx) => (
                        <div
                          key={opt.id}
                          className="rounded-xl border border-border-subtle bg-slate-50 p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase text-brand">
                              Botón {idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveOption(selectedNode.id, opt.id)}
                              aria-label="Eliminar botón"
                              className="text-ink-muted hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <input
                            type="text"
                            value={opt.label}
                            onChange={(e) =>
                              handleUpdateOption(selectedNode.id, opt.id, {
                                label: e.target.value,
                              })
                            }
                            maxLength={80}
                            placeholder="Texto del botón"
                            className="w-full rounded-lg border border-border-subtle bg-white px-2.5 py-1.5 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                          />

                          <select
                            value={opt.action}
                            onChange={(e) =>
                              handleUpdateOption(selectedNode.id, opt.id, {
                                action: e.target.value as ChatFlowOptionAction,
                              })
                            }
                            className="w-full rounded-lg border border-border-subtle bg-white px-2.5 py-1.5 text-[12.5px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                          >
                            <option value="next">Ir a otra pieza</option>
                            <option value="handoff">Conectar con asesor en vivo</option>
                            <option value="whatsapp">Redirigir a WhatsApp</option>
                          </select>

                          {opt.action === 'next' && (
                            <select
                              value={opt.nextNodeId ?? flow.startNodeId}
                              onChange={(e) =>
                                handleUpdateOption(selectedNode.id, opt.id, {
                                  nextNodeId: e.target.value,
                                })
                              }
                              className="w-full rounded-lg border border-border-subtle bg-white px-2.5 py-1.5 text-[12.5px] text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                            >
                              {flow.nodes.map((target) => (
                                <option key={target.id} value={target.id}>
                                  → {target.title}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-[13px] text-ink-muted text-center py-8">
                  Selecciona una pieza en el lienzo para editarla.
                </p>
              )}
            </div>
          ) : (
            /* Live Interactive Simulator Screen */
            <div className="flex-1 flex flex-col min-h-0 p-4 bg-slate-100/80">
              <div className="flex items-center justify-between mb-2.5 shrink-0">
                <span className="text-[12px] font-bold text-brand-dark">
                  Simulador de conversación
                </span>
                <button
                  type="button"
                  onClick={() => resetSimulator(flow)}
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reiniciar</span>
                </button>
              </div>

              <div className="flex-1 flex flex-col rounded-2xl bg-white border border-border-subtle shadow-md overflow-hidden min-h-0">
                <div className="bg-brand-dark text-white px-4 py-3 shrink-0">
                  <p className="font-display text-[14px] font-bold leading-tight">
                    Chat en línea
                  </p>
                  <p className="text-[11px] text-white/75">La Fundación ULEP</p>
                </div>

                <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-slate-50/70">
                  {simMessages.map((msg) => {
                    if (msg.sender === 'system') {
                      return (
                        <div
                          key={msg.id}
                          className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[12px] text-amber-900 font-medium"
                        >
                          {msg.text}
                        </div>
                      );
                    }
                    const isVisitor = msg.sender === 'visitor';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isVisitor ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap ${
                            isVisitor
                              ? 'bg-brand text-white rounded-br-sm'
                              : 'bg-white border border-border-subtle text-ink rounded-bl-sm shadow-2xs'
                          }`}
                        >
                          {!isVisitor && (
                            <p className="text-[10.5px] font-bold text-brand-dark mb-0.5">
                              La Fundación ULEP
                            </p>
                          )}
                          <p>{msg.text}</p>
                        </div>
                      </div>
                    );
                  })}

                  {simEndedState === 'none' && activeSimNode && activeSimNode.options.length > 0 && (
                    <div className="pt-1 flex flex-col gap-1.5">
                      {activeSimNode.options.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSimOptionClick(opt)}
                          className="w-full text-left px-3 py-2 rounded-xl bg-white hover:bg-sky-50 border border-brand/25 hover:border-brand text-[12.5px] font-semibold text-brand-dark transition-colors flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span>{opt.label}</span>
                          {opt.action === 'whatsapp' ? (
                            <ExternalLink className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : opt.action === 'handoff' ? (
                            <Headphones className="w-3.5 h-3.5 text-brand shrink-0" />
                          ) : null}
                        </button>
                      ))}
                    </div>
                  )}

                  {simEndedState !== 'none' && (
                    <button
                      type="button"
                      onClick={() => resetSimulator(flow)}
                      className="w-full rounded-xl bg-brand-dark hover:bg-brand text-white text-[12.5px] font-semibold py-2 px-3 cursor-pointer"
                    >
                      Probar desde el inicio
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
