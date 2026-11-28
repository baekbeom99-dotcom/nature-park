import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { classroomRelayPlugin } from './server/classroomRelay';

export default defineConfig({
  plugins: [react(), classroomRelayPlugin()],
});
