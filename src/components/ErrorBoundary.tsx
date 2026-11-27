import React from 'react';

type Props = { children: React.ReactNode };
type State = { erro: Error | null };

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { erro: null };

  static getDerivedStateFromError(erro: Error) {
    return { erro };
  }

  render() {
    if (this.state.erro) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-bg text-text p-8">
          <div className="max-w-md text-center">
            <h1 className="text-lg font-bold mb-2">Algo deu errado</h1>
            <p className="text-sm text-text-muted mb-4">{this.state.erro.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold"
            >
              Recarregar
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
