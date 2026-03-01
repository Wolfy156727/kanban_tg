import '@testing-library/jest-dom';
import { vi } from 'vitest';

// Mock Telegram WebApp SDK
(window as any).Telegram = {
  WebApp: {
    ready: vi.fn(),
    expand: vi.fn(),
    initData: 'query_id=AA...&user={"id":123,"first_name":"Test","username":"testuser"}&auth_date=16...&hash=...',
    colorScheme: 'light',
    themeParams: {
      bg_color: '#ffffff',
      text_color: '#000000',
      hint_color: '#999999',
      link_color: '#2481cc',
      button_color: '#2481cc',
      button_text_color: '#ffffff',
      secondary_bg_color: '#f0f0f0',
    },
  },
};
