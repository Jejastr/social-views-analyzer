import {
  Alert,
  Button,
  Checkbox,
  Group,
  List,
  Modal,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import { Info } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

import type { Account } from '../types';
import { PLATFORM_LABELS } from '../utils/format';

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
  const [rawText, setRawText] = useState('');
  const [excludePinned, setExcludePinned] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
      onClose();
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
    <Modal
      opened={isOpen}
      onClose={onClose}
      centered
      size="lg"
      title={
        <Text fw={700} size="md">
          Підрахунок зі скопійованої сторінки{account ? ` — ${account.name}` : ''}
        </Text>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <Stack gap="md">
          <Alert variant="light" color="blue" icon={<Info size={16} />}>
            <Text size="xs" fw={600} mb={4}>
              Якщо соцмережа просить вхід, порахуйте перегляди за 5 секунд:
            </Text>
            <List type="ordered" size="xs" spacing={2}>
              <List.Item>
                Відкрийте свою сторінку з відео{' '}
                {account ? `(${PLATFORM_LABELS[account.platform]})` : ''} у браузері.
              </List.Item>
              <List.Item>
                Натисніть <b>Ctrl + A</b> (виділити все), а потім <b>Ctrl + C</b>{' '}
                (скопіювати).
              </List.Item>
              <List.Item>
                Вставте текст у поле нижче (<b>Ctrl + V</b>) — програма сама відбере
                лише перегляди відео та порахує суму.
              </List.Item>
            </List>
          </Alert>

          <Textarea
            label="Скопійований текст сторінки"
            name="rawText"
            required
            data-autofocus
            minRows={6}
            maxRows={12}
            autosize
            placeholder="Натисніть Ctrl + V сюди..."
            value={rawText}
            onChange={(e) => setRawText(e.currentTarget.value)}
            error={errorMessage}
          />

          <Checkbox
            name="excludePinned"
            label="Не додавати закріплені відео до загальної суми"
            checked={excludePinned}
            onChange={(e) => setExcludePinned(e.currentTarget.checked)}
          />

          <Group justify="flex-end" mt="xs">
            <Button variant="default" onClick={onClose} disabled={isSubmitting}>
              Скасувати
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Порахувати перегляди
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
