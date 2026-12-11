import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

import type { Account } from '../types';
import { PLATFORM_LABELS } from '../utils/format';
import { useModalDialog } from '../utils/useModalDialog';

export interface FallbackPasteDialogProps {
  isOpen: boolean;
  account: Account | null;
  onClose: () => void;
  onSubmit: (
    accountId: number,
    data: { rawText: string; excludePinned: boolean },
  ) => Promise<void>;
}

export function FallbackPasteDialog({
  isOpen,
  account,
  onClose,
  onSubmit,
}: FallbackPasteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const textareaId = useId();
  const checkboxId = useId();

  const [rawText, setRawText] = useState('');
  const [excludePinned, setExcludePinned] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useModalDialog(dialogRef, isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setRawText('');
      setExcludePinned(false);
      setErrorMessage(null);
    }
  }, [isOpen, account]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!account) {
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      await onSubmit(account.id, { rawText, excludePinned });
      dialogRef.current?.close();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося розпізнати перегляди у вставленому тексті.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby={titleId}>
      <div className="dialog-header">
        <h1 id={titleId} className="dialog-title">
          Швидка вставка {account ? `— ${account.name}` : ''}
        </h1>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => dialogRef.current?.close()}
          aria-label="Закрити вікно"
        >
          ✕
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="dialog-body">
          <div className="hint-box">
            <strong>Як порахувати за 3 секунди:</strong>
            <ol style={{ margin: '0.4rem 0 0', paddingInlineStart: '1.2rem' }}>
              <li>
                Відкрийте свій профіль{' '}
                {account ? `(${PLATFORM_LABELS[account.platform]})` : ''} на вкладці з
                короткими відео.
              </li>
              <li>
                Натисніть <code>Ctrl + A</code>, потім <code>Ctrl + C</code>.
              </li>
              <li>
                Вставте скопійований текст нижче (<code>Ctrl + V</code>) — програма сама
                відсіє підписників/лайки й підсумує перегляди відео.
              </li>
            </ol>
          </div>

          <div className="form-field">
            <label htmlFor={textareaId}>Скопійований текст сторінки або список чисел</label>
            <textarea
              id={textareaId}
              className="textarea"
              required
              autoFocus
              placeholder="Вставте сюди текст сторінки (Ctrl+V) або список переглядів: 12,5 тис., 4 320, 1,2 млн..."
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />
          </div>

          <div className="checkbox-row">
            <input
              id={checkboxId}
              type="checkbox"
              checked={excludePinned}
              onChange={(e) => setExcludePinned(e.target.checked)}
            />
            <label htmlFor={checkboxId}>
              Не враховувати закріплені відео (Pinned / Закріплено)
            </label>
          </div>

          {errorMessage && (
            <p className="error-text" role="alert">
              {errorMessage}
            </p>
          )}
        </div>

        <div className="dialog-footer">
          <button
            type="button"
            className="btn"
            onClick={() => dialogRef.current?.close()}
            disabled={isSubmitting}
          >
            Скасувати
          </button>
          <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
            {isSubmitting ? 'Підрахунок...' : 'Порахувати та зберегти'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
