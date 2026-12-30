'use client';
import { useEffect, useRef, useState } from 'react';
import { COPY_BUTTON_RESET_MS } from '@/constants/ui';

export type CopyButtonProps = {
  /** Raw string copied to the clipboard when the button is pressed. */
  text: string;
  /** Extra classes merged onto the button element. */
  className?: string;
  /** Milliseconds before the copied state resets back to idle. */
  resetAfterMs?: number;
} & React.ButtonHTMLAttributes<HTMLButtonElement>;

type CopyStatus = 'idle' | 'copied' | 'error';

const STATUS_LABEL: Record<CopyStatus, string> = {
  idle: 'Copy',
  copied: 'Copied',
  error: 'Retry',
};

const STATUS_ANNOUNCEMENT: Record<CopyStatus, string> = {
  idle: '',
  copied: 'Copied to clipboard',
  error:
    'Clipboard access failed or is unavailable. Press the button to retry.',
};

export function CopyButton({
  text,
  className,
  resetAfterMs = COPY_BUTTON_RESET_MS,
  ...rest
}: CopyButtonProps) {
  const [status, setStatus] = useState<CopyStatus>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyAttempt = useRef(0);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      copyAttempt.current += 1;
      if (resetTimer.current !== null) {
        clearTimeout(resetTimer.current);
        resetTimer.current = null;
      }
    };
  }, []);

  async function onCopy() {
    copyAttempt.current += 1;
    const attempt = copyAttempt.current;
    if (resetTimer.current !== null) {
      clearTimeout(resetTimer.current);
      resetTimer.current = null;
    }
    setStatus('idle');

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }

      await navigator.clipboard.writeText(text);
      if (!isMounted.current || attempt !== copyAttempt.current) return;

      setStatus('copied');
      const timer = setTimeout(() => {
        if (isMounted.current && attempt === copyAttempt.current) {
          setStatus('idle');
        }
        if (resetTimer.current === timer) {
          resetTimer.current = null;
        }
      }, resetAfterMs);
      resetTimer.current = timer;
    } catch {
      // Keep errors visible until the next attempt so unavailable access is clear.
      if (isMounted.current && attempt === copyAttempt.current) {
        setStatus('error');
      }
    }
  }

  return (
    <>
      <button
        type='button'
        onClick={onCopy}
        className={
          'text-xs rounded-sm border border-primary text-primary px-2 py-1 hover:bg-primary/10 transition-colors ' +
          (className ?? '')
        }
        data-copy-status={status}
        {...rest}
      >
        {STATUS_LABEL[status]}
      </button>
      <span role='status' aria-live='polite' className='sr-only'>
        {STATUS_ANNOUNCEMENT[status]}
      </span>
    </>
  );
}
