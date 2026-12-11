import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';

import type { Account, Platform } from '../types';
import { detectPlatformClient, PLATFORM_LABELS } from '../utils/format';
import { useModalDialog } from '../utils/useModalDialog';

export interface AccountFormDialogProps {
  isOpen: boolean;
  editingAccount: Account | null;
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    url: string;
    platform?: Platform;
  }) => Promise<void>;
}

export function AccountFormDialog({
  isOpen,
  editingAccount,
  onClose,
  onSubmit,
}: AccountFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const nameInputId = useId();
  const urlInputId = useId();
  const urlHelpId = useId();
  const platformSelectId = useId();

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [platformOverride, setPlatformOverride] = useState<Platform | ''>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useModalDialog(dialogRef, isOpen, onClose);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setErrorMessage(null);
    if (editingAccount) {
      setName(editingAccount.name);
      setUrl(editingAccount.url);
      setPlatformOverride(editingAccount.platform);
    } else {
      setName('');
      setUrl('');
      setPlatformOverride('');
    }
  }, [isOpen, editingAccount]);

  const detectedPlatform = useMemo(() => detectPlatformClient(url), [url]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const resolvedPlatform = platformOverride || detectedPlatform || undefined;
      await onSubmit({
        name: name.trim(),
        url: url.trim(),
        ...(resolvedPlatform !== undefined ? { platform: resolvedPlatform } : {}),
      });
      dialogRef.current?.close();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося зберегти сторінку. Перевірте посилання та спробуйте ще раз.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby={titleId}>
      <div className="dialog-header">
        <h1 id={titleId} className="dialog-title">
          {editingAccount ? 'Змінити назву або посилання' : 'Додати нову сторінку'}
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
          <div className="form-field">
            <label htmlFor={nameInputId}>Назва для себе (щоб легко впізнати)</label>
            <input
              id={nameInputId}
              name="accountName"
              className="input"
              type="text"
              required
              autoFocus
              placeholder="Наприклад: Мій TikTok або Робочий YouTube"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label htmlFor={urlInputId}>Посилання на сторінку з відео</label>
            <input
              id={urlInputId}
              name="accountUrl"
              className="input"
              type="url"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={urlHelpId}
              placeholder="Наприклад: https://www.youtube.com/@ваш_канал"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <span
              id={urlHelpId}
              style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}
            >
              {detectedPlatform ? (
                <>
                  Соцмережу розпізнано автоматично:{' '}
                  <strong>{PLATFORM_LABELS[detectedPlatform]}</strong>
                </>
              ) : (
                'Підійде посилання на профіль у TikTok, YouTube, Instagram або Facebook'
              )}
            </span>
          </div>

          <div className="form-field">
            <label htmlFor={platformSelectId}>Соцмережа</label>
            <select
              id={platformSelectId}
              name="platform"
              className="select"
              value={platformOverride}
              onChange={(e) =>
                setPlatformOverride(e.target.value as Platform | '')
              }
            >
              <option value="">Визначити автоматично за посиланням</option>
              <option value="tiktok">TikTok</option>
              <option value="youtube">YouTube Shorts</option>
              <option value="instagram">Instagram Reels</option>
              <option value="facebook">Facebook Reels</option>
            </select>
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
            {isSubmitting
              ? 'Зберігаємо...'
              : editingAccount
                ? 'Зберегти зміни'
                : 'Додати і порахувати'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
