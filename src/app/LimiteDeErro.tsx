import { Component, type ErrorInfo, type ReactNode } from 'react';
import i18n from '@/i18n';

/** Captura falhas de renderização e oferece recarregar, em vez de tela em branco. */
export class LimiteDeErro extends Component<{ children: ReactNode }, { erro: boolean }> {
  state = { erro: false };

  static getDerivedStateFromError() {
    return { erro: true };
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    console.error('Falha na interface', erro, info.componentStack);
  }

  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <div role="alert" className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-fundo p-6 text-center">
        <p className="text-lg font-semibold text-marinho">{i18n.t('app.erroGenerico')}</p>
        <button
          onClick={() => window.location.reload()}
          className="min-h-11 rounded-lg bg-marinho px-5 text-sm font-semibold text-white"
        >
          {i18n.t('app.recarregar')}
        </button>
      </div>
    );
  }
}
