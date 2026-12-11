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
          : 'У вставленому тексті не вдалося знайти числа з переглядами.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby={titleId}>
      <div className="dialog-header">
        <h1 id={titleId} className="dialog-title">
          Підрахунок зі скопійованої сторінки{account ? ` — ${account.name}` : ''}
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
            <strong>Якщо соцмережа просить вхід, порахуйте за 5 секунд:</strong>
            <ol style={{ margin: '0.45rem 0 0', paddingInlineStart: '1.2rem' }}>
              <li>
                Відкрийте свою сторінку з відео{' '}
                {account ? `(${PLATFORM_LABELS[account.platform]})` : ''} у браузері.
              </li>
              <li>
                Натисніть на клавіатурі <code>Ctrl + A</code> (виділити все), а потім{' '}
                <code>Ctrl + C</code> (скопіювати).
              </li>
              <li>
                Клікніть у поле нижче й натисніть <code>Ctrl + V</code> — програма сама
                відбере тільки перегляди відео та порахує суму.
              </li>
            </ol>
          </div>

          <div className="form-field">
            <label htmlFor={textareaId}>Вставте сюди скопійований текст сторінки</label>
            <textarea
              id={textareaId}
              name="rawText"
              className="textarea"
              required
              autoFocus
              placeholder="Натисніть Ctrl + V, щоб вставити скопійовану сторінку (або просто впишіть числа переглядів через пробіл чи з нового рядка: 12,5 тис., 4 320, 1,2 млн)"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />
          </div>

          <div className="checkbox-row">
            <input
              id={checkboxId}
              name="excludePinned"
              type="checkbox"
              checked={excludePinned}
              onChange={(e) => setExcludePinned(e.target.checked)}
            />
            <label htmlFor={checkboxId}>
              Не додавати закріплені відео до загальної суми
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
            {isSubmitting ? 'Рахуємо...' : 'Порахувати перегляди'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
