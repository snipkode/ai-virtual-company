import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentMessage } from '../../../shared/types';
import { MarkdownRenderer } from './MarkdownRenderer';

/**
 * Tracks only the single latest incoming agent message ID so at most one agent
 * animates with a typing cursor at any given time.
 */
export function useLiveTypingIds(messages: AgentMessage[]) {
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const activeLiveIdRef = useRef<string | null>(null);

  if (!initializedRef.current) {
    for (const m of messages) {
      seenIdsRef.current.add(m.id);
    }
    initializedRef.current = true;
  } else {
    let newestIncomingId: string | null = null;
    for (const m of messages) {
      if (!seenIdsRef.current.has(m.id)) {
        seenIdsRef.current.add(m.id);
        if (m.fromAgentId !== 'board_user') {
          newestIncomingId = m.id;
        }
      }
    }
    if (newestIncomingId) {
      activeLiveIdRef.current = newestIncomingId;
    }
  }

  const markComplete = useCallback((id: string) => {
    if (activeLiveIdRef.current === id) {
      activeLiveIdRef.current = null;
    }
  }, []);

  const isLive = useCallback((id: string) => activeLiveIdRef.current === id, []);

  return { isLive, markComplete };
}

interface StreamingTextProps {
  text: string;
  animate: boolean;
  onComplete?: () => void;
}

/**
 * Smoothly reveals incoming agent communication text with a natural typing cursor.
 */
export function StreamingText({ text, animate, onComplete }: StreamingTextProps) {
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const finishedTextRef = useRef<string | null>(animate ? null : text);
  const [visibleLen, setVisibleLen] = useState(() =>
    animate && finishedTextRef.current !== text ? 0 : text.length
  );

  useEffect(() => {
    if (!animate || finishedTextRef.current === text) {
      setVisibleLen(text.length);
      return;
    }

    setVisibleLen(0);
    let current = 0;
    const step = Math.max(1, Math.ceil(text.length / 75));
    const timer = setInterval(() => {
      current = Math.min(text.length, current + step);
      setVisibleLen(current);
      if (current >= text.length) {
        clearInterval(timer);
        finishedTextRef.current = text;
        onCompleteRef.current?.();
      }
    }, 22);

    return () => clearInterval(timer);
  }, [animate, text]);

  const isTyping =
    animate && finishedTextRef.current !== text && visibleLen < text.length;
  const shownText = isTyping ? text.slice(0, visibleLen) : text;

  return <MarkdownRenderer content={shownText} compact showCursor={isTyping} />;
}
