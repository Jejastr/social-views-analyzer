import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';

import { fetchAccountSnapshots, fetchSnapshotVideos } from '../api';
import type { Account, SnapshotRecord, StoredVideoRecord } from '../types';
import { formatDateTime, formatNumber, SOURCE_LABELS } from '../utils/format';
import { useModalDialog } from '../utils/useModalDialog';

export interface HistoryDialogProps {
  isOpen: boolean;
  account: Account | null;
  onClose: () => void;
}

const SNAPSHOT_TABLE_LABELS = {
  '--label-2': '"Джерело"',
  '--label-3': '"Сума переглядів"',
  '--label-4': '"Відео"',
  '--label-5': '"Середнє"',
} as CSSProperties;

const VIDEO_TABLE_LABELS = {
  '--label-2': '"Назва / Посилання"',
  '--label-3': '"Перегляди"',
} as CSSProperties;

export function HistoryDialog({ isOpen, account, onClose }: HistoryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const snapshotsCaptionId = useId();
  const videosCaptionId = useId();

  const [snapshots, setSnapshots] = useState<SnapshotRecord[]>([]);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<number | null>(null);
  const [videos, setVideos] = useState<StoredVideoRecord[]>([]);
  const [isLoadingSnapshots, setIsLoadingSnapshots] = useState(false);
  const [isLoadingVideos, setIsLoadingVideos] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useModalDialog(dialogRef, isOpen, onClose);

  useEffect(() => {
    if (!isOpen || !account) {
      return;
    }

    let cancelled = false;
    setIsLoadingSnapshots(true);
    setErrorMessage(null);
    setSnapshots([]);
    setVideos([]);
    setSelectedSnapshotId(null);

    fetchAccountSnapshots(account.id)
      .then((items) => {
        if (cancelled) {
          return;
        }
        setSnapshots(items);
        const first = items[0];
        if (first) {
          setSelectedSnapshotId(first.id);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'Не вдалося завантажити історію замірів.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingSnapshots(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, account]);

  useEffect(() => {
    if (!isOpen || selectedSnapshotId === null) {
      setVideos([]);
      return;
    }

    let cancelled = false;
    setIsLoadingVideos(true);

    fetchSnapshotVideos(selectedSnapshotId)
      .then((items) => {
        if (!cancelled) {
          setVideos(items);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVideos([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingVideos(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedSnapshotId]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      className="dialog-wide"
      aria-labelledby={titleId}
    >
      <div className="dialog-header">
        <h1 id={titleId} className="dialog-title">
          Історія замірів {account ? `— ${account.name}` : ''}
        </h1>
        <button
          type="button"
          className="btn btn-sm"
          autoFocus
          onClick={() => dialogRef.current?.close()}
          aria-label="Закрити вікно історії"
        >
          ✕
        </button>
      </div>

      <div className="dialog-body">
        {errorMessage && (
          <p className="error-text" role="alert">
            {errorMessage}
          </p>
        )}

        {isLoadingSnapshots ? (
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>Завантаження історії...</p>
        ) : snapshots.length === 0 ? (
          <div className="hint-box">Для цього акаунта ще немає збережених замірів.</div>
        ) : (
          <>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={snapshotsCaptionId}
              className="table-wrapper"
            >
              <table className="data-table" style={SNAPSHOT_TABLE_LABELS}>
                <caption id={snapshotsCaptionId}>
                  Усі заміри ({snapshots.length}) — натисніть рядок для перегляду відео
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Дата та час</th>
                    <th scope="col">Джерело</th>
                    <th scope="col">Сума переглядів</th>
                    <th scope="col">Відео</th>
                    <th scope="col">Середнє</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshots.map((snap) => {
                    const isSelected = snap.id === selectedSnapshotId;
                    return (
                      <tr
                        key={snap.id}
                        className={isSelected ? 'is-selected' : undefined}
                        onClick={() => setSelectedSnapshotId(snap.id)}
                        style={{ cursor: 'pointer' }}
                      >
                        <th scope="row">{formatDateTime(snap.scannedAt)}</th>
                        <td>{SOURCE_LABELS[snap.source]}</td>
                        <td>
                          <strong>{formatNumber(snap.totalViews)}</strong>
                        </td>
                        <td>{formatNumber(snap.videoCount)}</td>
                        <td>{formatNumber(snap.averageViews)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {selectedSnapshotId !== null && (
              <div>
                {isLoadingVideos ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                    Завантаження списку відео...
                  </p>
                ) : videos.length > 0 ? (
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby={videosCaptionId}
                    className="table-wrapper"
                  >
                    <table className="data-table" style={VIDEO_TABLE_LABELS}>
                      <caption id={videosCaptionId}>
                        Відео у вибраному замірі ({videos.length})
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">#</th>
                          <th scope="col">Назва / Посилання</th>
                          <th scope="col">Перегляди</th>
                        </tr>
                      </thead>
                      <tbody>
                        {videos.map((vid, idx) => (
                          <tr key={vid.id}>
                            <th scope="row">
                              {idx + 1}
                              {vid.isPinned ? ' 📌' : ''}
                            </th>
                            <td>
                              {vid.url ? (
                                <a
                                  href={vid.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="account-link"
                                >
                                  {vid.title ?? vid.url}
                                </a>
                              ) : (
                                vid.title ?? `Відео #${String(idx + 1)}`
                              )}
                            </td>
                            <td>
                              <strong>{formatNumber(vid.views)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            )}
          </>
        )}
      </div>

      <div className="dialog-footer">
        <button
          type="button"
          className="btn"
          onClick={() => dialogRef.current?.close()}
        >
          Закрити
        </button>
      </div>
    </dialog>
  );
}
