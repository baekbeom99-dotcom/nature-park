import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { classroomRelayPlugin } from './server/classroomRelay';

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/nature-park/' : '/',
  plugins: [react(), classroomRelayPlugin()],
});
