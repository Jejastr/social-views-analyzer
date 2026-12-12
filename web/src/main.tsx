import '@mantine/core/styles.css';
import './styles/global.css';

import { createTheme, MantineProvider, Tooltip } from '@mantine/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';

const theme = createTheme({
  primaryColor: 'yellow',
  defaultRadius: 'lg',
  cursorType: 'pointer',
  components: {
    Tooltip: Tooltip.extend({
      defaultProps: {
        openDelay: 350,
        closeDelay: 80,
      },
    }),
  },
  colors: {
    dark: [
      '#F4F4F5',
      '#D4D4D8',
      '#A1A1AA',
      '#71717A',
      '#3F3F46',
      '#27272E',
      '#202026',
      '#1B1B20',
      '#17171B',
      '#111114',
    ],
  },
  fontFamily:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  headings: {
    fontFamily:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    fontWeight: '600',
  },
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Optional enhancement for PWA installation.
    });
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="dark">
      <App />
    </MantineProvider>
  </StrictMode>,
);
