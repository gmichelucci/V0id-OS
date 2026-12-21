import { useState, useEffect, useRef, useCallback } from 'react';

export interface StudioToolStep {
  tool: string;
  args?: any;
  status: 'running' | 'done' | 'error';
  result?: any;
  error?: string;
}

export interface StudioApprovalRequest {
  approvalId: string;
  tool: string;
  command: string;
  reason: string;
}

export interface StudioChatMessage {
  sender: string;
  text: string;
  time: string;
  toolResults?: any[];
  isGold?: boolean;
}

interface UseStudioChatOptions {
  projectId: string;
  sessionId: string;
  greeting: string;
  greetingSender?: string;
  onTurnComplete?: () => Promise<void> | void;
}

export function useStudioChat({
  projectId,
  sessionId,
  greeting,
  greetingSender = 'V0id Core',
  onTurnComplete
}: UseStudioChatOptions) {
  const [messages, setMessages] = useState<StudioChatMessage[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [liveSteps, setLiveSteps] = useState<StudioToolStep[]>([]);
  const [pendingApproval, setPendingApproval] = useState<StudioApprovalRequest | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/chat?project=${encodeURIComponent(projectId)}&session_id=${encodeURIComponent(sessionId)}`
      );
      const data = await res.json();
      if (data.success && Array.isArray(data.messages) && data.messages.length > 0) {
        setMessages(
          data.messages.map((m: any) => ({
            sender: m.sender,
            text: m.text,
            time: m.created_at ? new Date(m.created_at).toLocaleTimeString() : 'Agora',
            toolResults: Array.isArray(m.tool_results) ? m.tool_results : [],
            isGold: Boolean(m.is_gold)
          }))
        );
        return;
      }
    } catch {}
    setMessages([{ sender: greetingSender, text: greeting, time: 'Agora', toolResults: [] }]);
  }, [projectId, sessionId, greeting, greetingSender]);

  useEffect(() => {
    abortRef.current?.abort();
    setPendingApproval(null);
    setLiveSteps([]);
    setIsThinking(false);
    loadHistory();
  }, [loadHistory]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsThinking(false);
    setPendingApproval(null);
  }, []);

  const respondApproval = useCallback(async (approvalId: string, approved: boolean) => {
    setPendingApproval(null);
    try {
      await fetch('/api/chat?action=approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvalId, approved })
      });
    } catch {}
  }, []);

  const markLastGold = useCallback(async (): Promise<boolean> => {
    const lastAiIdx = [...messages].map(m => !m.sender.includes('Você')).lastIndexOf(true);
    if (lastAiIdx === -1) return false;
    try {
      const res = await fetch('/api/chat?action=gold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: projectId, session_id: sessionId })
      });
      const data = await res.json();
      if (data.success && data.marked) {
        setMessages(prev => prev.map((m, i) => (i === lastAiIdx ? { ...m, isGold: true } : m)));
        return true;
      }
    } catch {}
    return false;
  }, [messages, projectId, sessionId]);

  const sendMessage = useCallback(
    async (rawText: string, extraToggles?: Record<string, any>) => {
      const text = rawText.trim();
      if (!text || isThinking) return;

      const controller = new AbortController();
      abortRef.current = controller;

      setMessages(prev => [
        ...prev,
        { sender: 'Você', text, time: new Date().toLocaleTimeString(), toolResults: [] }
      ]);
      setIsThinking(true);
      setLiveSteps([]);
      setPendingApproval(null);

      let streamText = '';
      let streamProvider = 'OmniRoute';
      let streamTier: any = 'Elite';

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          signal: controller.signal,
          body: JSON.stringify({
            message: text,
            project: projectId,
            session_id: sessionId,
            toggles: extraToggles,
            stream: true
          })
        });

        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        if (res.headers.get('content-type')?.includes('text/event-stream') && res.body) {
          setMessages(prev => [
            ...prev,
            { sender: 'V0id', text: '', time: new Date().toLocaleTimeString(), toolResults: [] }
          ]);

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() || '';

            for (const block of blocks) {
              if (!block.trim()) continue;
              const evMatch = block.match(/^event:\s*([a-zA-Z0-9_]+)/m);
              const dataMatch = block.match(/^data:\s*(.+)$/m);
              if (!dataMatch) continue;
              const eventName = evMatch ? evMatch[1] : 'message';
              let dataObj: any = {};
              try {
                dataObj = JSON.parse(dataMatch[1]);
              } catch {
                continue;
              }

              if (eventName === 'tool_start') {
                setLiveSteps(prev => [...prev, { tool: dataObj.tool, args: dataObj.args, status: 'running' }]);
              } else if (eventName === 'approval_required') {
                setPendingApproval(dataObj);
              } else if (eventName === 'tool_end') {
                setPendingApproval(null);
                setLiveSteps(prev => {
                  const copy = [...prev];
                  const idx = copy.map(s => s.tool).lastIndexOf(dataObj.tool);
                  const next: StudioToolStep = {
                    tool: dataObj.tool,
                    args: dataObj.args,
                    status: dataObj.error ? 'error' : 'done',
                    result: dataObj.result,
                    error: dataObj.error
                  };
                  if (idx !== -1) copy[idx] = next;
                  else copy.push(next);
                  return copy;
                });
              } else if (eventName === 'delta' && dataObj.chunk) {
                streamText += dataObj.chunk;
                setMessages(prev => {
                  const copy = [...prev];
                  const last = copy[copy.length - 1];
                  if (last && !last.sender.includes('Você')) {
                    copy[copy.length - 1] = { ...last, text: streamText };
                  }
                  return copy;
                });
              } else if (eventName === 'done') {
                streamText = dataObj.text || streamText;
                streamProvider = dataObj.provider || streamProvider;
                streamTier = dataObj.tier ?? streamTier;
                setMessages(prev => {
                  const copy = [...prev];
                  const last = copy[copy.length - 1];
                  if (last && !last.sender.includes('Você')) {
                    copy[copy.length - 1] = {
                      ...last,
                      sender: `${streamProvider} (${streamTier})`,
                      text: streamText,
                      toolResults: dataObj.toolResults || []
                    };
                  }
                  return copy;
                });
              } else if (eventName === 'error') {
                throw new Error(dataObj.error || 'Erro no agente');
              }
            }
          }
        } else {
          const data = await res.json();
          if (!data.success) throw new Error(data.error || 'Falha no agente');
          setMessages(prev => [
            ...prev,
            {
              sender: `${data.provider || 'OmniRoute'} (${data.tier || 'Elite'})`,
              text: data.text || '',
              time: new Date().toLocaleTimeString(),
              toolResults: data.toolResults || []
            }
          ]);
        }

        if (onTurnComplete) await onTurnComplete();
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setMessages(prev => [
            ...prev,
            {
              sender: 'Erro',
              text: err?.message || 'Falha ao executar comando.',
              time: new Date().toLocaleTimeString(),
              toolResults: []
            }
          ]);
        }
      } finally {
        abortRef.current = null;
        setIsThinking(false);
        setPendingApproval(null);
      }
    },
    [isThinking, projectId, sessionId, onTurnComplete]
  );

  return {
    messages,
    isThinking,
    liveSteps,
    pendingApproval,
    sendMessage,
    stop,
    respondApproval,
    markLastGold,
    reloadHistory: loadHistory
  };
}
