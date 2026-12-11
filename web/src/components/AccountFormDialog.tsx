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
          : 'Не вдалося зберегти акаунт. Перевірте введені дані.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <dialog ref={dialogRef} closedby="any" aria-labelledby={titleId}>
      <div className="dialog-header">
        <h1 id={titleId} className="dialog-title">
          {editingAccount ? 'Редагувати акаунт' : 'Додати новий акаунт'}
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
            <label htmlFor={nameInputId}>Назва / власний підпис</label>
            <input
              id={nameInputId}
              className="input"
              type="text"
              required
              autoFocus
              placeholder="Наприклад: Основний TikTok UA"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label htmlFor={urlInputId}>Посилання на профіль або вкладку відео</label>
            <input
              id={urlInputId}
              className="input"
              type="url"
              required
              placeholder="https://www.tiktok.com/@username"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            {detectedPlatform && (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Автоматично визначено: <strong>{PLATFORM_LABELS[detectedPlatform]}</strong>
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor={platformSelectId}>Платформа</label>
            <select
              id={platformSelectId}
              className="select"
              value={platformOverride}
              onChange={(e) =>
                setPlatformOverride(e.target.value as Platform | '')
              }
            >
              <option value="">Визначити автоматично з посилання</option>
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
            {isSubmitting ? 'Збереження...' : 'Зберегти'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
