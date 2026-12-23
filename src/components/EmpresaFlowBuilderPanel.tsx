import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  GripVertical,
  Headphones,
  HelpCircle,
  LayoutGrid,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  fetchEmpresaFlow,
  saveEmpresaFlow,
} from '../security/empresaChatApi';
import {
  DEFAULT_CHAT_FLOW,
  type ChatFlowDefinition,
  type ChatFlowNode,
  type ChatFlowOption,
  type ChatFlowOptionAction,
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

export default function EmpresaFlowBuilderPanel({ token }: EmpresaFlowBuilderPanelProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [flowEnabled, setFlowEnabled] = useState(true);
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

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchEmpresaFlow(token)
      .then((data) => {
        if (!active) return;
        const laidOut = ensureNodePositions(data.flow);
        setFlowEnabled(data.flowEnabled);
        setFlow(laidOut);
        setSelectedNodeId(laidOut.startNodeId);
        resetSimulator(laidOut);
      })
      .catch((err) => {
        if (!active) return;
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'No se pudo cargar el flujo.',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveEmpresaFlow(token, { flowEnabled, flow });
      const laidOut = ensureNodePositions(saved.flow);
      setFlowEnabled(saved.flowEnabled);
      setFlow(laidOut);
      resetSimulator(laidOut);
      setFeedback({
        type: 'ok',
        text: 'Flujo visual guardado y publicado en vivo para los visitantes.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo guardar el flujo.',
      });
    } finally {
      setSaving(false);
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
        <span className="text-[14px] font-medium">Cargando lienzo de flujos...</span>
      </div>
    );
  }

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
      {/* Top Toolbar */}
      <div className="px-4 sm:px-6 py-3 bg-white border-b border-border-subtle flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h1 className="font-display text-[18px] sm:text-[20px] font-bold text-brand-dark tracking-tight leading-tight">
            Flujos de Chats
          </h1>
          <p className="text-[12.5px] text-ink-muted truncate">
            Arrastra piezas al lienzo, deslízalas para ordenar y conecta sus puntos azules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border-subtle bg-slate-50 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={flowEnabled}
              onChange={(e) => setFlowEnabled(e.target.checked)}
              className="w-4 h-4 accent-brand rounded cursor-pointer"
            />
            <span className="text-[12.5px] font-semibold text-brand-dark">
              {flowEnabled ? 'Flujo activo' : 'Flujo pausado'}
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
