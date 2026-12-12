import {
  Alert,
  Button,
  Group,
  List,
  Modal,
  Stack,
  Text,
} from '@mantine/core';
import { Bookmark, Check, Copy, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { copyTextToClipboard } from '../utils/browserActions';
import { buildReelsBookmarkletHref } from '../utils/bookmarklet';

export interface ReelsBookmarkletModalProps {
  opened: boolean;
  onClose: () => void;
}

export function ReelsBookmarkletModal({
  opened,
  onClose,
}: ReelsBookmarkletModalProps) {
  const anchorRef = useRef<HTMLAnchorElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastMsgRef = useRef('');

  const [dragHintShown, setDragHintShown] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [liveMessage, setLiveMessage] = useState('');

  const bookmarkletHref = useMemo(() => {
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'http://localhost:3000';
    return buildReelsBookmarkletHref(origin);
  }, []);

  useEffect(() => {
    if (!opened) {
      setDragHintShown(false);
      return;
    }
    // Set javascript: href directly on the DOM node after mount so React does not warn
    const frame = requestAnimationFrame(() => {
      anchorRef.current?.setAttribute('href', bookmarkletHref);
    });
    return () => cancelAnimationFrame(frame);
  }, [opened, bookmarkletHref]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopyCode = async (): Promise<void> => {
    const ok = await copyTextToClipboard(bookmarkletHref);
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    setCopyState(ok ? 'copied' : 'failed');

    let msg = ok
      ? 'Код закладки скопійовано в буфер обміну'
      : 'Не вдалося скопіювати код закладки';
    if (msg === lastMsgRef.current) {
      msg += '\u00A0';
    }
    lastMsgRef.current = msg;
    setLiveMessage(msg);

    timerRef.current = setTimeout(() => {
      setCopyState('idle');
      setLiveMessage('');
    }, 2400);
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      centered
      size="lg"
      title={
        <Group gap={8}>
          <Bookmark size={18} />
          <Text fw={700} size="md">
            Підрахунок Instagram та Facebook Reels в 1 клік
          </Text>
        </Group>
      }
    >
      <Stack gap="md">
        <Text size="xs" c="dimmed">
          Instagram і Facebook приховують цифри переглядів від звичайного{' '}
          <b>Ctrl+A</b>. Ця закладка зчитує реальні перегляди прямо з відкритої
          сторінки у вашому браузері й за 1 секунду передає їх у програму.
        </Text>

        <div
          style={{
            padding: '18px',
            borderRadius: 16,
            backgroundColor: 'var(--obsidian-subtle)',
            border: '1px solid var(--obsidian-border)',
            textAlign: 'center',
          }}
        >
          <Text size="xs" c="dimmed" mb={10}>
            Затисніть цю кнопку мишкою та перетягніть на панель закладок браузера
            (якщо панель схована — натисніть <b>Ctrl + Shift + B</b>):
          </Text>

          <Group justify="center" gap="sm" wrap="wrap">
            <a
              ref={anchorRef}
              href="#drag-to-bookmarks"
              className="obsidian-bookmarklet-pill"
              onClick={(e) => {
                e.preventDefault();
                setDragHintShown(true);
              }}
            >
              <Bookmark size={15} aria-hidden="true" />
              <span>Порахувати Reels</span>
            </a>

            <span>
              <Button
                type="button"
                variant="default"
                size="sm"
                data-copied={copyState === 'copied' ? '' : undefined}
                data-failed={copyState === 'failed' ? '' : undefined}
                leftSection={
                  copyState === 'copied' ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    <Copy size={14} aria-hidden="true" />
                  )
                }
                onClick={() => void handleCopyCode()}
              >
                {copyState === 'copied'
                  ? 'Код скопійовано'
                  : 'Скопіювати код закладки'}
              </Button>
              <span role="status" className="visually-hidden">
                {liveMessage}
              </span>
            </span>
          </Group>

          {dragHintShown && (
            <Text size="xs" c="yellow" mt={10} role="status">
              Не просто клікайте тут — перетягніть кнопку мишкою вгору на панель
              закладок Chrome або Edge (або натисніть «Скопіювати код закладки» і
              вставте як адресу нової закладки).
            </Text>
          )}
        </div>

        <div>
          <Text size="xs" fw={600} mb={6}>
            Як користуватися щодня (займає 3 секунди):
          </Text>
          <List type="ordered" size="xs" spacing={4}>
            <List.Item>
              Відкрийте свою вкладку <b>Reels</b> в Instagram або Facebook у
              браузері та прокрутіть сторінку вниз, щоб підвантажилися всі ролики.
            </List.Item>
            <List.Item>
              Натисніть закладку <b>«Порахувати Reels»</b> на панелі браузера.
            </List.Item>
            <List.Item>
              Програма автоматично відкриється, розпізнає вашу сторінку й одразу
              збереже суму переглядів усіх Reels.
            </List.Item>
          </List>
        </div>

        <Alert
          color="teal"
          variant="light"
          radius="md"
          p="xs"
          icon={<ShieldCheck size={16} />}
        >
          <Text size="xs">
            <b>100% безпечно для ваших акаунтів:</b> закладка не надсилає жодних
            запитів до серверів Instagram/Facebook і не має доступу до паролів —
            вона лише читає цифри, які вже відображені на вашому екрані.
          </Text>
        </Alert>

        <Group justify="flex-end">
          <Button type="button" onClick={onClose}>
            Зрозуміло
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
