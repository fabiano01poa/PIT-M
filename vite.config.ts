import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    // Planilha baixada na raiz do projeto (extração, tabelão de oficinas) não é
    // código e nunca deve ser observada: aberta no Excel ela fica travada, e o
    // watcher do Vite derruba o `npm run dev` inteiro com EBUSY.
    watch: { ignored: ['**/*.xlsx', '**/*.xls'] },
  },
}));
