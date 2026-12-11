import {
  Button,
  CheckIcon,
  ColorSwatch,
  Group,
  Modal,
  Stack,
  Text,
  TextInput,
  useMantineTheme,
} from '@mantine/core';
import { useEffect, useState, type FormEvent } from 'react';

import { FOLDER_COLORS, type Folder, type FolderColor } from '../types';

export interface FolderFormModalProps {
  opened: boolean;
  editingFolder: Folder | null;
  onClose: () => void;
  onSubmit: (data: { name: string; color: FolderColor }) => Promise<void>;
}

const COLOR_LABELS: Readonly<Record<FolderColor, string>> = {
  blue: 'Синій',
  teal: 'Бірюзовий',
  violet: 'Фіолетовий',
  orange: 'Помаранчевий',
  red: 'Червоний',
  green: 'Зелений',
  gray: 'Сірий',
};

export function FolderFormModal({
  opened,
  editingFolder,
  onClose,
  onSubmit,
}: FolderFormModalProps) {
  const theme = useMantineTheme();
  const [name, setName] = useState('');
  const [color, setColor] = useState<FolderColor>('blue');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) {
      return;
    }
    setErrorMessage(null);
    if (editingFolder) {
      setName(editingFolder.name);
      setColor(editingFolder.color);
    } else {
      setName('');
      setColor('blue');
    }
  }, [opened, editingFolder]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      await onSubmit({ name: name.trim(), color });
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Не вдалося зберегти папку.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      centered
      title={
        <Text fw={700} size="md">
          {editingFolder ? 'Редагувати папку' : 'Нова папка або ГЕО'}
        </Text>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <Stack gap="md">
          <TextInput
            label="Назва папки (ГЕО, країна або проєкт)"
            name="folderName"
            required
            data-autofocus
            placeholder="Наприклад: Україна, США, Польща або Клієнт А"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            error={errorMessage}
          />

          <div>
            <Text size="sm" fw={500} mb={8}>
              Колір мітки
            </Text>
            <Group gap="xs">
              {FOLDER_COLORS.map((c) => {
                const hex = theme.colors[c]?.[6] ?? '#228be6';
                const selected = color === c;
                return (
                  <ColorSwatch
                    key={c}
                    component="button"
                    type="button"
                    color={hex}
                    onClick={() => setColor(c)}
                    size={28}
                    style={{ color: '#fff', cursor: 'pointer' }}
                    aria-label={COLOR_LABELS[c]}
                    title={COLOR_LABELS[c]}
                  >
                    {selected && <CheckIcon size={13} />}
                  </ColorSwatch>
                );
              })}
            </Group>
          </div>

          <Group justify="flex-end" mt="xs">
            <Button variant="default" onClick={onClose} disabled={isSubmitting}>
              Скасувати
            </Button>
            <Button type="submit" loading={isSubmitting}>
              {editingFolder ? 'Зберегти зміни' : 'Створити папку'}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
