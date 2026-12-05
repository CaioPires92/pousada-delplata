// Setup dos testes que NÃO precisam de DOM: lógica, libs e rotas de API (99 dos 102 arquivos
// `.test.ts`). Fica sem React e sem Testing Library de propósito — carregar o pacote de telas em
// cada um desses arquivos era o que fazia a suíte inteira levar ~5 minutos nesta máquina.
// Os testes de tela (`*.test.tsx` e os três que leem window/document) usam `vitest.setup.tsx`.
import { afterEach, vi } from 'vitest';

// Nenhum teste deve chamar rede de verdade só porque o Vitest leu o .env do desenvolvedor.
global.fetch = vi.fn();

afterEach(() => {
  vi.clearAllMocks();
});
