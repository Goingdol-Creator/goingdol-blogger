import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// GitHub Pages의 저장소 하위 경로에서도 동작하도록 상대 경로를 사용한다.
export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
