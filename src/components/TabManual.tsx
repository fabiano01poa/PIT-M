import { BookOpen, Download, ExternalLink, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Header } from './Header';
import { ManualSistema } from './manual/ManualSistema';
import { ManualUsuario } from './manual/ManualUsuario';

const LINKEDIN_URL = 'https://www.linkedin.com/in/lucas-silva-445595234';

type Vista = 'USUARIO' | 'SISTEMA';

/**
 * Tela "Manual" com dois documentos no mesmo lugar:
 *  - Manual do usuário (ManualUsuario.tsx): passo a passo de uso, tela por tela.
 *  - Manual do sistema (ManualSistema.tsx): documentação técnica pra quem vai
 *    mexer no código ou dar contexto a outro Claude.
 * "Baixar PDF" imprime só a vista que está aberta.
 */
export function TabManual() {
  const [vista, setVista] = useState<Vista>('USUARIO');
  const ehUsuario = vista === 'USUARIO';

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden">
      <Header
        titulo="Manual do sistema"
        subtitulo={ehUsuario
          ? 'Como usar cada tela do PIT-M, passo a passo'
          : 'Documentação técnica — arquitetura, regras, banco de dados e como mexer no código'}
        acoes={
          <button
            onClick={() => window.print()}
            className="flex items-center gap-2 h-9 px-3.5 rounded-[10px] bg-primary text-white text-[13px] font-bold"
          >
            <Download className="w-4 h-4" /> Baixar PDF
          </button>
        }
      />
      <div className="flex-1 overflow-auto custom-scrollbar">
        <div className="manual-print-area max-w-[840px] mx-auto p-8 print:p-0">
          <div className="flex gap-1.5 mb-6 print:hidden">
            <BotaoVista ativo={ehUsuario} onClick={() => setVista('USUARIO')} icone={<BookOpen className="w-4 h-4" />}>
              Manual do usuário
            </BotaoVista>
            <BotaoVista ativo={!ehUsuario} onClick={() => setVista('SISTEMA')} icone={<Wrench className="w-4 h-4" />}>
              Manual do sistema (técnico)
            </BotaoVista>
          </div>

          <Capa ehUsuario={ehUsuario} />
          {ehUsuario ? <ManualUsuario /> : <ManualSistema />}
          <Creditos />
        </div>
      </div>
    </div>
  );
}

function BotaoVista({ ativo, onClick, icone, children }: {
  ativo: boolean; onClick: () => void; icone: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <button onClick={onClick}
      className={`flex items-center gap-2 px-4 py-2 rounded-[10px] border text-[13px] font-semibold transition-colors ${
        ativo ? 'border-primary bg-primary-tint text-primary' : 'border-border bg-surface text-text-muted hover:text-text'}`}>
      {icone} {children}
    </button>
  );
}

function Capa({ ehUsuario }: { ehUsuario: boolean }) {
  return (
    <div className="mb-8 pb-8 border-b border-border">
      <span className="text-[11.5px] font-bold uppercase tracking-wider text-primary">PIT-M</span>
      <h1 className="font-display text-3xl font-bold mt-2 mb-3">
        {ehUsuario ? 'Manual do usuário' : 'Manual do sistema'}
      </h1>
      <p className="text-[14px] text-text-muted leading-relaxed max-w-[600px]">
        {ehUsuario
          ? 'Guia de uso do PIT-M — sistema de logística reversa da Mecanizou. Mostra, tela por tela, o que cada função faz e como usá-la no dia a dia, de acordo com o seu perfil.'
          : 'Documentação técnica do PIT-M: arquitetura, regras de negócio, banco de dados (Supabase/Postgres), integrações, scripts e armadilhas já encontradas. Escrita pra que outra pessoa — ou outro Claude — consiga entender o sistema e modificá-lo com segurança.'}
      </p>
      <p className="text-[12.5px] text-text-faint mt-4">
        Gerado em {new Date().toLocaleDateString('pt-BR')} · Sistema desenvolvido por{' '}
        <strong className="text-text">Lucas da Silva Pereira</strong>
      </p>
    </div>
  );
}

function Creditos() {
  return (
    <div className="py-6 text-[13.5px] text-text-muted">
      <h2 className="font-display text-xl font-bold text-text mb-3">Créditos</h2>
      <p>
        Sistema desenvolvido por <strong className="text-text">Lucas da Silva Pereira</strong>.
      </p>
      <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 mt-2 text-[13.5px] text-primary hover:underline">
        {LINKEDIN_URL} <ExternalLink className="w-3.5 h-3.5" />
      </a>
    </div>
  );
}
