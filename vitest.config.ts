import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

// Os únicos testes que precisam de um DOM: todos os `.test.tsx` (componentes e páginas) e estes
// três `.test.ts`, que leem `window`/`document`/`navigator` direto. Os outros 99 arquivos `.test.ts`
// são lógica pura e rodam em Node, sem jsdom e sem React — era isso que custava os minutos da
// suíte: montar um navegador falso e carregar o pacote de telas em cada arquivo.
// Teste novo que mexe com DOM: ou vira `.test.tsx`, ou entra nesta lista.
const TESTES_COM_DOM = [
  '**/*.test.tsx',
  'src/lib/analytics/ga.test.ts',
  'src/lib/campaign-attribution.test.ts',
  'src/lib/mercadopago/device-id.test.ts',
];

// Worktrees de outras branches moram em .claude/ (fora do git). Sem isto o vitest da raiz roda
// os testes delas resolvendo `@/` por este src, e quebram por motivo nenhum.
const IGNORAR = [...configDefaults.exclude, '**/.claude/**'];

const COMUM = {
  exclude: IGNORAR,
  globals: true,
  // `forks` (o padrão) não consegue subir os processos filhos no WSL: devolve
  // "Timeout waiting for worker to respond" depois de ~2 min sem rodar teste nenhum. Com threads
  // a suíte roda normal, aqui e no build da Vercel.
  pool: 'threads' as const,
  // Testes de tela pesados estouravam o limite padrão quando a suíte roda inteira em paralelo
  // (como no build da Vercel), derrubando deploys por motivo nenhum. Só estende o teto: testes
  // que passam rápido continuam rápidos.
  testTimeout: 30000,
  hookTimeout: 30000,
};

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          ...COMUM,
          name: 'node',
          environment: 'node',
          include: ['**/*.test.ts'],
          exclude: [...IGNORAR, ...TESTES_COM_DOM],
          setupFiles: ['./vitest.setup.node.ts'],
        },
      },
      {
        extends: true,
        test: {
          ...COMUM,
          name: 'dom',
          environment: 'jsdom',
          include: TESTES_COM_DOM,
          setupFiles: ['./vitest.setup.tsx'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        '.next/',
        'vitest.config.ts',
        'vitest.setup.ts',
        'postcss.config.js',
        'tailwind.config.ts',
        'eslint.config.mjs',
        'next.config.ts',
        '**/*.d.ts',
        '**/*.js', // Exclude setup scripts from coverage
      ],
    },
  },
});
