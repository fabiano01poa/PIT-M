import { useEffect, useState } from 'react';
import { Api } from './api';
import { useAuth } from './auth/AuthContext';
import { DashboardCustosRota } from './components/DashboardCustosRota';
import { DashboardPagamentos } from './components/DashboardPagamentos';
import { DashboardQuarentena } from './components/DashboardQuarentena';
import { NavegacaoMobile } from './components/NavegacaoMobile';
import { NavegacaoProvider } from './components/NavegacaoContext';
import { AbaChave, Sidebar } from './components/Sidebar';
import { TabCadastros } from './components/TabCadastros';
import { TabEtiquetagem } from './components/TabEtiquetagem';
import { TabGenericos } from './components/TabGenericos';
import { TabManual } from './components/TabManual';
import { TabOperacao } from './components/TabOperacao';
import { TabQuarentena } from './components/TabQuarentena';
import { PainelMecanilog } from './components/PainelMecanilog';
import { Login } from './components/Login';
import { TrocarSenhaObrigatoria } from './components/TrocarSenhaObrigatoria';

const ORDEM_PADRAO: Record<string, AbaChave> = {
  importar: 'operacao', rota: 'operacao', quarentena: 'quarentena', financeiro: 'centro-custos-rota',
  cadastros: 'cadastros', mecanilog: 'mecanilog',
  // Perfil com só 'quarentena_genericos' (ex. Logística) precisa cair direto
  // em Genéricos — sem essa entrada, nenhuma chave de ORDEM_PADRAO bateria
  // pra esse perfil e a aba ficaria presa no valor inicial ('operacao').
  quarentena_genericos: 'quarentena-genericos',
};

export default function App() {
  const { sessao, permissoes, carregando, precisaRedefinirSenha } = useAuth();
  const [aba, setAba] = useState<AbaChave>('operacao');
  const [qtdQuarentenaAberta, setQtdQuarentenaAberta] = useState(0);

  useEffect(() => {
    if (!sessao) return;
    const primeiraPermitida = Object.keys(ORDEM_PADRAO).find((p) => permissoes.includes(p));
    if (primeiraPermitida) setAba(ORDEM_PADRAO[primeiraPermitida]);
  }, [sessao, permissoes]);

  useEffect(() => {
    if (!sessao || !permissoes.includes('quarentena')) return;
    Api.quarentena().then((r: any) => {
      setQtdQuarentenaAberta(r.data.filter((c: any) => c.status !== 'FINALIZADO').length);
    }).catch(() => {});
  }, [sessao, permissoes, aba]);

  if (carregando) return null;
  if (!sessao) return <Login />;
  if (precisaRedefinirSenha) return <TrocarSenhaObrigatoria />;

  return (
    <NavegacaoProvider irPara={setAba}>
      {/* app-com-barra: no celular reserva espaço pra barra inferior (ver index.css). */}
      <div className="app-com-barra flex bg-bg text-text min-w-0">
        <Sidebar abaAtiva={aba} onNavegar={setAba} qtdQuarentenaAberta={qtdQuarentenaAberta} />
        <NavegacaoMobile abaAtiva={aba} onNavegar={setAba} qtdQuarentenaAberta={qtdQuarentenaAberta} />
        {aba === 'operacao' && <TabOperacao />}
        {aba === 'mecanilog' && <PainelMecanilog />}
        {aba === 'etiquetagem' && <TabEtiquetagem />}
        {aba === 'quarentena' && <TabQuarentena />}
        {aba === 'quarentena-genericos' && permissoes.includes('quarentena_genericos') && <TabGenericos />}
        {aba === 'centro-custos-rota' && <DashboardCustosRota />}
        {aba === 'centro-custos-quarentena' && <DashboardQuarentena />}
        {aba === 'centro-custos-pagamentos' && <DashboardPagamentos />}
        {aba === 'cadastros' && <TabCadastros />}
        {aba === 'manual' && <TabManual />}
      </div>
    </NavegacaoProvider>
  );
}
